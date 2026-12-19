"""Integration tests for recurring task cloning on Done transitions (HOME-15717).

Verifies:
- UI HTTP transition (POST /api/issues/{key}/transition -> sync worker) clones repeating tasks
  preserving the original priority, placed at the top rank, with calculated dates, storage
  persistence, and WebSocket broadcast.
- UI HTTP PATCH update moving status to Done clones repeating tasks identically.
- MCP home_tasks_transition_task and home_tasks_edit_task clone repeating tasks identically.
- All priority levels (Lowest, Low, Medium, High, Highest) are preserved verbatim while
  ranking strictly at the top of the board.
- Non-Done transitions, already-Done re-transitions, missing/invalid recreate_after do NOT clone.
- Webhook processor (JiraWebhookProcessor & POST /api/webhooks/jira) NEVER clones tasks.
- JiraCloudClient mock HTTP test verifies exact POST /rest/api/3/issue payload (original priority,
  calculated customfield_10015 & duedate, customfield_10027) and PUT /rest/agile/1.0/issue/rank.
- Transient cloning failures are logged and never break the Done transition itself.
"""

from __future__ import annotations

import asyncio
import json
import os
from datetime import date, datetime, timezone
from typing import Any
from unittest.mock import AsyncMock

import httpx
from fastapi.testclient import TestClient

os.environ.setdefault("JIRA_USE_FAKE", "1")
os.environ.setdefault("SQLITE_DB_PATH", ":memory:")
os.environ.setdefault("HA_OPTIONS_PATH", "/nonexistent/test-options.json")

from jira_dashboard.adapters.jira_client import FakeJiraClient, JiraAPIError
from jira_dashboard.adapters.jira_cloud_client import JiraCloudClient
from jira_dashboard.adapters.recurrence_service import clone_recurring_issue_if_needed
from jira_dashboard.adapters.storage import SQLiteStorage
from jira_dashboard.adapters.sync_worker import JiraSyncWorker
from jira_dashboard.adapters.webhook_processor import JiraWebhookProcessor
from jira_dashboard.config import JiraDashboardSettings
from jira_dashboard.domain import (
    BoardColumn,
    IssueType,
    JiraIssue,
    JiraIssueLink,
    JiraLinkedIssue,
    JiraStatus,
    JiraUser,
    Priority,
    StatusCategory,
)
from jira_dashboard.domain.recurrence import calculate_recurrence_dates
from jira_dashboard.presentation import main as main_mod
from jira_dashboard.presentation.main import app


def _make_repeating_issue(
    *,
    key: str = "HOME-201",
    summary: str = "Clean coffee machine",
    description: str | None = "Descale and rinse reservoir",
    issue_type: IssueType = IssueType.TASK,
    priority: Priority = Priority.LOW,
    status: JiraStatus | None = None,
    assignee: JiraUser | None = None,
    start_date: str | None = "2026-04-01",
    due_date: str | None = "2026-04-05",
    recreate_after: str | None = "!2w",
    rank: str = "0|i00010:",
    story_points: float | None = 3.0,
) -> JiraIssue:
    return JiraIssue(
        id=key.split("-")[-1],
        key=key,
        summary=summary,
        description=description,
        url=f"https://jira.example.com/browse/{key}",
        issue_type=issue_type,
        priority=priority,
        status=status or JiraStatus(id="1", name="Ready", category=StatusCategory.TODO),
        assignee=assignee or JiraUser(account_id="acc-jacek-123", display_name="Jacek Marchwicki"),
        story_points=story_points,
        start_date=start_date,
        due_date=due_date,
        recreate_after=recreate_after,
        rank=rank,
        created_at="2026-04-01T08:00:00Z",
        updated_at="2026-04-01T08:00:00Z",
    )


