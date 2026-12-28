"""Unit tests for Model Context Protocol (MCP) server endpoints.

Tests:
- MCP JSON-RPC 2.0 protocol over Streamable HTTP (/mcp)
- MCP SSE transport (GET /sse and POST /messages)
- Jira tool executions (jira_get_board, jira_list_issues, jira_get_issue,
  jira_create_issue, jira_transition_issue, jira_add_comment)
- Authentication enforcement on MCP endpoints
"""

from __future__ import annotations

import json
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from jira_dashboard.presentation.main import app


def test_mcp_create_issue_lands_on_top_with_existing_issues() -> None:
    """Verify that creating an issue via MCP when existing issues exist places it at the top."""
    client = TestClient(app)

    # 1. Initialize MCP session
    client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {"protocolVersion": "2024-11-05"},
        },
    )

    # 2. Create first task
    resp1 = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {
                "name": "jira_create_issue",
                "arguments": {
                    "summary": "First Task Created",
                    "priority": "Medium",
                },
            },
        },
    )
    assert resp1.status_code == 200
    res1 = json.loads(resp1.json()["result"]["content"][0]["text"])
    key1 = res1["key"]

    # 3. Create second task (should land on TOP of first task)
    resp2 = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "jira_create_issue",
                "arguments": {
                    "summary": "Second Task Created Should Land On Top",
                    "priority": "High",
                },
            },
        },
    )
    assert resp2.status_code == 200
    res2 = json.loads(resp2.json()["result"]["content"][0]["text"])
    key2 = res2["key"]

    # Fetch board and verify key2 is at index 0 (top)
    board_res = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {"name": "jira_get_board", "arguments": {}},
        },
    )
    assert board_res.status_code == 200
    board_data = json.loads(board_res.json()["result"]["content"][0]["text"])
    issue_keys = [i["key"] for i in board_data["issues"]]
    assert issue_keys[0] == key2
    assert key1 in issue_keys
    assert res2.get("rank") is not None
    assert res1.get("rank") is not None
    assert res2["rank"] < res1["rank"]


