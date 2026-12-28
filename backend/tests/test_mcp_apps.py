"""Tests for MCP Apps (io.modelcontextprotocol/ui) support in MCPServerHandler and endpoints."""

from __future__ import annotations

import json
import os
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from jira_dashboard.presentation.main import app


def test_mcp_initialize_negotiates_ui_extension_and_resources_capability() -> None:
    """Verify initialize advertises resources and negotiates io.modelcontextprotocol/ui."""
    client = TestClient(app)

    # 1. Standard client without extensions capability
    resp_plain = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {"protocolVersion": "2024-11-05"},
        },
    )
    assert resp_plain.status_code == 200
    caps_plain = resp_plain.json()["result"]["capabilities"]
    assert "resources" in caps_plain
    assert caps_plain["resources"]["listChanged"] is False
    assert "extensions" not in caps_plain

    # 2. MCP Apps-capable host advertising io.modelcontextprotocol/ui
    resp_ui = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 2,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-11-25",
                "capabilities": {
                    "extensions": {
                        "io.modelcontextprotocol/ui": {"mimeTypes": ["text/html;profile=mcp-app"]}
                    }
                },
            },
        },
    )
    assert resp_ui.status_code == 200
    caps_ui = resp_ui.json()["result"]["capabilities"]
    assert caps_ui["resources"]["listChanged"] is False
    assert caps_ui["extensions"]["io.modelcontextprotocol/ui"]["mimeTypes"] == [
        "text/html;profile=mcp-app"
    ]


def test_mcp_tools_list_binds_task_card_ui_metadata() -> None:
    """Verify task tools expose _meta.ui.resourceUri pointing to ui://home-tasks/task-card."""
    client = TestClient(app)

    resp = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
    )
    assert resp.status_code == 200
    tools = {tool["name"]: tool for tool in resp.json()["result"]["tools"]}
    assert len(tools) == 9

    expected_ui_tools = {
        "home_tasks_create_task",
        "home_tasks_edit_task",
        "home_tasks_assign_task",
        "home_tasks_transition_task",
        "home_tasks_add_comment",
        "home_tasks_get_task",
    }
    for name in expected_ui_tools:
        meta = tools[name].get("_meta") or {}
        assert meta.get("ui", {}).get("resourceUri") == "ui://home-tasks/task-card"


def test_mcp_resources_list_and_read_task_card_ui() -> None:
    """Verify resources/list and resources/read serve the ui://home-tasks/task-card MCP App."""
    client = TestClient(app)

    list_resp = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "resources/list", "params": {}},
    )
    assert list_resp.status_code == 200
    resources = list_resp.json()["result"]["resources"]
    card_resource = next((r for r in resources if r["uri"] == "ui://home-tasks/task-card"), None)
    assert card_resource is not None
    assert card_resource["mimeType"] == "text/html;profile=mcp-app"
    assert card_resource["_meta"]["ui"]["csp"] == {
        "connectDomains": [],
        "resourceDomains": [],
    }

    read_resp = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 2,
            "method": "resources/read",
            "params": {"uri": "ui://home-tasks/task-card"},
        },
    )
    assert read_resp.status_code == 200

    templates_resp = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 3, "method": "resources/templates/list", "params": {}},
    )
    assert templates_resp.status_code == 200
    assert templates_resp.json()["result"] == {"resourceTemplates": []}
    contents = read_resp.json()["result"]["contents"]
    assert len(contents) == 1
    item = contents[0]
    assert item["uri"] == "ui://home-tasks/task-card"
    assert item["mimeType"] == "text/html;profile=mcp-app"
    assert "<html" in item["text"].lower()
    assert item["_meta"]["ui"]["csp"] == {
        "connectDomains": [],
        "resourceDomains": [],
    }


def test_mcp_resources_read_unknown_uri_returns_error() -> None:
    """Verify resources/read rejects unknown resource URIs cleanly."""
    client = TestClient(app)
    resp = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "resources/read",
            "params": {"uri": "ui://home-tasks/does-not-exist"},
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert "error" in body
    assert body["error"]["code"] in (-32002, -32602)


def test_mcp_resources_read_serves_built_singlefile_bundle_when_present(tmp_path: Path) -> None:
    """Verify resources/read reads the compiled single-file bundle from dist when available."""
    from jira_dashboard.presentation import mcp as mcp_module

    fake_bundle = tmp_path / "task-card.html"
    fake_bundle.write_text("<!doctype html><html><body>TEST_BUNDLE</body></html>", encoding="utf-8")

    with patch.object(mcp_module, "CANDIDATE_MCP_TASK_CARD_PATHS", [fake_bundle]):
        mcp_module.get_task_card_html.cache_clear()
        try:
            client = TestClient(app)
            resp = client.post(
                "/mcp",
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "resources/read",
                    "params": {"uri": "ui://home-tasks/task-card"},
                },
            )
            assert resp.status_code == 200
            html = resp.json()["result"]["contents"][0]["text"]
            assert "TEST_BUNDLE" in html
        finally:
            mcp_module.get_task_card_html.cache_clear()