def test_ui_http_transition_to_done_clones_repeating_task_and_broadcasts_ws() -> None:
    """UI transition -> Done clones repeating task at top preserving original priority."""
    client = TestClient(app)

    repeating = _make_repeating_issue(
        key="HOME-201",
        summary="Change water filter",
        description="Replace cartridge under sink",
        priority=Priority.LOW,
        start_date="2026-04-01",
        due_date="2026-04-05",
        recreate_after="!1m",
        rank="0|i00005:",
    ).model_copy(
        update={
            "issue_links": [
                JiraIssueLink(
                    id="link-preexisting-201-200",
                    relationship="relates to",
                    direction="outward",
                    issue=JiraLinkedIssue(
                        id="200",
                        key="HOME-200",
                        summary="Existing top task",
                    ),
                )
            ]
        }
    )
    existing_top = _make_repeating_issue(
        key="HOME-200",
        summary="Existing top task",
        priority=Priority.MEDIUM,
        recreate_after=None,
        rank="0|i00002:",
    )

    reset_res = client.post(
        "/api/test/reset",
        json={
            "initial_issues": [
                existing_top.model_dump(mode="json"),
                repeating.model_dump(mode="json"),
            ]
        },
    )
    assert reset_res.status_code == 200

    # Prime board cache
    board_before = client.get("/api/board").json()
    assert len(board_before["issues"]) == 2

    board_id = main_mod.settings.jira_board_id
    latest_seq = main_mod.storage.get_latest_board_seq(board_id)

    received_ws_events: list[dict[str, Any]] = []
    with client.websocket_connect(f"/ws?board_id={board_id}&last_seq={latest_seq}") as ws:
        assert ws.receive_json()["event"] == "connected"
        assert ws.receive_json()["event"] == "catchup_complete"

        resp = client.post(
            "/api/issues/HOME-201/transition",
            json={"target_category": "done"},
        )
        assert resp.status_code == 200
        assert resp.json()["status"]["category"] == "done"

        # Deterministically drain outbox in case background task hasn't finished yet
        client.post("/api/test/sync-drain")

        # Collect outbox_delta events until we see both issue_created and source issue_updated
        seen_created = False
        seen_source_updated = False
        for _ in range(15):
            msg = ws.receive_json()
            if msg.get("event") == "outbox_delta":
                received_ws_events.append(msg)
                if msg.get("type") == "issue_created":
                    seen_created = True
                if (
                    msg.get("type") == "issue_updated"
                    and msg.get("payload", {}).get("issue_key") == "HOME-201"
                ):
                    seen_source_updated = True
                if seen_created and seen_source_updated:
                    break

    created_events = [e for e in received_ws_events if e.get("type") == "issue_created"]
    assert len(created_events) == 1, f"Expected 1 issue_created event, got {received_ws_events}"
    cloned_payload = created_events[0]["payload"]["issue"]
    cloned_key = cloned_payload["key"]

    assert cloned_key != "HOME-201"
    assert cloned_key.startswith("HOME-")
    assert cloned_payload["summary"] == "Change water filter"
    assert cloned_payload["description"] == "Replace cartridge under sink"
    assert cloned_payload["priority"] == "low"
    assert cloned_payload["issue_type"] == "task"
    assert cloned_payload["status"]["category"] == "todo"
    assert cloned_payload["start_date"] == "2026-05-01"
    assert cloned_payload["due_date"] == "2026-05-05"
    assert cloned_payload["recreate_after"] == "!1m"
    assert cloned_payload["assignee"]["account_id"] == "acc-jacek-123"
    assert cloned_payload["assignee"]["display_name"] == "Jacek Marchwicki"
    assert cloned_payload["rank"] is not None
    assert cloned_payload["rank"] < existing_top.rank

    # Cloned issue WS payload includes outward "clones" -> HOME-201
    clone_ws_links = cloned_payload.get("issue_links", [])
    assert any(
        lnk["relationship"] == "clones"
        and lnk["direction"] == "outward"
        and lnk["issue"]["key"] == "HOME-201"
        for lnk in clone_ws_links
    )

    # Original issue WS issue_updated payload includes inward "is cloned by" -> clone + pre-existing
    updated_events = [
        e
        for e in received_ws_events
        if e.get("type") == "issue_updated" and e["payload"]["issue_key"] == "HOME-201"
    ]
    assert len(updated_events) >= 1, (
        f"Expected issue_updated for HOME-201, got {received_ws_events}"
    )
    source_ws_links = updated_events[-1]["payload"]["issue"].get("issue_links", [])
    assert any(
        lnk["relationship"] == "is cloned by"
        and lnk["direction"] == "inward"
        and lnk["issue"]["key"] == cloned_key
        for lnk in source_ws_links
    )
    assert any(
        lnk["relationship"] == "relates to" and lnk["issue"]["key"] == "HOME-200"
        for lnk in source_ws_links
    )

    # Persisted in storage with bidirectional clone links and placed at the top of GET /api/board
    stored_clone = main_mod.storage.get_issue(cloned_key)
    assert stored_clone is not None
    assert stored_clone.priority == Priority.LOW
    assert stored_clone.rank is not None and stored_clone.rank < existing_top.rank
    assert any(
        lnk.relationship == "clones" and lnk.direction == "outward" and lnk.issue.key == "HOME-201"
        for lnk in stored_clone.issue_links
    )

    stored_source = main_mod.storage.get_issue("HOME-201")
    assert stored_source is not None
    assert any(
        lnk.relationship == "is cloned by"
        and lnk.direction == "inward"
        and lnk.issue.key == cloned_key
        for lnk in stored_source.issue_links
    )
    assert any(
        lnk.relationship == "relates to" and lnk.issue.key == "HOME-200"
        for lnk in stored_source.issue_links
    )

    board_after = client.get("/api/board").json()
    assert board_after["issues"][0]["key"] == cloned_key
    board_clone = board_after["issues"][0]
    board_source = next(i for i in board_after["issues"] if i["key"] == "HOME-201")
    assert any(
        lnk["relationship"] == "clones" and lnk["issue"]["key"] == "HOME-201"
        for lnk in board_clone["issue_links"]
    )
    assert any(
        lnk["relationship"] == "is cloned by" and lnk["issue"]["key"] == cloned_key
        for lnk in board_source["issue_links"]
    )