def test_mcp_handler_create_issue_calls_jira_client_with_rank_and_broadcasts() -> None:
    """Verify MCPServerHandler computes top rank, passes rank_before_key, and triggers broadcast."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    from jira_dashboard.domain.models import (
        IssueType,
        JiraIssue,
        JiraStatus,
        Priority,
        StatusCategory,
    )
    from jira_dashboard.presentation.mcp import MCPServerHandler

    async def _test() -> None:
        mock_client = MagicMock()
        existing_issue = JiraIssue(
            id="101",
            key="PROJ-101",
            summary="Existing Top Task",
            priority=Priority.MEDIUM,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
            rank="0|i00001:",
            updated_at="2026-10-21T00:00:00Z",
        )
        mock_client.get_board_issues = AsyncMock(return_value=[existing_issue])

        created_issue = JiraIssue(
            id="102",
            key="PROJ-102",
            summary="New MCP Task",
            priority=Priority.HIGH,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="ready", name="Ready", category=StatusCategory.TODO),
            rank="0|i00000:",
            updated_at="2026-10-21T00:00:00Z",
        )
        mock_client.create_issue = AsyncMock(return_value=created_issue)

        mock_storage = MagicMock()
        mock_storage.get_issues = MagicMock(return_value=[existing_issue])

        broadcast_mock = AsyncMock()

        handler = MCPServerHandler(
            jira_client=mock_client,
            storage=mock_storage,
            broadcast_func=broadcast_mock,
        )

        result = await handler.execute_tool(
            "jira_create_issue",
            {"summary": "New MCP Task", "priority": "High"},
        )
        assert result is not None

        # Verify rank and rank_before_key were passed to jira_client.create_issue
        mock_client.create_issue.assert_awaited_once()
        _, kwargs = mock_client.create_issue.call_args
        assert kwargs.get("status_name") == "Ready"
        assert "rank" in kwargs and kwargs["rank"] is not None
        assert kwargs["rank"] < "0|i00001:"
        assert kwargs.get("rank_before_key") == "PROJ-101"

        # Verify broadcast was called with issue_created event
        broadcast_mock.assert_awaited_once()
        event_data = broadcast_mock.call_args[0][0]
        assert event_data["event"] == "issue_created"
        assert event_data["issue"]["key"] == "PROJ-102"
        assert event_data["status_name"] == "Ready"

    asyncio.run(_test())

    """Verify standard MCP lifecycle via Streamable HTTP POST /mcp."""
    client = TestClient(app)

    # 1. initialize
    init_payload = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": {"name": "test-client", "version": "1.0"},
        },
    }
    resp = client.post("/mcp", json=init_payload)
    assert resp.status_code == 200
    assert "mcp-session-id" in resp.headers
    assert "mcp-protocol-version" in resp.headers
    assert resp.headers["mcp-protocol-version"] == "2024-11-05"
    session_id = resp.headers["mcp-session-id"]
    data = resp.json()
    assert data["jsonrpc"] == "2.0"
    assert data["id"] == 1
    assert "result" in data
    assert data["result"]["protocolVersion"] == "2024-11-05"
    assert data["result"]["serverInfo"]["name"] == "home-tasks-manager"
    assert "tools" in data["result"]["capabilities"]

    # 1b. notifications/initialized (returns 202 Accepted per Streamable HTTP spec)
    notif_payload = {"jsonrpc": "2.0", "method": "notifications/initialized"}
    resp_notif = client.post("/mcp", json=notif_payload, headers={"Mcp-Session-Id": session_id})
    assert resp_notif.status_code == 202

    # 2. ping
    ping_payload = {"jsonrpc": "2.0", "id": 2, "method": "ping"}
    resp = client.post("/mcp", json=ping_payload)
    assert resp.status_code == 200
    assert resp.json()["result"] == {}

    # 3. tools/list
    tools_payload = {"jsonrpc": "2.0", "id": 3, "method": "tools/list"}
    resp = client.post("/mcp", json=tools_payload)
    assert resp.status_code == 200
    tools = resp.json()["result"]["tools"]
    tool_names = [t["name"] for t in tools]
    assert "home_tasks_get_board" in tool_names
    assert "home_tasks_list_users" in tool_names
    assert "home_tasks_list_tasks" in tool_names
    assert "home_tasks_get_task" in tool_names
    assert "home_tasks_create_task" in tool_names
    assert "home_tasks_edit_task" in tool_names
    assert "home_tasks_assign_task" in tool_names
    assert "home_tasks_transition_task" in tool_names
    assert "home_tasks_add_comment" in tool_names

    # Verify home_tasks_create_task status default is "Ready"
    create_tool = next(t for t in tools if t["name"] == "home_tasks_create_task")
    status_prop = create_tool["inputSchema"]["properties"]["status"]
    assert status_prop.get("default") == "Ready"
    assert "defaults to 'Ready'" in status_prop.get("description", "")
    assert "status='Ready'" in create_tool.get("description", "")

    # Jira must not be mentioned anywhere in tool names or schemas
    for t in tools:
        assert not t["name"].startswith("jira_")
        serialized = json.dumps(t).lower()
        assert "jira" not in serialized, f"Tool {t['name']} mentions Jira: {serialized}"

    # Verify annotations on all tools
    for t in tools:
        assert "annotations" in t
        ann = t["annotations"]
        assert "readOnlyHint" in ann
        assert "destructiveHint" in ann
        assert "idempotentHint" in ann
        assert ann["openWorldHint"] is False

    # 4. tools/call -> home_tasks_get_board
    call_payload = {
        "jsonrpc": "2.0",
        "id": 4,
        "method": "tools/call",
        "params": {"name": "home_tasks_get_board", "arguments": {}},
    }
    resp = client.post("/mcp", json=call_payload)
    assert resp.status_code == 200
    res = resp.json()["result"]
    assert "content" in res
    assert len(res["content"]) > 0
    text_content = res["content"][0]["text"]
    board_data = json.loads(text_content)
    assert "tasks" in board_data

    # 5. tools/call -> home_tasks_create_task
    create_payload = {
        "jsonrpc": "2.0",
        "id": 5,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_create_task",
            "arguments": {
                "summary": "Clean the kitchen counter",
                "description": "Wipe surfaces and empty dishwasher",
                "task_type": "Task",
                "priority": "Medium",
            },
        },
    }
    resp = client.post("/mcp", json=create_payload)
    assert resp.status_code == 200
    create_res = json.loads(resp.json()["result"]["content"][0]["text"])
    assert "key" in create_res
    assert create_res.get("status_name") == "Ready"
    created_key = create_res["key"]

    # Verify newly created issue appears by default at the TOP of the board
    board_after = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 50,
            "method": "tools/call",
            "params": {"name": "home_tasks_get_board", "arguments": {}},
        },
    )
    assert board_after.status_code == 200
    board_after_data = json.loads(board_after.json()["result"]["content"][0]["text"])
    assert board_after_data["issues"][0]["key"] == created_key
    assert create_res.get("rank") is not None
    if len(board_after_data["issues"]) > 1:
        second_rank = board_after_data["issues"][1].get("rank")
        if second_rank:
            assert create_res["rank"] < second_rank

    # 5b. tools/call -> home_tasks_edit_task
    edit_payload = {
        "jsonrpc": "2.0",
        "id": 51,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_edit_task",
            "arguments": {
                "task_key": created_key,
                "summary": "Clean and sanitize kitchen counter",
                "priority": "High",
                "due_date": "2026-10-31",
            },
        },
    }
    resp_edit = client.post("/mcp", json=edit_payload)
    assert resp_edit.status_code == 200
    edit_res = json.loads(resp_edit.json()["result"]["content"][0]["text"])
    assert edit_res["key"] == created_key
    assert edit_res["summary"] == "Clean and sanitize kitchen counter"
    assert edit_res["priority"].lower() == "high"
    assert edit_res["due_date"] == "2026-10-31"

    # 6. tools/call -> home_tasks_get_task
    get_payload = {
        "jsonrpc": "2.0",
        "id": 6,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_get_task",
            "arguments": {"task_key": created_key},
        },
    }
    resp = client.post("/mcp", json=get_payload)
    assert resp.status_code == 200
    get_res = json.loads(resp.json()["result"]["content"][0]["text"])
    assert get_res["key"] == created_key
    assert get_res["summary"] == "Clean and sanitize kitchen counter"

    # 7. tools/call -> home_tasks_transition_task
    trans_payload = {
        "jsonrpc": "2.0",
        "id": 7,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_transition_task",
            "arguments": {"task_key": created_key, "target_category": "done"},
        },
    }
    resp = client.post("/mcp", json=trans_payload)
    assert resp.status_code == 200
    trans_res = json.loads(resp.json()["result"]["content"][0]["text"])
    assert trans_res["status"]["category"] == "done"

    # 8. tools/call -> home_tasks_add_comment
    comment_payload = {
        "jsonrpc": "2.0",
        "id": 8,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_add_comment",
            "arguments": {"task_key": created_key, "body": "Finished ahead of schedule!"},
        },
    }
    resp = client.post("/mcp", json=comment_payload)
    assert resp.status_code == 200
    comment_res = json.loads(resp.json()["result"]["content"][0]["text"])
    assert comment_res["body"] == "Finished ahead of schedule!"

    # 9. Verify backwards compatibility aliases: calling legacy jira_* names still works
    legacy_payload = {
        "jsonrpc": "2.0",
        "id": 9,
        "method": "tools/call",
        "params": {
            "name": "jira_get_issue",
            "arguments": {"issue_key": created_key},
        },
    }
    resp_legacy = client.post("/mcp", json=legacy_payload)
    assert resp_legacy.status_code == 200
    legacy_res = json.loads(resp_legacy.json()["result"]["content"][0]["text"])
    assert legacy_res["key"] == created_key


def test_mcp_streamable_http_sse_and_delete() -> None:
    """Verify Streamable HTTP GET /mcp SSE streaming and DELETE /mcp teardown."""
    import asyncio

    from starlette.requests import Request

    from jira_dashboard.presentation.main import mcp_endpoint, mcp_handler

    client = TestClient(app)
    test_session = "test-streamable-session-1"

    # Pre-populate session
    queue = mcp_handler.get_or_create_session(test_session)
    assert test_session in mcp_handler.sessions

    # Verify that streamable event generator yields message without legacy endpoint
    async def _test_gen() -> None:
        await queue.put(json.dumps({"jsonrpc": "2.0", "method": "notifications/test"}))

        scope = {
            "type": "http",
            "method": "GET",
            "path": "/mcp",
            "headers": [
                (b"accept", b"text/event-stream"),
                (b"mcp-session-id", test_session.encode("utf-8")),
                (b"mcp-protocol-version", b"2025-11-25"),
            ],
        }
        req = Request(scope)
        resp = await mcp_endpoint(req)
        assert resp.status_code == 200
        assert resp.headers["content-type"] == "text/event-stream"
        assert resp.headers["mcp-session-id"] == test_session
        assert resp.headers["mcp-protocol-version"] == "2025-11-25"

        first_chunk = await resp.body_iterator.__anext__()
        assert first_chunk == ": ping\n\n"
        second_chunk = await resp.body_iterator.__anext__()
        assert "event: endpoint" not in second_chunk
        assert "event: message" in second_chunk
        await resp.body_iterator.aclose()

    asyncio.run(_test_gen())

    # DELETE /mcp
    del_resp = client.delete(
        "/mcp",
        headers={"Mcp-Session-Id": test_session},
    )
    assert del_resp.status_code == 200
    assert test_session not in mcp_handler.sessions


def test_mcp_sse_transport() -> None:
    """Verify legacy/SSE transport endpoints (GET /sse and POST /messages)."""
    client = TestClient(app)

    # 1. Create a session and verify POST /messages
    from jira_dashboard.presentation.main import mcp_handler

    session_id = mcp_handler.create_session()
    messages_endpoint = f"/messages?session_id={session_id}"

    resp = client.post(
        messages_endpoint,
        json={"jsonrpc": "2.0", "id": 10, "method": "ping"},
    )
    assert resp.status_code == 200
    assert resp.json()["result"] == {}

    # Verify message was queued for SSE delivery
    queue = mcp_handler.sessions.get(session_id)
    assert queue is not None
    assert not queue.empty()
    queued_item = json.loads(queue.get_nowait())
    assert queued_item["id"] == 10
    assert queued_item["result"] == {}
    mcp_handler.remove_session(session_id)


def test_mcp_auth_protection(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify MCP endpoints enforce Google OAuth authentication when enabled."""
    monkeypatch.setenv("AUTH_MODE", "gcp_oauth")
    monkeypatch.setenv("ALLOWED_EMAILS", "authorized@example.com")
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "mock-client-id")

    client = TestClient(app)

    # 1. HEAD /mcp -> 200 OK (pre-flight reachability probe)
    resp_head = client.head("/mcp")
    assert resp_head.status_code == 200

    # 2. GET /mcp -> 200 OK (server status)
    resp_get = client.get("/mcp")
    assert resp_get.status_code == 200
    assert resp_get.json()["name"] == "home-tasks-manager"

    # 3. Unauthenticated discovery (initialize, ping, tools/list) -> 200
    resp_init = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert resp_init.status_code == 200
    assert "protocolVersion" in resp_init.json()["result"]

    resp_tools = client.post("/mcp", json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
    assert resp_tools.status_code == 200
    assert "tools" in resp_tools.json()["result"]

    # 4. Protected tool execution (tools/call) without auth -> 401 with RFC 9728 challenge
    call_payload = {
        "jsonrpc": "2.0",
        "id": 3,
        "method": "tools/call",
        "params": {"name": "jira_get_board", "arguments": {}},
    }
    resp = client.post("/mcp", json=call_payload)
    assert resp.status_code == 401
    assert "www-authenticate" in resp.headers
    www_auth = resp.headers["www-authenticate"]
    assert 'realm="mcp"' in www_auth
    assert "resource_metadata=" in www_auth
    assert ".well-known/oauth-protected-resource" in www_auth

    # 5. Call tools/call with unauthorized token -> 403
    with patch("jira_dashboard.presentation.auth.verify_google_bearer_token") as mock_verify:
        mock_verify.return_value = {"email": "unauthorized@example.com"}
        resp = client.post(
            "/mcp",
            json=call_payload,
            headers={"Authorization": "Bearer mock-token"},
        )
        assert resp.status_code == 403

    # 6. Call tools/call with authorized token -> 200
    with patch("jira_dashboard.presentation.auth.verify_google_bearer_token") as mock_verify:
        mock_verify.return_value = {"email": "authorized@example.com"}
        resp = client.post(
            "/mcp",
            json=call_payload,
            headers={"Authorization": "Bearer mock-token"},
        )
        assert resp.status_code == 200


def test_mcp_oauth_discovery_metadata_endpoints() -> None:
    """Verify RFC 9728 and RFC 8414 metadata discovery endpoints for Gemini & MCP clients."""
    client = TestClient(app)

    # 1. RFC 9728: /.well-known/oauth-protected-resource and subpath
    resp_prm = client.get("/.well-known/oauth-protected-resource")
    assert resp_prm.status_code == 200
    data_prm = resp_prm.json()
    assert "resource" in data_prm
    assert "http://testserver" in data_prm["authorization_servers"]
    assert "jira" in data_prm["scopes_supported"]
    assert "header" in data_prm["bearer_methods_supported"]

    resp_prm_sub = client.get("/.well-known/oauth-protected-resource/mcp")
    assert resp_prm_sub.status_code == 200
    assert resp_prm_sub.json()["resource"] == data_prm["resource"]

    # 2. RFC 8414: /.well-known/oauth-authorization-server
    resp_as = client.get("/.well-known/oauth-authorization-server")
    assert resp_as.status_code == 200
    data_as = resp_as.json()
    assert data_as["authorization_endpoint"] == "http://testserver/oauth/authorize"
    assert data_as["token_endpoint"] == "http://testserver/oauth/token"

    # 3. OpenID Connect fallback: /.well-known/openid-configuration
    resp_oidc = client.get("/.well-known/openid-configuration")
    assert resp_oidc.status_code == 200
    assert resp_oidc.json()["authorization_endpoint"] == "http://testserver/oauth/authorize"


def test_mcp_get_board_people_board_format_and_filters() -> None:
    """Verify jira_get_board matches People board grouping, filters, and fields."""
    from datetime import datetime, timedelta, timezone

    from jira_dashboard.presentation.main import storage

    client = TestClient(app)

    # Set up child account
    storage.set_account_type("Zoja", "child")

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    tomorrow = (datetime.now(timezone.utc) + timedelta(days=1)).strftime("%Y-%m-%d")

    # 1. Create a future task (should be hidden by default active_only=True)
    client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 10,
            "method": "tools/call",
            "params": {
                "name": "jira_create_issue",
                "arguments": {
                    "summary": "Future task",
                    "start_date": tomorrow,
                    "assignee": "Jacek",
                },
            },
        },
    )

    # 2. Create an Epic (should be hidden by default hide_epics=True)
    client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 11,
            "method": "tools/call",
            "params": {
                "name": "jira_create_issue",
                "arguments": {
                    "summary": "Big Epic Project",
                    "issue_type": "Epic",
                    "assignee": "Jacek",
                },
            },
        },
    )

    # 3. Create a Child task (should be hidden by default show_child_tasks=False)
    client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 12,
            "method": "tools/call",
            "params": {
                "name": "jira_create_issue",
                "arguments": {
                    "summary": "Do homework",
                    "assignee": "Zoja",
                    "start_date": today,
                    "due_date": today,
                    "recreate_after": "1d",
                },
            },
        },
    )

    # 4. Create an active parent task
    create_res = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 13,
            "method": "tools/call",
            "params": {
                "name": "jira_create_issue",
                "arguments": {
                    "summary": "Review system architecture",
                    "assignee": "Jacek",
                    "start_date": today,
                    "due_date": today,
                    "recreate_after": "1w",
                },
            },
        },
    )
    parent_key = json.loads(create_res.json()["result"]["content"][0]["text"])["key"]

    # Call jira_get_board with defaults (active_only=True, hide_epics=True, show_child_tasks=False)
    board_res = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 14,
            "method": "tools/call",
            "params": {"name": "jira_get_board", "arguments": {}},
        },
    )
    assert board_res.status_code == 200
    data = json.loads(board_res.json()["result"]["content"][0]["text"])

    assert "people" in data
    assert "tasks" in data
    task_keys = [t["key"] for t in data["tasks"]]
    assert parent_key in task_keys
    # Future task, Epic, and Child task should be hidden by default
    summaries = [t["summary"] for t in data["tasks"]]
    assert "Future task" not in summaries
    assert "Big Epic Project" not in summaries
    assert "Do homework" not in summaries

    # Verify task fields (start_date, due_date, end_date, recreate_after, dashboard url)
    parent_task = next(t for t in data["tasks"] if t["key"] == parent_key)
    assert parent_task["start_date"] == today
    assert parent_task["due_date"] == today
    assert parent_task["end_date"] == today
    assert parent_task["recreate_after"] == "1w"
    assert parent_task["url"] == f"http://testserver/task/{parent_key}"

    # Call with show_child_tasks=True -> child task should be visible
    board_child_res = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 15,
            "method": "tools/call",
            "params": {"name": "jira_get_board", "arguments": {"show_child_tasks": True}},
        },
    )
    data_child = json.loads(board_child_res.json()["result"]["content"][0]["text"])
    child_summaries = [t["summary"] for t in data_child["tasks"]]
    assert "Do homework" in child_summaries

    # Call with username filter "Zoja" -> returns Zoja's tasks
    board_user_res = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 16,
            "method": "tools/call",
            "params": {"name": "jira_get_board", "arguments": {"username": "Zoja"}},
        },
    )
    data_user = json.loads(board_user_res.json()["result"]["content"][0]["text"])
    user_summaries = [t["summary"] for t in data_user["tasks"]]
    assert "Do homework" in user_summaries
    assert "Review system architecture" not in user_summaries