def test_mcp_task_tools_return_structured_content_with_ui_context() -> None:
    """Verify create/edit/assign/transition/get/comment return structuredContent for the UI."""
    client = TestClient(app)

    # 1. Create task
    create_resp = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {
                "name": "home_tasks_create_task",
                "arguments": {
                    "summary": "Clean the garage",
                    "priority": "High",
                    "recreate_after": "1w",
                },
            },
        },
    )
    assert create_resp.status_code == 200
    create_result = create_resp.json()["result"]
    assert create_result["isError"] is False
    # Existing JSON text content remains intact
    text_payload = json.loads(create_result["content"][0]["text"])
    assert text_payload["summary"] == "Clean the garage"
    # structuredContent provides rich UI payload + dropdown context
    structured = create_result["structuredContent"]
    assert structured["key"] == text_payload["key"]
    assert structured["summary"] == "Clean the garage"
    assert structured["recreate_after"] == "1w"
    assert isinstance(structured["available_users"], list)
    assert len(structured["available_statuses"]) >= 3

    task_key = structured["key"]

    # 2. Edit task
    edit_resp = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {
                "name": "home_tasks_edit_task",
                "arguments": {
                    "task_key": task_key,
                    "summary": "Clean the garage and sweep",
                    "priority": "Medium",
                },
            },
        },
    )
    assert edit_resp.status_code == 200
    edit_structured = edit_resp.json()["result"]["structuredContent"]
    assert edit_structured["summary"] == "Clean the garage and sweep"
    assert edit_structured["priority"] == "medium"

    # 3. Add comment
    comment_resp = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "home_tasks_add_comment",
                "arguments": {
                    "task_key": task_key,
                    "body": "Broom is in the shed",
                },
            },
        },
    )
    assert comment_resp.status_code == 200
    comment_structured = comment_resp.json()["result"]["structuredContent"]
    assert comment_structured["key"] == task_key
    assert any(c["body"] == "Broom is in the shed" for c in comment_structured["comments"])

    # 4. Get task includes comments & dropdown context
    get_resp = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {
                "name": "home_tasks_get_task",
                "arguments": {"task_key": task_key},
            },
        },
    )
    assert get_resp.status_code == 200
    get_structured = get_resp.json()["result"]["structuredContent"]
    assert get_structured["key"] == task_key
    assert any(c["body"] == "Broom is in the shed" for c in get_structured["comments"])


def test_mcp_oauth_allows_static_ui_resources_and_protects_non_ui_resources() -> None:
    """Verify static ui:// resources work pre-auth while non-ui:// URIs require auth."""
    with patch.dict(
        os.environ,
        {
            "AUTH_MODE": "gcp_oauth",
            "ALLOWED_EMAILS": "user@example.com",
            "GOOGLE_CLIENT_ID": "test-client-id",
        },
    ):
        client = TestClient(app)

        # resources/list and resources/templates/list allowed without token
        list_resp = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 1, "method": "resources/list", "params": {}},
        )
        assert list_resp.status_code == 200

        templates_resp = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 10, "method": "resources/templates/list", "params": {}},
        )
        assert templates_resp.status_code == 200
        assert templates_resp.json()["result"] == {"resourceTemplates": []}

        # resources/read for static ui://home-tasks/task-card allowed without token
        ui_resp = client.post(
            "/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 2,
                "method": "resources/read",
                "params": {"uri": "ui://home-tasks/task-card"},
            },
        )
        assert ui_resp.status_code == 200
        assert ui_resp.json()["result"]["contents"][0]["mimeType"] == "text/html;profile=mcp-app"

        # resources/read for non-ui:// URI requires Bearer auth
        private_resp = client.post(
            "/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 3,
                "method": "resources/read",
                "params": {"uri": "task://HOME-101"},
            },
        )
        assert private_resp.status_code == 401
        assert "WWW-Authenticate" in private_resp.headers

        # tools/call still requires Bearer auth
        tool_resp = client.post(
            "/mcp",
            json={
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {"name": "home_tasks_get_task", "arguments": {"task_key": "HOME-101"}},
            },
        )
        assert tool_resp.status_code == 401