def test_ui_http_patch_to_done_also_clones_repeating_task() -> None:
    """UI PATCH /api/issues/{key} updating status to Done clones repeating task."""
    client = TestClient(app)

    repeating = _make_repeating_issue(
        key="HOME-301",
        summary="Pay electricity bill",
        priority=Priority.MEDIUM,
        start_date="2026-04-01",
        due_date="2026-04-10",
        recreate_after="1w",
        rank="0|i00004:",
    )
    client.post(
        "/api/test/reset",
        json={"initial_issues": [repeating.model_dump(mode="json")]},
    )

    resp = client.patch(
        "/api/issues/HOME-301",
        json={"status_category": "done", "status_name": "Done"},
    )
    assert resp.status_code == 200
    client.post("/api/test/sync-drain")

    stored = main_mod.storage.get_issues()
    clones = [i for i in stored if i.key != "HOME-301"]
    assert len(clones) == 1
    clone = clones[0]
    expected_dates = calculate_recurrence_dates(
        recreate_after="1w",
        start_date="2026-04-01",
        due_date="2026-04-10",
        today=datetime.now(timezone.utc).date(),
    )
    assert expected_dates is not None
    assert clone.summary == "Pay electricity bill"
    assert clone.priority == Priority.MEDIUM
    assert clone.start_date == expected_dates.start_date
    assert clone.due_date == expected_dates.due_date
    assert clone.rank is not None and clone.rank < repeating.rank


def test_mcp_transition_task_to_done_clones_repeating_task() -> None:
    """MCP home_tasks_transition_task -> done clones repeating task at top with same priority."""
    client = TestClient(app)

    top_task = _make_repeating_issue(
        key="HOME-400",
        summary="Top task",
        recreate_after=None,
        rank="0|i00003:",
    )
    repeating = _make_repeating_issue(
        key="HOME-401",
        summary="Mow the lawn",
        description="Front and back yard",
        priority=Priority.LOW,
        start_date="2026-04-01",
        due_date="2026-04-03",
        recreate_after="!10d",
        rank="0|i00008:",
    )
    client.post(
        "/api/test/reset",
        json={
            "initial_issues": [
                top_task.model_dump(mode="json"),
                repeating.model_dump(mode="json"),
            ]
        },
    )
    # Prime board cache
    client.get("/api/board")

    board_id = main_mod.settings.jira_board_id
    latest_seq = main_mod.storage.get_latest_board_seq(board_id)

    ws_events: list[dict[str, Any]] = []
    with client.websocket_connect(f"/ws?board_id={board_id}&last_seq={latest_seq}") as ws:
        assert ws.receive_json()["event"] == "connected"
        assert ws.receive_json()["event"] == "catchup_complete"

        resp = client.post(
            "/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 101,
                "method": "tools/call",
                "params": {
                    "name": "home_tasks_transition_task",
                    "arguments": {
                        "task_key": "HOME-401",
                        "target_category": "done",
                    },
                },
            },
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["result"]["isError"] is False
        tool_result = json.loads(body["result"]["content"][0]["text"])
        assert tool_result["status"]["category"] == "done"
        assert "recreated_task" in tool_result

        seen_created = False
        seen_updated = False
        for _ in range(10):
            msg = ws.receive_json()
            if msg.get("event") == "outbox_delta":
                ws_events.append(msg)
                if msg.get("type") == "issue_created":
                    seen_created = True
                if (
                    msg.get("type") == "issue_updated"
                    and msg.get("payload", {}).get("issue_key") == "HOME-401"
                ):
                    seen_updated = True
                if seen_created and seen_updated:
                    break

    recreated = tool_result["recreated_task"]
    assert recreated["key"] != "HOME-401"
    assert recreated["summary"] == "Mow the lawn"
    assert recreated["description"] == "Front and back yard"
    assert recreated["priority"] == "low"
    assert recreated["start_date"] == "2026-04-11"
    assert recreated["due_date"] == "2026-04-13"
    assert recreated["recreate_after"] == "!10d"
    assert recreated["rank"] < top_task.rank

    # Bidirectional clone links reflected in MCP response, storage, FakeJiraClient, and board cache
    assert any(
        lnk["relationship"] == "clones"
        and lnk["direction"] == "outward"
        and lnk["issue"]["key"] == "HOME-401"
        for lnk in recreated.get("issue_links", [])
    )
    assert any(
        lnk["relationship"] == "is cloned by"
        and lnk["direction"] == "inward"
        and lnk["issue"]["key"] == recreated["key"]
        for lnk in tool_result.get("issue_links", [])
    )

    stored_clone = main_mod.storage.get_issue(recreated["key"])
    stored_orig = main_mod.storage.get_issue("HOME-401")
    assert stored_clone is not None and stored_orig is not None
    assert any(
        lnk.relationship == "clones" and lnk.direction == "outward" and lnk.issue.key == "HOME-401"
        for lnk in stored_clone.issue_links
    )
    assert any(
        lnk.relationship == "is cloned by"
        and lnk.direction == "inward"
        and lnk.issue.key == recreated["key"]
        for lnk in stored_orig.issue_links
    )

    # Also persisted on FakeJiraClient
    fake_clone = main_mod.jira_client._issues.get(recreated["key"])  # type: ignore[attr-defined]
    fake_orig = main_mod.jira_client._issues.get("HOME-401")  # type: ignore[attr-defined]
    assert fake_clone is not None and fake_orig is not None
    assert any(
        lnk.relationship == "clones" and lnk.issue.key == "HOME-401"
        for lnk in fake_clone.issue_links
    )
    assert any(
        lnk.relationship == "is cloned by" and lnk.issue.key == recreated["key"]
        for lnk in fake_orig.issue_links
    )

    # Broadcast over WebSocket (both issue_created and source issue_updated)
    assert any(
        e.get("type") == "issue_created" and e["payload"]["issue_key"] == recreated["key"]
        for e in ws_events
    )
    assert any(
        e.get("type") == "issue_updated" and e["payload"]["issue_key"] == "HOME-401"
        for e in ws_events
    )

    # Stored and at the very top of GET /api/board with updated links on both issues
    board_after = client.get("/api/board").json()
    assert board_after["issues"][0]["key"] == recreated["key"]
    board_orig = next(i for i in board_after["issues"] if i["key"] == "HOME-401")
    assert any(
        lnk["relationship"] == "is cloned by" and lnk["issue"]["key"] == recreated["key"]
        for lnk in board_orig["issue_links"]
    )