def test_mcp_list_users() -> None:
    """Verify jira_list_users returns all board users with parent/child account types."""
    from jira_dashboard.presentation.main import storage

    storage.set_account_type("Zoja", "child")

    client = TestClient(app)
    resp = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 20,
            "method": "tools/call",
            "params": {"name": "jira_list_users", "arguments": {}},
        },
    )
    assert resp.status_code == 200
    res = json.loads(resp.json()["result"]["content"][0]["text"])
    assert "users" in res
    users = res["users"]
    user_names = [u["display_name"] for u in users]
    assert any("Jacek" in name for name in user_names)

    zoja = next((u for u in users if "Zoja" in u["display_name"]), None)
    if zoja:
        assert zoja["account_type"] == "child"


def test_mcp_create_and_assign_issue() -> None:
    """Verify jira_create_issue with all GUI fields and jira_assign_issue."""
    client = TestClient(app)

    # 1. Create with full GUI parameters
    create_payload = {
        "jsonrpc": "2.0",
        "id": 30,
        "method": "tools/call",
        "params": {
            "name": "jira_create_issue",
            "arguments": {
                "summary": "Water the plants",
                "description": "Balcony and living room",
                "issue_type": "Task",
                "priority": "High",
                "assignee": "Jacek",
                "start_date": "2026-10-25",
                "end_date": "2026-10-26",
                "recreate_after": "3d",
            },
        },
    }
    resp = client.post("/mcp", json=create_payload)
    assert resp.status_code == 200
    created = json.loads(resp.json()["result"]["content"][0]["text"])
    assert created["summary"] == "Water the plants"
    assert created["priority"].lower() == "high"
    assert created["start_date"] == "2026-10-25"
    assert created["end_date"] == "2026-10-26"
    assert created["recreate_after"] == "3d"
    assert created["url"] == f"http://testserver/task/{created['key']}"

    issue_key = created["key"]

    # 2. Reassign using jira_assign_issue
    assign_payload = {
        "jsonrpc": "2.0",
        "id": 31,
        "method": "tools/call",
        "params": {
            "name": "jira_assign_issue",
            "arguments": {
                "issue_key": issue_key,
                "assignee": "Ania",
            },
        },
    }
    resp_assign = client.post("/mcp", json=assign_payload)
    assert resp_assign.status_code == 200
    reassigned = json.loads(resp_assign.json()["result"]["content"][0]["text"])
    assert "Ania" in reassigned["assignee"]
    assert reassigned["url"] == f"http://testserver/task/{issue_key}"

    # 3. Unassign using jira_assign_issue
    unassign_payload = {
        "jsonrpc": "2.0",
        "id": 32,
        "method": "tools/call",
        "params": {
            "name": "jira_assign_issue",
            "arguments": {
                "issue_key": issue_key,
                "assignee": "unassigned",
            },
        },
    }
    resp_unassign = client.post("/mcp", json=unassign_payload)
    assert resp_unassign.status_code == 200
    unassigned = json.loads(resp_unassign.json()["result"]["content"][0]["text"])
    assert unassigned["assignee"] == "Unassigned"


