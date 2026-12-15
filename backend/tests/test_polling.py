"""Unit tests for fallback polling loop."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock

from jira_dashboard.domain import StatusCategory
from jira_dashboard.presentation import main
from jira_dashboard.presentation.main import fallback_polling_loop, poll_board_issues


def test_poll_board_issues_detects_delta_and_broadcasts(monkeypatch) -> None:
    """Verify poll_board_issues broadcasts delta updates when issue state changes."""

    async def _test() -> None:
        # Seed initial state in _cached_issue_state
        main._cached_issue_state.clear()
        main._cached_issue_state["PROJ-101"] = "todo:Configure Ingress:2026-10-04T00:00:00Z"

        # Mock broadcast_mutation_event
        mock_broadcast = AsyncMock()
        monkeypatch.setattr(main, "broadcast_mutation_event", mock_broadcast)

        # Transition PROJ-101 in fake client to Done
        await main.jira_client.transition_issue("PROJ-101", StatusCategory.DONE)

        # Execute direct poll
        await poll_board_issues("engineering-1", force=True)

        # Verify broadcast was called with updated PROJ-101 issue
        assert mock_broadcast.called
        proj_101_calls = [
            call
            for call in mock_broadcast.call_args_list
            if (call.kwargs.get("message") or call.args[1]).get("issue_key") == "PROJ-101"
        ]
        assert len(proj_101_calls) == 1
        call = proj_101_calls[0]
        event_type = call.kwargs.get("event_type") or call.args[0]
        message = call.kwargs.get("message") or call.args[1]
        assert event_type == "issue_transitioned"
        assert message["event"] == "issue_transitioned"
        assert message["issue_key"] == "PROJ-101"
        assert message["status_category"] == "done"

    asyncio.run(_test())


def test_fallback_polling_loop_lifecycle() -> None:
    """Verify fallback_polling_loop runs and halts cleanly on stop_event."""

    async def _test() -> None:
        stop_event = asyncio.Event()

        task = asyncio.create_task(
            fallback_polling_loop(poll_interval=10, board_id="engineering-1", stop_event=stop_event)
        )
        await asyncio.sleep(0.01)
        stop_event.set()
        await task
        assert stop_event.is_set()

    asyncio.run(_test())


def test_poll_board_issues_detects_assignee_rename_and_updates_storage(monkeypatch) -> None:
    """Verify polling detects assignee display name change and refreshes storage."""
    from unittest.mock import MagicMock

    from jira_dashboard.domain.models import IssueType, JiraIssue, JiraStatus, JiraUser, Priority

    async def _test() -> None:
        issue_old = JiraIssue(
            id="201",
            key="HOME-201",
            summary="Clean kitchen",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="10", name="To Do", category=StatusCategory.TODO),
            assignee=JiraUser(account_id="acc-1", display_name="Old Name"),
            updated_at="2026-10-05T10:00:00Z",
        )
        issue_renamed = issue_old.model_copy(
            update={"assignee": JiraUser(account_id="acc-1", display_name="New Name")}
        )

        main._cached_issue_state.clear()
        mock_broadcast = AsyncMock()
        mock_replace = MagicMock()
        monkeypatch.setattr(main, "broadcast_mutation_event", mock_broadcast)
        monkeypatch.setattr(main.storage, "replace_all_issues", mock_replace)

        # First poll seeds state with old name
        monkeypatch.setattr(
            main.jira_client, "get_board_issues", AsyncMock(return_value=[issue_old])
        )
        await poll_board_issues("HOME", force=True)
        assert not mock_broadcast.called

        # Second poll returns same updated_at, but assignee display_name changed
        monkeypatch.setattr(
            main.jira_client, "get_board_issues", AsyncMock(return_value=[issue_renamed])
        )
        await poll_board_issues("HOME", force=True)

        assert mock_broadcast.called
        assert mock_replace.call_count >= 2
        assert mock_replace.call_args[0][0][0].assignee.display_name == "New Name"

    asyncio.run(_test())


def test_poll_board_issues_skips_jira_when_storage_meta_is_fresh(monkeypatch) -> None:
    """poll_board_issues skips Jira fetch when persisted board_meta was recently synced."""
    from unittest.mock import MagicMock

    from jira_dashboard.adapters import DEFAULT_COLUMNS

    async def _test() -> None:
        main.storage.clear_all_data()
        main.storage.save_board_meta(
            board_id="FRESH-BOARD",
            board_name="Fresh Board",
            sprint_name="Sprint",
            jira_url="https://jira.example.com",
            columns=list(DEFAULT_COLUMNS),
        )
        monkeypatch.setattr(main.settings, "polling_interval_seconds", 3600)

        mock_get_issues = AsyncMock(return_value=[])
        mock_replace = MagicMock()
        monkeypatch.setattr(main.jira_client, "get_board_issues", mock_get_issues)
        monkeypatch.setattr(main.storage, "replace_all_issues", mock_replace)

        await poll_board_issues("FRESH-BOARD")

        mock_get_issues.assert_not_awaited()
        mock_replace.assert_not_called()

    asyncio.run(_test())


def test_cold_startup_board_cache_reuses_fresh_storage_and_refreshes_when_stale_or_forced(
    monkeypatch,
) -> None:
    """Verify cold-start GET /api/board reuses fresh persisted cache, refetches on stale/refresh."""
    import time

    from fastapi.testclient import TestClient

    from jira_dashboard.adapters import DEFAULT_COLUMNS
    from jira_dashboard.domain.models import IssueType, JiraIssue, JiraStatus, Priority
    from jira_dashboard.presentation.main import app

    client = TestClient(app)
    board_id = main.settings.jira_board_id

    persisted_issue = JiraIssue(
        id="901",
        key="HOME-901",
        summary="Persisted Fresh Issue",
        issue_type=IssueType.TASK,
        priority=Priority.MEDIUM,
        status=JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
        rank="0|i00001:",
        updated_at="2026-10-05T10:00:00Z",
    )
    remote_issue = JiraIssue(
        id="902",
        key="HOME-902",
        summary="Live Jira Issue",
        issue_type=IssueType.TASK,
        priority=Priority.HIGH,
        status=JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
        rank="0|i00001:",
        updated_at="2026-10-05T11:00:00Z",
    )

    main.storage.clear_all_data()
    main.storage.save_issues([persisted_issue])
    main.storage.save_board_meta(
        board_id=board_id,
        board_name="Cached Board",
        sprint_name="Sprint",
        jira_url="https://jira.example.com",
        columns=list(DEFAULT_COLUMNS),
    )

    # Simulate cold container startup
    main._cached_board_response = None
    main._board_cache_timestamp = 0.0
    monkeypatch.setattr(main.settings, "polling_interval_seconds", 3600)
    monkeypatch.setattr(main.settings, "board_cache_ttl_seconds", 3600)

    mock_get_issues = AsyncMock(return_value=[remote_issue])
    mock_get_cols = AsyncMock(return_value=list(DEFAULT_COLUMNS))
    monkeypatch.setattr(main.jira_client, "get_board_issues", mock_get_issues)
    monkeypatch.setattr(main.jira_client, "get_board_columns", mock_get_cols)

    # 1. Cold start with fresh persisted cache -> serves storage without calling Jira
    res_fresh = client.get("/api/board")
    assert res_fresh.status_code == 200
    assert res_fresh.json()["issues"][0]["key"] == "HOME-901"
    mock_get_issues.assert_not_awaited()

    # 2. Explicit ?refresh=true bypasses fresh cache and hits Jira
    res_refresh = client.get("/api/board?refresh=true")
    assert res_refresh.status_code == 200
    assert res_refresh.json()["issues"][0]["key"] == "HOME-902"
    assert mock_get_issues.await_count == 1

    # 3. Cold start with STALE persisted cache (>= TTL) -> fetches live from Jira
    main._cached_board_response = None
    main._board_cache_timestamp = 0.0
    orig_get_meta = main.storage.get_board_meta

    def stale_meta(b_id: str):
        meta = orig_get_meta(b_id)
        if meta is not None:
            meta["last_synced_at"] = time.time() - 7200
        return meta

    monkeypatch.setattr(main.storage, "get_board_meta", stale_meta)
    res_stale = client.get("/api/board")
    assert res_stale.status_code == 200
    assert res_stale.json()["issues"][0]["key"] == "HOME-902"
    assert mock_get_issues.await_count == 2


def test_poll_board_issues_broadcasts_issue_created_for_new_issues_after_seed(
    monkeypatch,
) -> None:
    """After initial seeding, polling newly discovered issues broadcasts issue_created."""
    from jira_dashboard.domain.models import IssueType, JiraIssue, JiraStatus, Priority

    async def _test() -> None:
        existing = JiraIssue(
            id="301",
            key="HOME-301",
            summary="Existing Task",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="10", name="Ready", category=StatusCategory.TODO),
            updated_at="2026-10-05T10:00:00Z",
        )
        brand_new = JiraIssue(
            id="302",
            key="HOME-302",
            summary="Newly Discovered Task",
            issue_type=IssueType.TASK,
            priority=Priority.HIGH,
            status=JiraStatus(id="10", name="Ready", category=StatusCategory.TODO),
            updated_at="2026-10-05T10:05:00Z",
        )

        main._cached_issue_state.clear()
        mock_broadcast = AsyncMock()
        monkeypatch.setattr(main, "broadcast_mutation_event", mock_broadcast)

        # First poll seeds _cached_issue_state -> no broadcasts
        monkeypatch.setattr(
            main.jira_client, "get_board_issues", AsyncMock(return_value=[existing])
        )
        await poll_board_issues("HOME", force=True)
        assert not mock_broadcast.called

        # Second poll discovers brand_new -> must broadcast issue_created
        monkeypatch.setattr(
            main.jira_client, "get_board_issues", AsyncMock(return_value=[existing, brand_new])
        )
        await poll_board_issues("HOME", force=True)

        assert mock_broadcast.call_count == 1
        kwargs = mock_broadcast.call_args.kwargs
        assert kwargs["event_type"] == "issue_created"
        assert kwargs["message"]["event"] == "issue_created"
        assert kwargs["message"]["issue_key"] == "HOME-302"

    asyncio.run(_test())


def test_poll_and_fetch_preserve_pending_temp_issues_in_cached_board(monkeypatch) -> None:
    """poll_board_issues and fetch_and_cache_board keep preserved pending TMP- issues in memory."""
    from jira_dashboard.domain.models import IssueType, JiraIssue, JiraStatus, Priority

    async def _test() -> None:
        jira_issue = JiraIssue(
            id="401",
            key="HOME-401",
            summary="Remote Jira Issue",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="10", name="Ready", category=StatusCategory.TODO),
            rank="0|i00010:",
            updated_at="2026-10-05T10:00:00Z",
        )
        temp_issue = JiraIssue(
            id="TMP-pending12345",
            key="TMP-pending12345",
            summary="Unsynced Local Task",
            issue_type=IssueType.TASK,
            priority=Priority.HIGH,
            status=JiraStatus(id="10", name="Ready", category=StatusCategory.TODO),
            rank="0|i00001:",
            updated_at="2026-10-05T10:01:00Z",
        )

        main.storage.clear_all_data()
        main.storage.upsert_issue(temp_issue)
        main.storage.enqueue_outbox(
            client_mutation_id="mut-preserved-temp",
            action_type="create_issue",
            issue_key=temp_issue.key,
            payload={"summary": temp_issue.summary, "board_id": "HOME"},
        )
        main._cached_board_response = None
        main._board_cache_timestamp = 0.0
        main._cached_issue_state.clear()

        monkeypatch.setattr(
            main.jira_client, "get_board_issues", AsyncMock(return_value=[jira_issue])
        )
        monkeypatch.setattr(main.jira_client, "get_board_columns", AsyncMock(return_value=[]))

        board = await main.fetch_and_cache_board(force=True)
        assert {i.key for i in board.issues} == {"HOME-401", "TMP-pending12345"}
        assert main._cached_board_response is not None
        assert {i.key for i in main._cached_board_response.issues} == {
            "HOME-401",
            "TMP-pending12345",
        }

        # Polling must also retain the pending TMP- issue in _cached_board_response.issues
        await poll_board_issues("HOME", force=True)
        assert {i.key for i in main._cached_board_response.issues} == {
            "HOME-401",
            "TMP-pending12345",
        }

        main.storage.clear_all_data()

    asyncio.run(_test())


def test_sync_broadcast_with_temp_key_seeds_state_and_inserts_when_temp_missing(
    monkeypatch,
) -> None:
    """_sync_broadcast with temp_key must update _cached_issue_state and insert real_issue even
    when temp_key is absent from _cached_board_response.issues."""
    from jira_dashboard.domain.models import IssueType, JiraIssue, JiraStatus, Priority

    async def _test() -> None:
        existing = JiraIssue(
            id="501",
            key="HOME-501",
            summary="Existing",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="10", name="Ready", category=StatusCategory.TODO),
            rank="0|i00010:",
            updated_at="2026-10-05T10:00:00Z",
        )
        synced = JiraIssue(
            id="502",
            key="HOME-502",
            summary="Synced From Offline",
            issue_type=IssueType.TASK,
            priority=Priority.HIGH,
            status=JiraStatus(id="10", name="Ready", category=StatusCategory.TODO),
            rank="0|i00001:",
            updated_at="2026-10-05T10:05:00Z",
        )

        main._cached_board_response = main.BoardResponse(
            board_id="HOME",
            board_name="HOME Board",
            sprint_name="Active",
            jira_url="https://jira.example.com",
            columns=[],
            issues=[existing],
            gemini_configured=False,
        )
        main._cached_issue_state.clear()
        main._cached_issue_state[existing.key] = main._issue_state_signature(existing)

        mock_broadcast = AsyncMock()
        monkeypatch.setattr(main, "broadcast_mutation_event", mock_broadcast)

        # temp_key is NOT in _cached_board_response.issues
        await main._sync_broadcast(
            {
                "event": "issue_created",
                "issue_key": synced.key,
                "temp_key": "TMP-missing999999",
                "board_id": "HOME",
                "issue": synced.model_dump(),
            }
        )

        assert {i.key for i in main._cached_board_response.issues} == {"HOME-501", "HOME-502"}
        assert "HOME-502" in main._cached_issue_state

        # Next poll seeing HOME-502 must NOT broadcast a duplicate issue_created
        mock_broadcast.reset_mock()
        monkeypatch.setattr(
            main.jira_client, "get_board_issues", AsyncMock(return_value=[existing, synced])
        )
        await poll_board_issues("HOME", force=True)
        assert not mock_broadcast.called

    asyncio.run(_test())