def test_mcp_edit_task_to_done_clones_repeating_task() -> None:
    """MCP home_tasks_edit_task with status='done' clones repeating task."""
    client = TestClient(app)
    repeating = _make_repeating_issue(
        key="HOME-450",
        summary="Take vitamins",
        priority=Priority.HIGH,
        start_date="2026-04-10",
        due_date=None,
        recreate_after="!1d",
        rank="0|i00005:",
    )
    client.post("/api/test/reset", json={"initial_issues": [repeating.model_dump(mode="json")]})

    resp = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 102,
            "method": "tools/call",
            "params": {
                "name": "home_tasks_edit_task",
                "arguments": {"task_key": "HOME-450", "status": "done"},
            },
        },
    )
    assert resp.status_code == 200
    tool_result = json.loads(resp.json()["result"]["content"][0]["text"])
    assert tool_result["status"]["category"] == "done"
    assert "recreated_task" in tool_result
    recreated = tool_result["recreated_task"]
    assert recreated["priority"] == "high"
    assert recreated["start_date"] == "2026-04-11"
    assert recreated["due_date"] is None


def test_clone_preserves_original_priority_for_all_levels_while_ranking_at_top() -> None:
    """Every priority level (Lowest..Highest) must be preserved verbatim at top display order."""

    async def _test() -> None:
        for idx, prio in enumerate(
            [
                Priority.LOWEST,
                Priority.LOW,
                Priority.MEDIUM,
                Priority.HIGH,
                Priority.HIGHEST,
            ],
            start=1,
        ):
            storage = SQLiteStorage(":memory:")
            storage.init_db()
            top_issue = _make_repeating_issue(
                key=f"HOME-{100 + idx}",
                summary="Existing top task",
                priority=Priority.HIGHEST,
                recreate_after=None,
                rank="0|i00002:",
            )
            prev_issue = _make_repeating_issue(
                key=f"HOME-{200 + idx}",
                summary=f"Repeat {prio.value}",
                priority=prio,
                start_date="2026-04-01",
                due_date=None,
                recreate_after="!1w",
                rank="0|i00009:",
            )
            done_issue = prev_issue.model_copy(
                update={"status": JiraStatus(id="4", name="Done", category=StatusCategory.DONE)}
            )
            fake_jira = FakeJiraClient(initial_issues=[top_issue, done_issue])
            storage.save_issues([top_issue, done_issue])

            cloned = await clone_recurring_issue_if_needed(
                previous_issue=prev_issue,
                transitioned_issue=done_issue,
                jira_client=fake_jira,
                storage=storage,
                board_id="HOME",
                today=date(2026, 4, 10),
            )
            assert cloned is not None
            assert cloned.priority == prio
            assert cloned.rank is not None
            assert cloned.rank < top_issue.rank

    asyncio.run(_test())


def test_non_done_transition_does_not_clone() -> None:
    """Transitioning a repeating task to In Progress must NOT clone it."""
    client = TestClient(app)
    repeating = _make_repeating_issue(key="HOME-501", recreate_after="1w")
    client.post("/api/test/reset", json={"initial_issues": [repeating.model_dump(mode="json")]})

    # Via UI HTTP
    resp = client.post(
        "/api/issues/HOME-501/transition",
        json={"target_category": "inprogress"},
    )
    assert resp.status_code == 200
    client.post("/api/test/sync-drain")
    assert len(main_mod.storage.get_issues()) == 1

    # Via MCP
    resp_mcp = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 103,
            "method": "tools/call",
            "params": {
                "name": "home_tasks_transition_task",
                "arguments": {"task_key": "HOME-501", "target_category": "todo"},
            },
        },
    )
    assert resp_mcp.status_code == 200
    assert len(main_mod.storage.get_issues()) == 1


def test_already_done_task_does_not_duplicate_clone() -> None:
    """Re-transitioning an already Done repeating task must NOT create duplicate clones."""
    client = TestClient(app)
    already_done = _make_repeating_issue(
        key="HOME-601",
        status=JiraStatus(id="4", name="Done", category=StatusCategory.DONE),
        recreate_after="1w",
    )
    client.post(
        "/api/test/reset",
        json={"initial_issues": [already_done.model_dump(mode="json")]},
    )

    # Via UI HTTP
    resp = client.post(
        "/api/issues/HOME-601/transition",
        json={"target_category": "done"},
    )
    assert resp.status_code == 200
    client.post("/api/test/sync-drain")
    assert len(main_mod.storage.get_issues()) == 1

    # Via MCP
    resp_mcp = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 104,
            "method": "tools/call",
            "params": {
                "name": "home_tasks_transition_task",
                "arguments": {"task_key": "HOME-601", "target_category": "done"},
            },
        },
    )
    assert resp_mcp.status_code == 200
    tool_res = json.loads(resp_mcp.json()["result"]["content"][0]["text"])
    assert "recreated_task" not in tool_res
    assert len(main_mod.storage.get_issues()) == 1