def test_mcp_edit_task_comprehensive() -> None:
    """Verify home_tasks_edit_task allows editing all task fields, status, and assignees."""
    from jira_dashboard.presentation.main import storage

    client = TestClient(app)

    # 1. Create a baseline task
    create_payload = {
        "jsonrpc": "2.0",
        "id": 40,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_create_task",
            "arguments": {
                "summary": "Original Task Title",
                "description": "Original description",
                "priority": "Low",
                "task_type": "Task",
                "status": "To Do",
                "assignee": "Jacek",
            },
        },
    }
    resp_create = client.post("/mcp", json=create_payload)
    assert resp_create.status_code == 200
    created = json.loads(resp_create.json()["result"]["content"][0]["text"])
    task_key = created["key"]

    # 2. Edit fields: summary, description, priority, task_type, dates, recreate_after, story_points
    edit_payload = {
        "jsonrpc": "2.0",
        "id": 41,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_edit_task",
            "arguments": {
                "task_key": task_key,
                "summary": "Updated Task Title",
                "description": "Updated rich markdown description",
                "priority": "Highest",
                "task_type": "Story",
                "start_date": "2026-11-01",
                "due_date": "2026-11-05",
                "recreate_after": "2w",
                "story_points": 8.0,
            },
        },
    }
    resp_edit = client.post("/mcp", json=edit_payload)
    assert resp_edit.status_code == 200
    edited = json.loads(resp_edit.json()["result"]["content"][0]["text"])
    assert edited["key"] == task_key
    assert edited["summary"] == "Updated Task Title"
    assert edited["description"] == "Updated rich markdown description"
    assert edited["priority"].lower() == "highest"
    assert edited["issue_type"].lower() == "story"
    assert edited["start_date"] == "2026-11-01"
    assert edited["due_date"] == "2026-11-05"
    assert edited["end_date"] == "2026-11-05"
    assert edited["recreate_after"] == "2w"

    # Verify updated values persisted in SQLite storage
    stored = storage.get_issue(task_key)
    assert stored is not None
    assert stored.summary == "Updated Task Title"
    assert stored.description == "Updated rich markdown description"
    assert stored.priority.value.lower() == "highest"

    # 3. Reassign to another user (e.g. Alex) via home_tasks_edit_task
    reassign_payload = {
        "jsonrpc": "2.0",
        "id": 42,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_edit_task",
            "arguments": {
                "task_key": task_key,
                "assignee": "Alex",
            },
        },
    }
    resp_reassign = client.post("/mcp", json=reassign_payload)
    assert resp_reassign.status_code == 200
    reassigned = json.loads(resp_reassign.json()["result"]["content"][0]["text"])
    assert "Alex" in reassigned["assignee"]

    # 4. Unassign via home_tasks_edit_task
    unassign_payload = {
        "jsonrpc": "2.0",
        "id": 43,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_edit_task",
            "arguments": {
                "task_key": task_key,
                "assignee": "unassigned",
            },
        },
    }
    resp_unassign = client.post("/mcp", json=unassign_payload)
    assert resp_unassign.status_code == 200
    unassigned = json.loads(resp_unassign.json()["result"]["content"][0]["text"])
    assert unassigned["assignee"] == "Unassigned"

    # 5. Transition status via home_tasks_edit_task
    transition_payload = {
        "jsonrpc": "2.0",
        "id": 44,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_edit_task",
            "arguments": {
                "task_key": task_key,
                "status": "In Progress",
            },
        },
    }
    resp_trans = client.post("/mcp", json=transition_payload)
    assert resp_trans.status_code == 200
    transitioned = json.loads(resp_trans.json()["result"]["content"][0]["text"])
    assert (
        transitioned["status_name"] == "In Progress"
        or transitioned["status"]["category"] == "in_progress"
    )

    # 6. Verify compatibility alias: issue_key instead of task_key
    alias_payload = {
        "jsonrpc": "2.0",
        "id": 45,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_edit_task",
            "arguments": {
                "issue_key": task_key,
                "summary": "Aliased Parameter Update",
            },
        },
    }
    resp_alias = client.post("/mcp", json=alias_payload)
    assert resp_alias.status_code == 200
    aliased = json.loads(resp_alias.json()["result"]["content"][0]["text"])
    assert aliased["summary"] == "Aliased Parameter Update"

    # 7. Non-existent task error handling
    invalid_payload = {
        "jsonrpc": "2.0",
        "id": 46,
        "method": "tools/call",
        "params": {
            "name": "home_tasks_edit_task",
            "arguments": {
                "task_key": "NONEXISTENT-99999",
                "summary": "Should Fail",
            },
        },
    }
    resp_invalid = client.post("/mcp", json=invalid_payload)
    assert resp_invalid.status_code == 200
    invalid_res = resp_invalid.json()["result"]
    assert invalid_res["isError"] is True
    assert "not found" in invalid_res["content"][0]["text"].lower()


def test_mcp_create_task_broadcasts_websocket_and_returns_dashboard_url() -> None:
    """Verify that creating a task via MCP broadcasts over WebSocket and returns dashboard URL."""
    from fastapi.testclient import TestClient

    from jira_dashboard.presentation.main import app, settings, storage

    client = TestClient(app)
    board_id = settings.jira_board_id
    latest_seq = storage.get_latest_board_seq(board_id)

    # 1. Establish WebSocket connection as an active dashboard client
    with client.websocket_connect(f"/ws?last_seq={latest_seq}") as ws:
        # Initial connect message
        init_msg = ws.receive_json()
        assert init_msg.get("event") == "connected"
        catchup_msg = ws.receive_json()
        assert catchup_msg.get("event") == "catchup_complete"

        # 2. Invoke MCP home_tasks_create_task
        create_payload = {
            "jsonrpc": "2.0",
            "id": 100,
            "method": "tools/call",
            "params": {
                "name": "home_tasks_create_task",
                "arguments": {
                    "summary": "Live WebSocket Update Task",
                    "description": "Created via MCP with live broadcast",
                    "priority": "High",
                },
            },
        }
        resp = client.post("/mcp", json=create_payload)
        assert resp.status_code == 200
        result_content = resp.json()["result"]["content"][0]["text"]
        create_res = json.loads(result_content)

        # 3. Verify returned data contains the dashboard task URL
        assert "key" in create_res
        created_key = create_res["key"]
        expected_url = f"http://testserver/task/{created_key}"
        assert create_res.get("url") == expected_url
        assert create_res.get("task_url") == expected_url
        assert create_res.get("dashboard_url") == expected_url

        # 4. Verify connected WebSocket client receives outbox_delta for issue_created
        ws_msg = ws.receive_json()
        assert ws_msg.get("event") == "outbox_delta"
        assert ws_msg.get("type") == "issue_created"
        assert ws_msg.get("seq") is not None
        payload = ws_msg.get("payload", {})
        assert payload.get("issue_key") == created_key
        assert payload.get("status_name") == "Ready"
        assert payload.get("status_category") == "todo"
        assert payload.get("dashboard_url") == expected_url
        assert "issue" in payload
        assert payload["issue"]["key"] == created_key
        assert payload["issue"]["summary"] == "Live WebSocket Update Task"