def test_task_without_recreate_after_does_not_clone() -> None:
    """Transitioning a task with recreate_after=None to Done must NOT clone it."""
    client = TestClient(app)
    non_repeating = _make_repeating_issue(key="HOME-701", recreate_after=None)
    client.post(
        "/api/test/reset",
        json={"initial_issues": [non_repeating.model_dump(mode="json")]},
    )

    resp = client.post(
        "/api/issues/HOME-701/transition",
        json={"target_category": "done"},
    )
    assert resp.status_code == 200
    client.post("/api/test/sync-drain")
    assert len(main_mod.storage.get_issues()) == 1


def test_task_with_invalid_recreate_after_skips_clone_without_crashing() -> None:
    """Transitioning a task with invalid recreate_after logs a warning and does not crash."""
    client = TestClient(app)
    bad_repeat = _make_repeating_issue(key="HOME-702", recreate_after="every-tuesday")
    client.post(
        "/api/test/reset",
        json={"initial_issues": [bad_repeat.model_dump(mode="json")]},
    )

    resp = client.post(
        "/api/issues/HOME-702/transition",
        json={"target_category": "done"},
    )
    assert resp.status_code == 200
    assert resp.json()["status"]["category"] == "done"
    client.post("/api/test/sync-drain")
    assert len(main_mod.storage.get_issues()) == 1