def test_mcp_create_task_respects_configured_dashboard_url() -> None:
    """Verify that MCPServerHandler respects DASHBOARD_URL when generating return URLs."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    from jira_dashboard.domain import IssueType, JiraIssue, JiraStatus, Priority, StatusCategory
    from jira_dashboard.presentation.mcp import MCPServerHandler

    async def _test() -> None:
        mock_client = AsyncMock()
        created_issue = JiraIssue(
            id="888",
            key="HOME-888",
            summary="Custom Base URL Task",
            priority=Priority.MEDIUM,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="ready", name="Ready", category=StatusCategory.TODO),
            updated_at="2026-10-25T00:00:00Z",
        )
        mock_client.create_issue = AsyncMock(return_value=created_issue)
        mock_storage = MagicMock()
        mock_storage.get_issues = MagicMock(return_value=[])

        handler = MCPServerHandler(
            jira_client=mock_client,
            storage=mock_storage,
            base_url="https://dashboard.home.local",
        )

        res = await handler.execute_tool(
            "home_tasks_create_task",
            {"summary": "Custom Base URL Task"},
        )
        assert res["url"] == "https://dashboard.home.local/task/HOME-888"
        assert res["task_url"] == "https://dashboard.home.local/task/HOME-888"
        assert res["dashboard_url"] == "https://dashboard.home.local/task/HOME-888"

    asyncio.run(_test())


def test_mcp_create_task_transitions_to_ready_when_jira_defaults_to_todo() -> None:
    """Verify that when Jira creates a task in 'To Do',
    MCP handler automatically transitions it to 'Ready'.
    """
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    from jira_dashboard.domain import IssueType, JiraIssue, JiraStatus, Priority, StatusCategory
    from jira_dashboard.presentation.mcp import MCPServerHandler

    async def _test() -> None:
        mock_client = AsyncMock()
        # Simulate Jira initial issue creation in default 'To Do'
        initial_issue = JiraIssue(
            id="501",
            key="HOME-501",
            summary="Default Status Transition Task",
            priority=Priority.MEDIUM,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
            updated_at="2026-11-01T00:00:00Z",
        )
        ready_issue = initial_issue.model_copy(
            update={"status": JiraStatus(id="10003", name="Ready", category=StatusCategory.TODO)}
        )
        mock_client.create_issue = AsyncMock(return_value=initial_issue)
        mock_client.transition_issue = AsyncMock(return_value=ready_issue)
        mock_storage = MagicMock()
        mock_storage.get_issues = MagicMock(return_value=[])

        handler = MCPServerHandler(jira_client=mock_client, storage=mock_storage)

        result = await handler.execute_tool(
            "home_tasks_create_task",
            {"summary": "Default Status Transition Task"},
        )

        # 1. create_issue must be called with status_name="Ready"
        mock_client.create_issue.assert_awaited_once()
        _, create_kwargs = mock_client.create_issue.call_args
        assert create_kwargs.get("status_name") == "Ready"

        # 2. Since initial status was "To Do", transition_issue must be awaited to move to "Ready"
        mock_client.transition_issue.assert_awaited_once_with(
            "HOME-501",
            target_category=None,
            target_status="Ready",
        )

        # 3. Storage should persist the transitioned "Ready" issue
        mock_storage.upsert_issue.assert_called_with(ready_issue)

        # 4. Result must return "Ready"
        assert result["status_name"] == "Ready"
        assert result["status"]["name"] == "Ready"

    asyncio.run(_test())


def test_mcp_create_task_transitions_to_explicit_status_when_jira_defaults_to_todo() -> None:
    """Verify that specifying an explicit status (e.g. In Progress) transitions the task."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    from jira_dashboard.domain import IssueType, JiraIssue, JiraStatus, Priority, StatusCategory
    from jira_dashboard.presentation.mcp import MCPServerHandler

    async def _test() -> None:
        mock_client = AsyncMock()
        initial_issue = JiraIssue(
            id="502",
            key="HOME-502",
            summary="Explicit Status Task",
            priority=Priority.HIGH,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
            updated_at="2026-11-01T00:00:00Z",
        )
        in_progress_issue = initial_issue.model_copy(
            update={
                "status": JiraStatus(
                    id="2", name="In Progress", category=StatusCategory.IN_PROGRESS
                )
            }
        )
        mock_client.create_issue = AsyncMock(return_value=initial_issue)
        mock_client.transition_issue = AsyncMock(return_value=in_progress_issue)
        mock_storage = MagicMock()
        mock_storage.get_issues = MagicMock(return_value=[])

        handler = MCPServerHandler(jira_client=mock_client, storage=mock_storage)

        result = await handler.execute_tool(
            "home_tasks_create_task",
            {"summary": "Explicit Status Task", "status": "In Progress"},
        )

        mock_client.create_issue.assert_awaited_once()
        _, create_kwargs = mock_client.create_issue.call_args
        assert create_kwargs.get("status_name") == "In Progress"

        mock_client.transition_issue.assert_awaited_once_with(
            "HOME-502",
            target_category=StatusCategory.IN_PROGRESS,
            target_status="In Progress",
        )
        assert result["status_name"] == "In Progress"
        assert result["status_category"] == StatusCategory.IN_PROGRESS.value

    asyncio.run(_test())


def test_mcp_create_task_no_transition_needed_if_already_in_requested_status() -> None:
    """Verify transition_issue is skipped if create_issue returns requested status."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    from jira_dashboard.domain import IssueType, JiraIssue, JiraStatus, Priority, StatusCategory
    from jira_dashboard.presentation.mcp import MCPServerHandler

    async def _test() -> None:
        mock_client = AsyncMock()
        ready_issue = JiraIssue(
            id="503",
            key="HOME-503",
            summary="Already Ready Task",
            priority=Priority.LOW,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="10003", name="Ready", category=StatusCategory.TODO),
            updated_at="2026-11-01T00:00:00Z",
        )
        mock_client.create_issue = AsyncMock(return_value=ready_issue)
        mock_client.transition_issue = AsyncMock()
        mock_storage = MagicMock()
        mock_storage.get_issues = MagicMock(return_value=[])

        handler = MCPServerHandler(jira_client=mock_client, storage=mock_storage)

        result = await handler.execute_tool(
            "home_tasks_create_task",
            {"summary": "Already Ready Task"},
        )

        mock_client.create_issue.assert_awaited_once()
        mock_client.transition_issue.assert_not_called()
        assert result["status_name"] == "Ready"

    asyncio.run(_test())


def test_mcp_create_task_gracefully_handles_transition_failure() -> None:
    """Verify that if Jira transition fails, the created task is still returned without raising."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    from jira_dashboard.domain import IssueType, JiraIssue, JiraStatus, Priority, StatusCategory
    from jira_dashboard.presentation.mcp import MCPServerHandler

    async def _test() -> None:
        mock_client = AsyncMock()
        initial_issue = JiraIssue(
            id="504",
            key="HOME-504",
            summary="Transition Failure Task",
            priority=Priority.MEDIUM,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
            updated_at="2026-11-01T00:00:00Z",
        )
        mock_client.create_issue = AsyncMock(return_value=initial_issue)
        mock_client.transition_issue = AsyncMock(side_effect=RuntimeError("Transition unavailable"))
        mock_storage = MagicMock()
        mock_storage.get_issues = MagicMock(return_value=[])

        handler = MCPServerHandler(jira_client=mock_client, storage=mock_storage)

        result = await handler.execute_tool(
            "home_tasks_create_task",
            {"summary": "Transition Failure Task"},
        )

        mock_client.transition_issue.assert_awaited_once()
        mock_storage.upsert_issue.assert_called_with(initial_issue)
        assert result["key"] == "HOME-504"
        assert result["status_name"] == "To Do"

    asyncio.run(_test())


def test_mcp_get_known_users_excludes_removed_user_with_only_done_tasks() -> None:
    """Verify MCP get_known_users excludes removed users who only appear on Done issues."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    from jira_dashboard.domain import (
        IssueType,
        JiraIssue,
        JiraStatus,
        JiraUser,
        Priority,
        StatusCategory,
    )
    from jira_dashboard.presentation.mcp import MCPServerHandler

    async def _test() -> None:
        done_removed = JiraIssue(
            id="601",
            key="HOME-601",
            summary="Old finished chore",
            priority=Priority.MEDIUM,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="30", name="Done", category=StatusCategory.DONE),
            assignee=JiraUser(account_id="acc-removed", display_name="Removed User"),
            updated_at="2026-10-01T00:00:00Z",
        )
        mock_client = AsyncMock()
        mock_client.get_assignable_users = AsyncMock(
            return_value=[JiraUser(account_id="acc-new", display_name="New User")]
        )
        mock_storage = MagicMock()
        mock_storage.get_issues = MagicMock(return_value=[done_removed])
        mock_storage.get_account_types = MagicMock(return_value={})

        handler = MCPServerHandler(jira_client=mock_client, storage=mock_storage)
        users = await handler.get_known_users()

        assert [u["account_id"] for u in users] == ["acc-new"]
        # Verify project_key was derived from stored issue keys when calling get_assignable_users
        mock_client.get_assignable_users.assert_awaited_once_with(project_key="HOME")

    asyncio.run(_test())


def test_mcp_create_task_calls_storage_get_issues_at_most_once_with_assignee() -> None:
    """home_tasks_create_task with assignee must fetch storage.get_issues() at most once."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    from jira_dashboard.domain import (
        IssueType,
        JiraIssue,
        JiraStatus,
        JiraUser,
        Priority,
        StatusCategory,
    )
    from jira_dashboard.presentation.mcp import MCPServerHandler

    async def _test() -> None:
        existing_issue = JiraIssue(
            id="701",
            key="HOME-701",
            summary="Existing top task",
            priority=Priority.MEDIUM,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="10", name="Ready", category=StatusCategory.TODO),
            assignee=JiraUser(account_id="acc-alice", display_name="Alice"),
            rank="0|i00010:",
            updated_at="2026-11-01T00:00:00Z",
        )
        created_issue = JiraIssue(
            id="702",
            key="HOME-702",
            summary="Fast Created Task",
            priority=Priority.MEDIUM,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="10", name="Ready", category=StatusCategory.TODO),
            assignee=JiraUser(account_id="acc-alice", display_name="Alice"),
            rank="0|i00005:",
            updated_at="2026-11-02T00:00:00Z",
        )

        mock_client = AsyncMock()
        mock_client.get_assignable_users = AsyncMock(
            return_value=[JiraUser(account_id="acc-alice", display_name="Alice")]
        )
        mock_client.create_issue = AsyncMock(return_value=created_issue)

        mock_storage = MagicMock()
        mock_storage.get_issues = MagicMock(return_value=[existing_issue])
        mock_storage.get_account_types = MagicMock(return_value={})

        handler = MCPServerHandler(jira_client=mock_client, storage=mock_storage)
        result = await handler.execute_tool(
            "home_tasks_create_task",
            {"summary": "Fast Created Task", "assignee": "Alice"},
        )

        assert mock_storage.get_issues.call_count == 1
        assert result["key"] == "HOME-702"
        assert result["assignee"] == "Alice"
        assert result["assignee_account_id"] == "acc-alice"
        create_kwargs = mock_client.create_issue.await_args.kwargs
        assert create_kwargs["assignee_account_id"] == "acc-alice"
        assert create_kwargs["rank_before_key"] == "HOME-701"
        assert create_kwargs["rank"] < existing_issue.rank

    asyncio.run(_test())