def test_webhook_done_transition_never_clones_repeating_task() -> None:
    """CRITICAL: Jira webhooks reporting a repeating task moved to Done MUST NOT clone."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        repeating = _make_repeating_issue(
            key="HOME-801",
            summary="Webhook repeating task",
            recreate_after="!1w",
            start_date="2026-04-01",
            due_date="2026-04-05",
        )
        fake_jira = FakeJiraClient(initial_issues=[repeating])
        storage.save_issues([repeating])

        events: list[dict[str, Any]] = []

        async def capture_broadcast(event_type: str, message: dict[str, Any]) -> None:
            events.append({"event_type": event_type, "message": message})

        processor = JiraWebhookProcessor(
            jira_client=fake_jira,
            storage=storage,
            broadcast_func=capture_broadcast,
        )

        webhook_payload = {
            "webhookEvent": "jira:issue_updated",
            "issue": {
                "id": "801",
                "key": "HOME-801",
                "fields": {
                    "summary": "Webhook repeating task",
                    "customfield_10027": "!1w",
                    "customfield_10015": "2026-04-01",
                    "duedate": "2026-04-05",
                    "status": {
                        "id": "4",
                        "name": "Done",
                        "statusCategory": {"id": 3, "key": "done", "name": "Done"},
                    },
                },
            },
        }
        result = await processor.process_payload(webhook_payload)
        assert result["status"] == "processed"
        assert result["status_category"] == "done"

        # Strictly ONLY the original issue exists in storage and Jira client
        assert len(storage.get_issues()) == 1
        assert len(fake_jira._issues) == 1
        assert all(e["event_type"] != "issue_created" for e in events)

    asyncio.run(_test())

    # Also verify via HTTP POST /api/webhooks/jira endpoint
    client = TestClient(app)
    repeating = _make_repeating_issue(key="HOME-802", recreate_after="1w")
    client.post("/api/test/reset", json={"initial_issues": [repeating.model_dump(mode="json")]})
    res = client.post(
        "/api/webhooks/jira",
        json={
            "webhookEvent": "jira:issue_updated",
            "issue": {
                "id": "802",
                "key": "HOME-802",
                "fields": {
                    "summary": repeating.summary,
                    "customfield_10027": "1w",
                    "status": {
                        "id": "4",
                        "name": "Done",
                        "statusCategory": {"id": 3, "key": "done", "name": "Done"},
                    },
                },
            },
        },
    )
    assert res.status_code == 200
    assert len(main_mod.storage.get_issues()) == 1


def test_jira_cloud_client_clone_payload_and_rank_to_top() -> None:
    """Verify JiraCloudClient preserves original priority, sends calculated dates &
    customfield_10027, and ranks the cloned issue before the current top issue."""

    async def _test() -> None:
        recorded_requests: list[tuple[str, str, dict[str, Any] | None]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            body = json.loads(request.content.decode("utf-8")) if request.content else None
            recorded_requests.append((request.method, request.url.path, body))

            if request.method == "POST" and request.url.path == "/rest/api/3/issue":
                return httpx.Response(201, json={"id": "999", "key": "HOME-999"})

            if (
                request.method == "GET"
                and request.url.path == "/rest/api/3/issue/HOME-999/transitions"
            ):
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "11",
                                "name": "Ready",
                                "to": {
                                    "id": "10003",
                                    "name": "Ready",
                                    "statusCategory": {"key": "new"},
                                },
                            }
                        ]
                    },
                )

            if (
                request.method == "POST"
                and request.url.path == "/rest/api/3/issue/HOME-999/transitions"
            ):
                return httpx.Response(204)

            if request.method == "PUT" and request.url.path == "/rest/agile/1.0/issue/rank":
                return httpx.Response(204)

            if request.method == "POST" and request.url.path == "/rest/api/3/issueLink":
                return httpx.Response(201)

            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-999":
                return httpx.Response(
                    200,
                    json={
                        "id": "999",
                        "key": "HOME-999",
                        "fields": {
                            "summary": "Clean HVAC filter",
                            "description": {
                                "type": "doc",
                                "version": 1,
                                "content": [
                                    {
                                        "type": "paragraph",
                                        "content": [{"type": "text", "text": "Vacuum intake mesh"}],
                                    }
                                ],
                            },
                            "issuetype": {"name": "Task"},
                            "priority": {"name": "Low"},
                            "status": {
                                "id": "10003",
                                "name": "Ready",
                                "statusCategory": {"key": "new"},
                            },
                            "assignee": {
                                "accountId": "5b10ac8d82e05b22cc7d4ef5",
                                "displayName": "Jacek Marchwicki",
                            },
                            "customfield_10015": "2026-07-01",
                            "duedate": "2026-07-05",
                            "customfield_10027": "!3m",
                            "customfield_10019": "0|i00000:",
                            "updated": "2026-04-10T12:00:00Z",
                        },
                    },
                )

            return httpx.Response(404, json={"errorMessages": [f"Unexpected {request.url}"]})

        transport = httpx.MockTransport(handler)
        http_client = httpx.AsyncClient(base_url="https://home.atlassian.net", transport=transport)
        settings = JiraDashboardSettings(
            jira_url="https://home.atlassian.net",
            jira_email="user@example.com",
            jira_api_token="token",
            jira_board_id="HOME",
        )
        cloud_client = JiraCloudClient(settings=settings, http_client=http_client)

        storage = SQLiteStorage(":memory:")
        storage.init_db()
        storage.save_board_meta(
            board_id="HOME",
            board_name="Home Board",
            sprint_name="Active",
            jira_url="https://home.atlassian.net",
            columns=[
                BoardColumn(
                    id="col-backlog", name="Backlog", category=StatusCategory.TODO, status_ids=["1"]
                ),
                BoardColumn(
                    id="col-ready", name="Ready", category=StatusCategory.TODO, status_ids=["10003"]
                ),
                BoardColumn(
                    id="col-done", name="Done", category=StatusCategory.DONE, status_ids=["4"]
                ),
            ],
        )

        top_issue = _make_repeating_issue(
            key="HOME-100",
            summary="Top existing task",
            recreate_after=None,
            rank="0|i00001:",
        )
        prev_issue = _make_repeating_issue(
            key="HOME-250",
            summary="Clean HVAC filter",
            description="Vacuum intake mesh",
            priority=Priority.LOW,
            assignee=JiraUser(
                account_id="5b10ac8d82e05b22cc7d4ef5",
                display_name="Jacek Marchwicki",
            ),
            start_date="2026-04-01",
            due_date="2026-04-05",
            recreate_after="!3m",
            rank="0|i00005:",
        )
        done_issue = prev_issue.model_copy(
            update={"status": JiraStatus(id="4", name="Done", category=StatusCategory.DONE)}
        )
        storage.save_issues([top_issue, done_issue])

        broadcast_mock = AsyncMock()
        cloned = await clone_recurring_issue_if_needed(
            previous_issue=prev_issue,
            transitioned_issue=done_issue,
            jira_client=cloud_client,
            storage=storage,
            board_id="HOME",
            broadcast_func=broadcast_mock,
            today=date(2026, 4, 10),
        )
        await cloud_client.close()

        assert cloned is not None
        assert cloned.key == "HOME-999"
        assert cloned.priority == Priority.LOW
        assert cloned.start_date == "2026-07-01"
        assert cloned.due_date == "2026-07-05"
        assert cloned.recreate_after == "!3m"
        assert cloned.rank is not None and cloned.rank < top_issue.rank

        # Assert exact Jira Cloud POST /rest/api/3/issue payload
        create_reqs = [
            r for r in recorded_requests if r[0] == "POST" and r[1] == "/rest/api/3/issue"
        ]
        assert len(create_reqs) == 1
        fields = create_reqs[0][2]["fields"]
        assert fields["summary"] == "Clean HVAC filter"
        assert fields["project"] == {"key": "HOME"}
        assert fields["priority"] == {"name": "Low"}
        assert fields["customfield_10015"] == "2026-07-01"
        assert fields["duedate"] == "2026-07-05"
        assert fields["customfield_10027"] == "!3m"
        assert fields["assignee"] == {"accountId": "5b10ac8d82e05b22cc7d4ef5"}
        assert fields["description"]["type"] == "doc"

        # Assert Jira Agile rank-to-top call
        rank_reqs = [
            r for r in recorded_requests if r[0] == "PUT" and r[1] == "/rest/agile/1.0/issue/rank"
        ]
        assert len(rank_reqs) == 1
        assert rank_reqs[0][2] == {
            "issues": ["HOME-999"],
            "rankBeforeIssue": "HOME-100",
        }

        # Assert Jira Cloud POST /rest/api/3/issueLink call (inwardIssue=clone, outwardIssue=source)
        link_reqs = [
            r for r in recorded_requests if r[0] == "POST" and r[1] == "/rest/api/3/issueLink"
        ]
        assert len(link_reqs) == 1
        assert link_reqs[0][2] == {
            "type": {"name": "Cloners"},
            "inwardIssue": {"key": "HOME-999"},
            "outwardIssue": {"key": "HOME-250"},
        }

        # Assert bidirectional links persisted on both clone and source in storage
        stored_clone = storage.get_issue("HOME-999")
        stored_source = storage.get_issue("HOME-250")
        assert stored_clone is not None and stored_source is not None
        assert any(
            lnk.relationship == "clones"
            and lnk.direction == "outward"
            and lnk.issue.key == "HOME-250"
            for lnk in stored_clone.issue_links
        )
        assert any(
            lnk.relationship == "is cloned by"
            and lnk.direction == "inward"
            and lnk.issue.key == "HOME-999"
            for lnk in stored_source.issue_links
        )

        # Broadcast called twice: issue_created (clone) and issue_updated (source)
        assert broadcast_mock.await_count == 2
        created_msg = broadcast_mock.call_args_list[0][0][0]
        updated_msg = broadcast_mock.call_args_list[1][0][0]
        assert created_msg["event"] == "issue_created"
        assert created_msg["issue_key"] == "HOME-999"
        assert any(
            lnk["relationship"] == "clones" and lnk["issue"]["key"] == "HOME-250"
            for lnk in created_msg["issue"]["issue_links"]
        )
        assert updated_msg["event"] == "issue_updated"
        assert updated_msg["issue_key"] == "HOME-250"
        assert any(
            lnk["relationship"] == "is cloned by" and lnk["issue"]["key"] == "HOME-999"
            for lnk in updated_msg["issue"]["issue_links"]
        )

    asyncio.run(_test())


def test_link_issues_failure_does_not_abort_clone_persistence_or_broadcast() -> None:
    """If link_issues fails, the clone is still persisted and broadcast without bogus links."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        prev_issue = _make_repeating_issue(
            key="HOME-950",
            summary="Replace furnace filter",
            recreate_after="!1m",
            start_date="2026-04-01",
            due_date="2026-04-05",
        )
        done_issue = prev_issue.model_copy(
            update={"status": JiraStatus(id="4", name="Done", category=StatusCategory.DONE)}
        )
        fake_jira = FakeJiraClient(initial_issues=[done_issue])
        storage.save_issues([done_issue])

        async def failing_link(*args: Any, **kwargs: Any) -> None:
            raise JiraAPIError(
                "Jira Forbidden (403): Missing Link Issues permission", status_code=403
            )

        fake_jira.link_issues = failing_link  # type: ignore[method-assign]

        broadcast_events: list[dict[str, Any]] = []

        async def capture(msg: dict[str, Any]) -> None:
            broadcast_events.append(msg)

        cloned = await clone_recurring_issue_if_needed(
            previous_issue=prev_issue,
            transitioned_issue=done_issue,
            jira_client=fake_jira,
            storage=storage,
            board_id="HOME",
            broadcast_func=capture,
            today=date(2026, 4, 10),
        )

        # Cloned issue must still succeed, persist, and broadcast issue_created
        assert cloned is not None
        assert cloned.key != "HOME-950"
        assert cloned.issue_links == []

        stored_clone = storage.get_issue(cloned.key)
        stored_source = storage.get_issue("HOME-950")
        assert stored_clone is not None and stored_source is not None
        assert stored_clone.issue_links == []
        assert stored_source.issue_links == []

        assert len(broadcast_events) == 1
        assert broadcast_events[0]["event"] == "issue_created"
        assert broadcast_events[0]["issue_key"] == cloned.key

    asyncio.run(_test())