def test_mcp_create_task_uses_warm_cached_issues_without_calling_storage_get_issues() -> None:
    """When get_cached_issues is warm, home_tasks_create_task calls storage.get_issues() 0 times."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    from jira_dashboard.domain import (
        IssueType,
        JiraIssue,
        JiraStatus,
        JiraUser,
        Priority,
        StatusCategory,
    )
    from jira_dashboard.presentation.mcp import MCPServerHandler

    async def _test() -> None:
        cached_issue = JiraIssue(
            id="801",
            key="HOME-801",
            summary="Cached top task",
            priority=Priority.MEDIUM,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="10", name="Ready", category=StatusCategory.TODO),
            assignee=JiraUser(account_id="acc-bob", display_name="Bob"),
            rank="0|i00020:",
            updated_at="2026-11-01T00:00:00Z",
        )
        created_issue = JiraIssue(
            id="802",
            key="HOME-802",
            summary="Zero Firestore Stream Task",
            priority=Priority.HIGH,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="10", name="Ready", category=StatusCategory.TODO),
            assignee=JiraUser(account_id="acc-bob", display_name="Bob"),
            rank="0|i00010:",
            updated_at="2026-11-02T00:00:00Z",
        )

        mock_client = AsyncMock()
        mock_client.get_assignable_users = AsyncMock(
            return_value=[JiraUser(account_id="acc-bob", display_name="Bob")]
        )
        mock_client.create_issue = AsyncMock(return_value=created_issue)

        mock_storage = MagicMock()
        mock_storage.get_issues = MagicMock(return_value=[cached_issue])
        mock_storage.get_account_types = MagicMock(return_value={})

        cache_state: dict[str, list[JiraIssue] | None] = {"issues": [cached_issue]}
        handler = MCPServerHandler(
            jira_client=mock_client,
            storage=mock_storage,
            get_cached_issues=lambda: cache_state["issues"],
        )

        # Warm cache -> 0 storage.get_issues() calls
        res_warm = await handler.execute_tool(
            "home_tasks_create_task",
            {"summary": "Zero Firestore Stream Task", "assignee": "Bob", "priority": "High"},
        )
        assert mock_storage.get_issues.call_count == 0
        assert res_warm["key"] == "HOME-802"
        assert mock_client.create_issue.await_args.kwargs["rank_before_key"] == "HOME-801"
        assert mock_client.create_issue.await_args.kwargs["assignee_account_id"] == "acc-bob"

        # Cold cache (None) -> falls back to storage.get_issues() once
        cache_state["issues"] = None
        res_cold = await handler.execute_tool(
            "home_tasks_create_task",
            {"summary": "Cold Cache Task", "assignee": "Bob"},
        )
        assert mock_storage.get_issues.call_count == 1
        assert res_cold["key"] == "HOME-802"

    asyncio.run(_test())


def test_mcp_get_task_resolves_temp_key_alias() -> None:
    """home_tasks_get_task('TMP-...') resolves via issue_aliases and returns canonical key."""
    import asyncio

    from jira_dashboard.adapters.jira_client import FakeJiraClient
    from jira_dashboard.adapters.storage import SQLiteStorage
    from jira_dashboard.domain.models import (
        IssueType,
        JiraIssue,
        JiraStatus,
        Priority,
        StatusCategory,
    )
    from jira_dashboard.presentation.mcp import MCPServerHandler

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        canonical = JiraIssue(
            id="123",
            key="HOME-123",
            summary="Canonical Aliased Task",
            description="Resolved from TMP alias",
            priority=Priority.HIGH,
            issue_type=IssueType.TASK,
            status=JiraStatus(id="10", name="Ready", category=StatusCategory.TODO),
            updated_at="2026-11-01T00:00:00Z",
        )
        storage.upsert_issue(canonical)
        storage.save_issue_alias("TMP-abc123456789", "HOME-123")

        fake_jira = FakeJiraClient(initial_issues=[canonical])
        handler = MCPServerHandler(
            jira_client=fake_jira,
            storage=storage,
            base_url="https://tasks.example.com",
        )

        result = await handler.execute_tool(
            "home_tasks_get_task",
            {"task_key": "TMP-abc123456789"},
        )
        assert result["key"] == "HOME-123"
        assert result["summary"] == "Canonical Aliased Task"
        assert result["dashboard_url"] == "https://tasks.example.com/task/HOME-123"

    asyncio.run(_test())


def test_mcp_initialize_includes_server_icons_for_https_and_local_urls() -> None:
    """MCP initialize response exposes Home Tasks Manager title, metadata, and icons."""
    import asyncio
    import base64
    from pathlib import Path
    from unittest.mock import MagicMock

    from jira_dashboard.presentation.mcp import MCPServerHandler

    repo_root = Path(__file__).resolve().parents[2]
    expected_png = (repo_root / "frontend" / "public" / "pwa-192x192.png").read_bytes()
    expected_svg = (repo_root / "frontend" / "public" / "favicon.svg").read_bytes()
    expected_png_uri = f"data:image/png;base64,{base64.b64encode(expected_png).decode('ascii')}"
    expected_svg_uri = f"data:image/svg+xml;base64,{base64.b64encode(expected_svg).decode('ascii')}"

    async def _test() -> None:
        handler = MCPServerHandler(jira_client=MagicMock(), storage=MagicMock())

        # 1. HTTPS deployment includes HTTPS icon URLs + inline data URI fallbacks
        https_res = await handler.handle_jsonrpc(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {"protocolVersion": "2025-11-25"},
            },
            base_url="https://tasks.example.com/",
        )
        assert https_res is not None
        server_info = https_res["result"]["serverInfo"]
        assert server_info["name"] == "home-tasks-manager"
        assert server_info["title"] == "Home Tasks Manager"
        assert server_info["description"]
        assert server_info["websiteUrl"] == "https://tasks.example.com"

        icons = server_info["icons"]
        icon_srcs = [icon["src"] for icon in icons]
        assert "https://tasks.example.com/pwa-192x192.png" in icon_srcs
        assert "https://tasks.example.com/favicon.svg" in icon_srcs
        assert expected_png_uri in icon_srcs
        assert expected_svg_uri in icon_srcs

        png_url_icon = next(
            i for i in icons if i["src"] == "https://tasks.example.com/pwa-192x192.png"
        )
        assert png_url_icon["mimeType"] == "image/png"
        assert png_url_icon["sizes"] == ["192x192"]

        svg_url_icon = next(i for i in icons if i["src"] == "https://tasks.example.com/favicon.svg")
        assert svg_url_icon["mimeType"] == "image/svg+xml"
        assert svg_url_icon["sizes"] == ["any"]

        # 2. Local HTTP or empty base_url must not emit insecure http:// icon URLs
        for local_base in ("http://localhost:8000", ""):
            local_res = await handler.handle_jsonrpc(
                {
                    "jsonrpc": "2.0",
                    "id": 2,
                    "method": "initialize",
                    "params": {"protocolVersion": "2025-11-25"},
                },
                base_url=local_base,
            )
            assert local_res is not None
            local_icons = local_res["result"]["serverInfo"]["icons"]
            local_srcs = [icon["src"] for icon in local_icons]
            assert all(src.startswith("data:") for src in local_srcs)
            assert expected_png_uri in local_srcs
            assert expected_svg_uri in local_srcs

    asyncio.run(_test())


def test_mcp_http_endpoints_serve_icons_and_metadata(monkeypatch: pytest.MonkeyPatch) -> None:
    """GET /mcp, POST /mcp initialize, and icon routes expose Home Tasks Manager icons."""
    from pathlib import Path

    monkeypatch.setenv("AUTH_MODE", "gcp_oauth")
    monkeypatch.setenv("ALLOWED_EMAILS", "authorized@example.com")
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "mock-client-id")

    repo_root = Path(__file__).resolve().parents[2]
    expected_png = (repo_root / "frontend" / "public" / "pwa-192x192.png").read_bytes()
    expected_svg = (repo_root / "frontend" / "public" / "favicon.svg").read_bytes()

    client = TestClient(app)

    # 1. GET /mcp discovery includes title and icons
    resp_get = client.get("/mcp")
    assert resp_get.status_code == 200
    body = resp_get.json()
    assert body["name"] == "home-tasks-manager"
    assert body["title"] == "Home Tasks Manager"
    assert isinstance(body["icons"], list) and len(body["icons"]) >= 2

    # 2. POST /mcp behind HTTPS proxy exposes HTTPS icon URLs in serverInfo
    resp_init = client.post(
        "/mcp",
        headers={
            "X-Forwarded-Proto": "https",
            "X-Forwarded-Host": "home-tasks.run.app",
        },
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {"protocolVersion": "2025-11-25"},
        },
    )
    assert resp_init.status_code == 200
    server_info = resp_init.json()["result"]["serverInfo"]
    assert server_info["title"] == "Home Tasks Manager"
    srcs = [icon["src"] for icon in server_info["icons"]]
    assert "https://home-tasks.run.app/pwa-192x192.png" in srcs
    assert "https://home-tasks.run.app/favicon.svg" in srcs

    # 3. Public unauthenticated icon endpoints return the exact Home Tasks Manager assets
    for path, expected_mime, expected_bytes in (
        ("/pwa-192x192.png", "image/png", expected_png),
        ("/favicon.svg", "image/svg+xml", expected_svg),
    ):
        resp_icon = client.get(path)
        assert resp_icon.status_code == 200
        assert resp_icon.headers["content-type"].startswith(expected_mime)
        assert resp_icon.content == expected_bytes
        assert "max-age=" in resp_icon.headers.get("cache-control", "")

        resp_head = client.head(path)
        assert resp_head.status_code == 200

    # 4. /favicon.ico returns a valid ICO wrapping the Home Tasks Manager icon
    resp_ico = client.get("/favicon.ico")
    assert resp_ico.status_code == 200
    assert resp_ico.headers["content-type"].startswith("image/x-icon")
    assert resp_ico.content[:4] == b"\x00\x00\x01\x00"
    assert expected_png in resp_ico.content
    assert client.head("/favicon.ico").status_code == 200