def test_clone_failure_does_not_break_done_transition() -> None:
    """Transient Jira error during cloning must be logged and NOT fail the Done transition."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        repeating = _make_repeating_issue(key="HOME-901", recreate_after="1w")
        fake_jira = FakeJiraClient(initial_issues=[repeating])
        storage.save_issues([repeating])

        # Fail create_issue while letting transition_issue succeed
        async def failing_create(*args: Any, **kwargs: Any) -> JiraIssue:
            raise JiraAPIError("Simulated transient Jira error", status_code=503)

        fake_jira.create_issue = failing_create  # type: ignore[method-assign]

        broadcast_events: list[dict[str, Any]] = []

        async def capture(msg: dict[str, Any]) -> None:
            broadcast_events.append(msg)

        worker = JiraSyncWorker(storage, fake_jira, ws_broadcast_func=capture)
        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-done-clone-err",
            action_type="transition_issue",
            issue_key="HOME-901",
            payload={"target_category": "done", "target_status": "Done"},
            base_updated_at=repeating.updated_at,
        )

        processed = await worker.process_next_pending()
        assert processed is True

        # Done transition must be marked completed and persisted despite clone failure
        outbox_item = storage.get_outbox_item(outbox_id)
        assert outbox_item is not None
        assert outbox_item["status"] == "completed"

        local_issue = storage.get_issue("HOME-901")
        assert local_issue is not None
        assert local_issue.is_done()

        assert any(e["event"] == "issue_transitioned" for e in broadcast_events)
        assert not any(e["event"] == "issue_created" for e in broadcast_events)

    asyncio.run(_test())


def test_concurrent_clone_recurring_issue_calls_create_only_one_clone() -> None:
    """Concurrent clone_recurring_issue_if_needed calls for the same source_key only clone once."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        prev_issue = _make_repeating_issue(key="HOME-960", recreate_after="1w")
        done_issue = prev_issue.model_copy(
            update={"status": JiraStatus(id="4", name="Done", category=StatusCategory.DONE)}
        )
        storage.save_issues([done_issue])

        create_calls = 0

        class SlowCloneJira(FakeJiraClient):
            async def create_issue(self, **kwargs: Any) -> JiraIssue:
                nonlocal create_calls
                create_calls += 1
                await asyncio.sleep(0.05)
                return await super().create_issue(**kwargs)

        slow_jira = SlowCloneJira(initial_issues=[done_issue])

        results = await asyncio.gather(
            clone_recurring_issue_if_needed(
                previous_issue=prev_issue,
                transitioned_issue=done_issue,
                jira_client=slow_jira,
                storage=storage,
                board_id="HOME",
                today=date(2026, 4, 10),
            ),
            clone_recurring_issue_if_needed(
                previous_issue=prev_issue,
                transitioned_issue=done_issue,
                jira_client=slow_jira,
                storage=storage,
                board_id="HOME",
                today=date(2026, 4, 10),
            ),
        )

        created_clones = [r for r in results if r is not None]
        assert len(created_clones) == 1
        assert create_calls == 1
        assert len([i for i in storage.get_issues() if i.key != "HOME-960"]) == 1

    asyncio.run(_test())


def test_reopening_and_recompleting_recurring_issue_does_not_clone_again() -> None:
    """Re-opening and re-completing an already cloned issue must NOT create a second clone."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        todo_issue = _make_repeating_issue(key="HOME-970", recreate_after="1w")
        done_issue = todo_issue.model_copy(
            update={"status": JiraStatus(id="4", name="Done", category=StatusCategory.DONE)}
        )
        storage.save_issues([done_issue])
        fake_jira = FakeJiraClient(initial_issues=[done_issue])

        first_clone = await clone_recurring_issue_if_needed(
            previous_issue=todo_issue,
            transitioned_issue=done_issue,
            jira_client=fake_jira,
            storage=storage,
            board_id="HOME",
            today=date(2026, 4, 10),
        )
        assert first_clone is not None

        # Simulate re-opening and completing HOME-970 again (even without links on passed objects)
        second_clone = await clone_recurring_issue_if_needed(
            previous_issue=todo_issue,
            transitioned_issue=done_issue,
            jira_client=fake_jira,
            storage=storage,
            board_id="HOME",
            today=date(2026, 4, 10),
        )
        assert second_clone is None

        # Also verify fresh storage (no recurrence_clones row) still skips if inward link exists
        fresh_storage = SQLiteStorage(":memory:")
        fresh_storage.init_db()
        source_with_inward_link = done_issue.model_copy(
            update={
                "issue_links": [
                    JiraIssueLink(
                        id="link-existing",
                        relationship="is cloned by",
                        direction="inward",
                        issue=JiraLinkedIssue(
                            id="971", key=first_clone.key, summary=first_clone.summary
                        ),
                    )
                ]
            }
        )
        fresh_storage.save_issues([source_with_inward_link])
        third_clone = await clone_recurring_issue_if_needed(
            previous_issue=todo_issue,
            transitioned_issue=done_issue,
            jira_client=fake_jira,
            storage=fresh_storage,
            board_id="HOME",
            today=date(2026, 4, 10),
        )
        assert third_clone is None

    asyncio.run(_test())


def test_pre_create_failure_releases_recurrence_claim_allowing_retry() -> None:
    """If jira_client.create_issue fails BEFORE creating an issue, claim is released for retry."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        prev_issue = _make_repeating_issue(key="HOME-980", recreate_after="1w")
        done_issue = prev_issue.model_copy(
            update={"status": JiraStatus(id="4", name="Done", category=StatusCategory.DONE)}
        )
        storage.save_issues([done_issue])

        should_fail = True

        class FlakyCreateJira(FakeJiraClient):
            async def create_issue(self, **kwargs: Any) -> JiraIssue:
                if should_fail:
                    raise JiraAPIError("Transient 503 outage", status_code=503)
                return await super().create_issue(**kwargs)

        flaky_jira = FlakyCreateJira(initial_issues=[done_issue])

        # First attempt fails before Jira issue creation
        first = await clone_recurring_issue_if_needed(
            previous_issue=prev_issue,
            transitioned_issue=done_issue,
            jira_client=flaky_jira,
            storage=storage,
            board_id="HOME",
            today=date(2026, 4, 10),
        )
        assert first is None

        # Retry after outage clears must succeed because claim was released
        should_fail = False
        second = await clone_recurring_issue_if_needed(
            previous_issue=prev_issue,
            transitioned_issue=done_issue,
            jira_client=flaky_jira,
            storage=storage,
            board_id="HOME",
            today=date(2026, 4, 10),
        )
        assert second is not None
        assert second.key != "HOME-980"

    asyncio.run(_test())
