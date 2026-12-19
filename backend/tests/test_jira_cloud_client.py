"""Unit tests for JiraCloudClient adapter using HTTPX MockTransport."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import httpx
import pytest

from jira_dashboard.adapters.jira_client import JiraAPIError
from jira_dashboard.adapters.jira_cloud_client import (
    JiraCloudClient,
    map_category_key,
    map_issue_type,
)
from jira_dashboard.config import JiraDashboardSettings
from jira_dashboard.domain import IssueType, Priority, StatusCategory


def create_mock_client(handler) -> JiraCloudClient:
    """Helper to instantiate JiraCloudClient with a mock HTTPX transport."""
    settings = JiraDashboardSettings(
        jira_url="https://test-jira.atlassian.net",
        jira_email="dev@example.com",
        jira_api_token="test-token",
    )
    transport = httpx.MockTransport(handler)
    mock_http = httpx.AsyncClient(
        transport=transport,
        base_url="https://test-jira.atlassian.net",
    )
    return JiraCloudClient(settings, http_client=mock_http)


def test_get_board_issues_success() -> None:
    """Verify get_board_issues parses Jira JSON issues correctly."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            assert "/rest/agile/1.0/board/board-123/issue" in str(request.url)
            return httpx.Response(
                200,
                json={
                    "issues": [
                        {
                            "id": "1001",
                            "key": "DEV-1001",
                            "fields": {
                                "summary": "Fix dynamic ingress proxying",
                                "issuetype": {"name": "Bug"},
                                "priority": {"name": "High"},
                                "status": {
                                    "id": "3",
                                    "name": "In Progress",
                                    "statusCategory": {
                                        "id": 2,
                                        "key": "indeterminate",
                                        "name": "In Progress",
                                    },
                                },
                                "assignee": {
                                    "accountId": "acc-1",
                                    "displayName": "Jacek M",
                                    "avatarUrls": {"48x48": "https://avatar.url/48"},
                                },
                                "customfield_10016": 5.0,
                                "duedate": "2026-10-15",
                                "customfield_10015": "2026-10-10",
                                "updated": "2026-10-05T01:00:00Z",
                            },
                        }
                    ]
                },
            )

        client = create_mock_client(handler)
        issues = await client.get_board_issues("board-123")
        assert len(issues) == 1
        issue = issues[0]
        assert issue.key == "DEV-1001"
        assert issue.summary == "Fix dynamic ingress proxying"
        assert issue.priority == Priority.HIGH
        assert issue.status.category == StatusCategory.IN_PROGRESS
        assert issue.assignee is not None
        assert issue.assignee.display_name == "Jacek M"
        assert issue.story_points == 5.0
        assert issue.url == "https://test-jira.atlassian.net/browse/DEV-1001"
        assert issue.due_date == "2026-10-15"
        assert issue.start_date == "2026-10-10"
        await client.close()

    asyncio.run(_test())


def test_transition_issue_success() -> None:
    """Verify transition_issue queries transitions, finds target, and executes transition."""

    async def _test() -> None:
        calls = []

        def handler(request: httpx.Request) -> httpx.Response:
            url_str = str(request.url)
            calls.append((request.method, url_str))

            if request.method == "GET" and "/transitions" in url_str:
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "31",
                                "name": "Done",
                                "to": {
                                    "id": "4",
                                    "name": "Done",
                                    "statusCategory": {"key": "done", "name": "Done"},
                                },
                            }
                        ]
                    },
                )
            if request.method == "POST" and "/transitions" in url_str:
                return httpx.Response(204)
            if request.method == "GET" and "/rest/api/3/issue/DEV-1001" in url_str:
                return httpx.Response(
                    200,
                    json={
                        "id": "1001",
                        "key": "DEV-1001",
                        "fields": {
                            "summary": "Fix dynamic ingress proxying",
                            "status": {
                                "id": "4",
                                "name": "Done",
                                "statusCategory": {"key": "done"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        updated = await client.transition_issue("DEV-1001", StatusCategory.DONE)
        assert updated.status.category == StatusCategory.DONE
        assert (
            "GET",
            "https://test-jira.atlassian.net/rest/api/3/issue/DEV-1001/transitions",
        ) in calls
        assert (
            "POST",
            "https://test-jira.atlassian.net/rest/api/3/issue/DEV-1001/transitions",
        ) in calls
        await client.close()

    asyncio.run(_test())


def test_transition_no_matching_transition_raises_400() -> None:
    """Verify transition raises 400 when target is not in available transitions."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(
                200,
                json={
                    "transitions": [
                        {"id": "11", "name": "In Progress", "to": {"name": "In Progress"}}
                    ]
                },
            )

        client = create_mock_client(handler)
        with pytest.raises(JiraAPIError) as exc_info:
            await client.transition_issue("DEV-1001", StatusCategory.DONE)
        assert exc_info.value.status_code == 400
        assert "No transition available" in str(exc_info.value)
        await client.close()

    asyncio.run(_test())


def test_transition_issue_by_target_status() -> None:
    """Verify transition_issue matches specific destination status name."""

    async def _test() -> None:
        executed_trans_id = None

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal executed_trans_id
            url_str = str(request.url)
            if request.method == "GET" and "/transitions" in url_str:
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "11",
                                "name": "Backlog",
                                "to": {
                                    "id": "10002",
                                    "name": "Backlog",
                                    "statusCategory": {"key": "new"},
                                },
                            },
                            {
                                "id": "21",
                                "name": "Ready",
                                "to": {
                                    "id": "10003",
                                    "name": "Ready",
                                    "statusCategory": {"key": "new"},
                                },
                            },
                        ]
                    },
                )
            if request.method == "POST" and "/transitions" in url_str:
                import json

                body = json.loads(request.content)
                executed_trans_id = body.get("transition", {}).get("id")
                return httpx.Response(204)
            if request.method == "GET" and "/rest/api/3/issue/DEV-1001" in url_str:
                return httpx.Response(
                    200,
                    json={
                        "id": "1001",
                        "key": "DEV-1001",
                        "fields": {
                            "summary": "Fix dynamic ingress proxying",
                            "status": {
                                "id": "10003",
                                "name": "Ready",
                                "statusCategory": {"key": "new"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        updated = await client.transition_issue("DEV-1001", target_status="Ready")
        assert executed_trans_id == "21"
        assert updated.status.name == "Ready"
        await client.close()

    asyncio.run(_test())


def test_get_board_columns_from_project_statuses() -> None:
    """Verify get_board_columns fetches and orders workflow statuses from Jira project."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            if "/rest/api/3/project/HOME/statuses" in str(request.url):
                return httpx.Response(
                    200,
                    json=[
                        {
                            "name": "Task",
                            "statuses": [
                                {
                                    "id": "10002",
                                    "name": "Backlog",
                                    "statusCategory": {"key": "new"},
                                },
                                {"id": "10001", "name": "Done", "statusCategory": {"key": "done"}},
                                {
                                    "id": "3",
                                    "name": "In Progress",
                                    "statusCategory": {"key": "indeterminate"},
                                },
                                {"id": "10003", "name": "Ready", "statusCategory": {"key": "new"}},
                            ],
                        }
                    ],
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        cols = await client.get_board_columns("HOME")
        assert len(cols) == 4
        # Ordered by status category (todo -> inprogress -> done)
        col_names = [c.name for c in cols]
        assert col_names == ["Backlog", "Ready", "In Progress", "Done"]
        await client.close()

    asyncio.run(_test())


def test_get_board_columns_fallback_does_not_contain_in_review() -> None:
    """Verify fallback columns do not inject phantom 'In Review' status."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            # Simulate endpoint failure or empty statuses
            return httpx.Response(500, json={"error": "Status service unavailable"})

        client = create_mock_client(handler)
        # Passing empty list of issues so it falls back to DEFAULT_JIRA_CLOUD_COLUMNS
        cols = await client.get_board_columns("HOME", issues=[])
        assert len(cols) == 3
        col_names = [c.name for c in cols]
        assert col_names == ["To Do", "In Progress", "Done"]
        assert not any(
            "review" in c.name.lower() or c.category == StatusCategory.IN_REVIEW for c in cols
        )
        await client.close()

    asyncio.run(_test())


def test_jira_error_handling_401_and_429() -> None:
    """Verify 401 and 429 status codes raise appropriately typed JiraAPIErrors."""

    async def _test() -> None:
        # Test 401
        def handler_401(_: httpx.Request) -> httpx.Response:
            return httpx.Response(401, json={"errorMessages": ["Unauthorized login"]})

        client_401 = create_mock_client(handler_401)
        with pytest.raises(JiraAPIError) as exc_info:
            await client_401.get_board_issues("board-1")
        assert exc_info.value.status_code == 401
        assert "Unauthorized" in str(exc_info.value)
        await client_401.close()

        # Test 429 with Retry-After
        def handler_429(_: httpx.Request) -> httpx.Response:
            return httpx.Response(
                429,
                headers={"Retry-After": "45"},
                json={"errorMessages": ["Rate limit exceeded"]},
            )

        client_429 = create_mock_client(handler_429)
        with pytest.raises(JiraAPIError) as exc_429:
            await client_429.get_board_issues("board-1")
        assert exc_429.value.status_code == 429
        assert "45s" in str(exc_429.value)
        await client_429.close()

    asyncio.run(_test())


def test_update_issue_success() -> None:
    """Verify JiraCloudClient update_issue sends PUT to issue endpoint."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            if request.method == "PUT" and "/rest/api/3/issue/DEV-1001" in str(request.url):
                return httpx.Response(204)
            if request.method == "GET" and "/rest/api/3/issue/DEV-1001" in str(request.url):
                return httpx.Response(
                    200,
                    json={
                        "id": "1001",
                        "key": "DEV-1001",
                        "fields": {
                            "summary": "Updated Jira Summary",
                            "priority": {"name": "Highest"},
                            "issuetype": {"name": "Bug"},
                            "status": {
                                "id": "3",
                                "name": "In Progress",
                                "statusCategory": {
                                    "id": 2,
                                    "key": "indeterminate",
                                    "name": "In Progress",
                                },
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        updated = await client.update_issue(
            "DEV-1001",
            summary="Updated Jira Summary",
            priority=Priority.HIGHEST,
        )
        assert updated.key == "DEV-1001"
        assert updated.summary == "Updated Jira Summary"
        assert updated.priority == Priority.HIGHEST
        await client.close()

    asyncio.run(_test())


def test_create_issue_success() -> None:
    """Verify JiraCloudClient create_issue posts to /rest/api/3/issue."""

    async def _test() -> None:
        created_payload = None

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal created_payload
            if request.method == "POST" and "/rest/api/3/issue" in str(request.url):
                import json

                created_payload = json.loads(request.content)
                return httpx.Response(201, json={"id": "2001", "key": "DEV-2001"})
            if request.method == "GET" and "/rest/api/3/issue/DEV-2001" in str(request.url):
                return httpx.Response(
                    200,
                    json={
                        "id": "2001",
                        "key": "DEV-2001",
                        "fields": {
                            "summary": "Brand new issue created via Cloud API",
                            "priority": {"name": "High"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {
                                    "id": 1,
                                    "key": "new",
                                    "name": "To Do",
                                },
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="Brand new issue created via Cloud API",
            issue_type=IssueType.TASK,
            priority=Priority.HIGH,
            board_id="DEV",
        )
        assert created.key == "DEV-2001"
        assert created.summary == "Brand new issue created via Cloud API"
        assert created_payload is not None
        assert created_payload["fields"]["project"]["key"] == "DEV"
        assert created_payload["fields"]["summary"] == "Brand new issue created via Cloud API"
        await client.close()

    asyncio.run(_test())


def test_jira_browse_url_preserves_custom_domain_even_after_gateway_switch() -> None:
    """Verify issue url uses browse URL even when base_url is api.atlassian.com."""

    async def _test() -> None:
        settings = JiraDashboardSettings(
            jira_url="https://marchwicki.atlassian.net",
            jira_email="dev@example.com",
            jira_api_token="ATATT-12345",
        )
        transport = httpx.MockTransport(lambda req: httpx.Response(200, json={}))
        mock_http = httpx.AsyncClient(
            transport=transport,
            base_url="https://marchwicki.atlassian.net",
        )
        client = JiraCloudClient(settings, http_client=mock_http)
        # Simulate gateway switch
        client.base_url = "https://api.atlassian.com/ex/jira/abc-123"

        issue = client._parse_issue(
            {
                "id": "15103",
                "key": "HOME-15103",
                "fields": {
                    "summary": "Fix Jira Issue Link Format",
                    "issuetype": {"name": "Bug"},
                    "priority": {"name": "High"},
                    "status": {"name": "In Progress", "statusCategory": {"key": "indeterminate"}},
                    "updated": "2026-10-06T00:00:00Z",
                },
            }
        )

        assert issue.url == "https://marchwicki.atlassian.net/browse/HOME-15103"
        await client.close()

    asyncio.run(_test())


def test_get_board_issues_pagination_agile_api() -> None:
    """Verify get_board_issues paginates through multiple pages beyond 100 issues."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            url_str = str(request.url)
            assert "/rest/agile/1.0/board/board-pagination/issue" in url_str

            if "startAt=100" in url_str:
                page2_issues = [
                    {
                        "id": str(2000 + i),
                        "key": f"DEV-{2000 + i}",
                        "fields": {
                            "summary": f"Page 2 Issue #{i}",
                            "issuetype": {"name": "Task"},
                            "priority": {"name": "Medium"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"key": "new"},
                            },
                            "updated": "2026-10-06T00:00:00Z",
                        },
                    }
                    for i in range(25)
                ]
                return httpx.Response(
                    200,
                    json={
                        "startAt": 100,
                        "maxResults": 100,
                        "total": 125,
                        "isLast": True,
                        "issues": page2_issues,
                    },
                )
            else:
                page1_issues = [
                    {
                        "id": str(1000 + i),
                        "key": f"DEV-{1000 + i}",
                        "fields": {
                            "summary": f"Page 1 Issue #{i}",
                            "issuetype": {"name": "Task"},
                            "priority": {"name": "Medium"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"key": "new"},
                            },
                            "updated": "2026-10-06T00:00:00Z",
                        },
                    }
                    for i in range(100)
                ]
                return httpx.Response(
                    200,
                    json={
                        "startAt": 0,
                        "maxResults": 100,
                        "total": 125,
                        "isLast": False,
                        "issues": page1_issues,
                    },
                )

        client = create_mock_client(handler)
        issues = await client.get_board_issues("board-pagination")
        assert len(issues) == 125
        assert issues[0].key == "DEV-1000"
        assert issues[99].key == "DEV-1099"
        assert issues[100].key == "DEV-2000"
        assert issues[124].key == "DEV-2024"
        await client.close()

    asyncio.run(_test())


def test_get_board_issues_pagination_jql_fallback() -> None:
    """Verify JQL fallback paginates beyond 100 issues."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            url_str = str(request.url)
            if "/rest/agile/1.0/board" in url_str:
                return httpx.Response(404, json={"errorMessages": ["Board not found"]})

            assert "/rest/api/3/search/jql" in url_str
            if "startAt=100" in url_str:
                page2 = [
                    {
                        "id": str(3000 + i),
                        "key": f"JQL-{3000 + i}",
                        "fields": {
                            "summary": f"JQL Page 2 #{i}",
                            "issuetype": {"name": "Task"},
                            "priority": {"name": "Medium"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"key": "new"},
                            },
                            "updated": "2026-10-06T00:00:00Z",
                        },
                    }
                    for i in range(15)
                ]
                return httpx.Response(
                    200,
                    json={
                        "startAt": 100,
                        "maxResults": 100,
                        "total": 115,
                        "isLast": True,
                        "issues": page2,
                    },
                )
            else:
                page1 = [
                    {
                        "id": str(3000 - i),
                        "key": f"JQL-{3000 - i}",
                        "fields": {
                            "summary": f"JQL Page 1 #{i}",
                            "issuetype": {"name": "Task"},
                            "priority": {"name": "Medium"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"key": "new"},
                            },
                            "updated": "2026-10-06T00:00:00Z",
                        },
                    }
                    for i in range(100)
                ]
                return httpx.Response(
                    200,
                    json={
                        "startAt": 0,
                        "maxResults": 100,
                        "total": 115,
                        "isLast": False,
                        "issues": page1,
                    },
                )

        client = create_mock_client(handler)
        issues = await client.get_board_issues("DEV")
        assert len(issues) == 115
        assert issues[0].key == "JQL-3000"
        assert issues[100].key == "JQL-3000"
        assert issues[114].key == "JQL-3014"
        await client.close()

    asyncio.run(_test())


def test_get_comments_pagination() -> None:
    """Verify get_comments paginates through multiple pages beyond 100 comments."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            url_str = str(request.url)
            assert "/rest/api/3/issue/DEV-1001/comment" in url_str

            if "startAt=100" in url_str:
                return httpx.Response(
                    200,
                    json={
                        "startAt": 100,
                        "maxResults": 100,
                        "total": 110,
                        "comments": [
                            {
                                "id": str(200 + i),
                                "body": f"Page 2 Comment {i}",
                                "created": "2026-10-06T00:00:00Z",
                            }
                            for i in range(10)
                        ],
                    },
                )
            else:
                return httpx.Response(
                    200,
                    json={
                        "startAt": 0,
                        "maxResults": 100,
                        "total": 110,
                        "comments": [
                            {
                                "id": str(100 + i),
                                "body": f"Page 1 Comment {i}",
                                "created": "2026-10-06T00:00:00Z",
                            }
                            for i in range(100)
                        ],
                    },
                )

        client = create_mock_client(handler)
        comments = await client.get_comments("DEV-1001")
        assert len(comments) == 110
        assert comments[0].id == "100"
        assert comments[109].id == "209"
        await client.close()

    asyncio.run(_test())


def test_map_issue_type() -> None:
    """Verify map_issue_type correctly classifies all issue types including epic."""
    assert map_issue_type("Epic") == IssueType.EPIC
    assert map_issue_type("epic") == IssueType.EPIC
    assert map_issue_type("EPIC") == IssueType.EPIC
    assert map_issue_type("Story") == IssueType.STORY
    assert map_issue_type("Bug") == IssueType.BUG
    assert map_issue_type("Sub-task") == IssueType.SUBTASK
    assert map_issue_type("Subtask") == IssueType.SUBTASK
    assert map_issue_type("Task") == IssueType.TASK
    assert map_issue_type("Unknown Custom Type") == IssueType.TASK
    assert map_issue_type("") == IssueType.TASK


def test_parse_issue_epic_and_recreate_after() -> None:
    """Verify JiraCloudClient correctly parses Epic issue types and recreate_after."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            assert "/rest/api/3/issue/HOME-2200" in str(request.url)
            return httpx.Response(
                200,
                json={
                    "id": "12203",
                    "key": "HOME-2200",
                    "fields": {
                        "summary": "Faith and Scripture Study",
                        "issuetype": {
                            "id": "10000",
                            "name": "Epic",
                            "subtask": False,
                        },
                        "priority": {"name": "Medium"},
                        "status": {
                            "id": "10003",
                            "name": "Ready",
                            "statusCategory": {"id": 2, "key": "new", "name": "To Do"},
                        },
                        "customfield_10027": "!1y",
                        "created": "2020-06-07T18:48:16.931+0200",
                        "updated": "2022-10-08T20:39:00.710+0200",
                    },
                },
            )

        client = create_mock_client(handler)
        issue = await client.get_issue("HOME-2200")
        assert issue is not None
        assert issue.key == "HOME-2200"
        assert issue.issue_type == IssueType.EPIC
        assert issue.recreate_after == "!1y"
        await client.close()

    asyncio.run(_test())


def test_jira_cloud_client_rank_issue() -> None:
    """Verify rank_issue calls PUT /rest/agile/1.0/issue/rank."""

    async def _test() -> None:
        captured_requests: list[httpx.Request] = []

        def handler(request: httpx.Request) -> httpx.Response:
            captured_requests.append(request)
            if "/rest/agile/1.0/issue/rank" in str(request.url):
                return httpx.Response(204)
            if "/rest/api/3/issue/PROJ-101" in str(request.url):
                return httpx.Response(
                    200,
                    json={
                        "id": "101",
                        "key": "PROJ-101",
                        "fields": {
                            "summary": "Task 101",
                            "issuetype": {"name": "Task"},
                            "priority": {"name": "High"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"id": 1, "key": "new", "name": "To Do"},
                            },
                            "customfield_10019": "0|i00003:",
                            "created": "2026-10-01T09:00:00Z",
                            "updated": "2026-10-04T22:30:00Z",
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        updated = await client.rank_issue(
            "PROJ-101", rank_after_key="PROJ-98", target_rank="0|i00003:"
        )
        assert updated.key == "PROJ-101"
        assert updated.rank == "0|i00003:"
        # Check PUT request payload
        rank_req = next(r for r in captured_requests if "/issue/rank" in str(r.url))
        assert rank_req.method == "PUT"
        import json

        body = json.loads(rank_req.content.decode("utf-8"))
        assert body["issues"] == ["PROJ-101"]
        assert body["rankAfterIssue"] == "PROJ-98"
        await client.close()

    asyncio.run(_test())


def test_jira_cloud_client_rank_issue_fallback_on_gateway_scope_mismatch() -> None:
    """Verify rank_issue retries on direct browse URL when gateway returns 401 scope mismatch."""

    async def _test() -> None:
        captured_requests: list[httpx.Request] = []

        def handler(request: httpx.Request) -> httpx.Response:
            captured_requests.append(request)
            url_str = str(request.url)
            # 1. Gateway request returns 401 scope mismatch
            if "api.atlassian.com" in url_str and "/rest/agile/1.0/issue/rank" in url_str:
                return httpx.Response(
                    401, json={"code": 401, "message": "Unauthorized; scope does not match"}
                )
            # 2. Direct tenant site fallback succeeds
            if "example.atlassian.net" in url_str and "/rest/agile/1.0/issue/rank" in url_str:
                return httpx.Response(204)
            # Issue detail lookup
            if "/rest/api/3/issue/PROJ-101" in url_str:
                return httpx.Response(
                    200,
                    json={
                        "id": "101",
                        "key": "PROJ-101",
                        "fields": {
                            "summary": "Task 101",
                            "issuetype": {"name": "Task"},
                            "priority": {"name": "High"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"id": 1, "key": "new", "name": "To Do"},
                            },
                            "customfield_10019": "0|i00005:",
                            "created": "2026-10-01T09:00:00Z",
                            "updated": "2026-10-04T22:30:00Z",
                        },
                    },
                )
            return httpx.Response(404)

        settings = JiraDashboardSettings(
            jira_url="https://example.atlassian.net",
            jira_email="user@example.com",
            jira_api_token="ATATT3xFtest",
            jira_board_id="PROJ",
        )
        transport = httpx.MockTransport(handler)
        # Mock client whose base_url is the gateway URL
        http_client = httpx.AsyncClient(
            transport=transport, base_url="https://api.atlassian.com/ex/jira/cloud-123"
        )
        client = JiraCloudClient(settings, http_client=http_client)
        client.jira_browse_url = "https://example.atlassian.net"

        updated = await client.rank_issue("PROJ-101", rank_before_key="PROJ-102")
        assert updated.key == "PROJ-101"
        assert updated.rank == "0|i00005:"

        # Verify that both the gateway request and direct site request occurred
        urls = [str(r.url) for r in captured_requests]
        assert any("api.atlassian.com" in u and "/rest/agile/1.0/issue/rank" in u for u in urls)
        assert any("example.atlassian.net" in u and "/rest/agile/1.0/issue/rank" in u for u in urls)

        await client.close()

    asyncio.run(_test())


def test_format_request_error() -> None:
    """Verify _format_request_error formats exceptions gracefully."""
    empty_err = httpx.ConnectError("")
    assert JiraCloudClient._format_request_error(empty_err) == "ConnectError"

    msg_err = httpx.ConnectError("Connection refused")
    assert JiraCloudClient._format_request_error(msg_err) == "ConnectError: Connection refused"


def test_request_error_empty_string_does_not_produce_empty_message() -> None:
    """Verify httpx.RequestError with empty str(exc) does not produce empty error message."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("")

        client = create_mock_client(handler)
        with pytest.raises(JiraAPIError) as exc_info:
            await client.get_board_issues("board-123")
        assert exc_info.value.status_code == 503
        assert str(exc_info.value) == "Failed to connect to Jira: ConnectError"
        await client.close()

    asyncio.run(_test())


def test_create_issue_resolves_placeholder_assignee_via_myself() -> None:
    """Verify JiraCloudClient resolves 'current-user' or 'usr-1' placeholders
    via /rest/api/3/myself."""

    async def _test() -> None:
        created_payload = None

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal created_payload
            url = str(request.url)
            if request.method == "GET" and "/rest/api/3/myself" in url:
                return httpx.Response(
                    200,
                    json={
                        "accountId": "712020:myself-id",
                        "displayName": "Jacek Marchwicki",
                        "emailAddress": "jacek@example.com",
                    },
                )
            if request.method == "POST" and "/rest/api/3/issue" in url:
                import json

                created_payload = json.loads(request.content)
                return httpx.Response(201, json={"id": "3001", "key": "DEV-3001"})
            if request.method == "GET" and "/rest/api/3/issue/DEV-3001" in url:
                return httpx.Response(
                    200,
                    json={
                        "id": "3001",
                        "key": "DEV-3001",
                        "fields": {
                            "summary": "Assigned to me",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"id": 1, "key": "new", "name": "To Do"},
                            },
                            "assignee": {
                                "accountId": "712020:myself-id",
                                "displayName": "Jacek Marchwicki",
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="Assigned to me",
            assignee_name="Jacek Marchwicki",
            assignee_account_id="current-user",
            board_id="DEV",
        )
        assert created.key == "DEV-3001"
        assert created_payload is not None
        assert created_payload["fields"]["assignee"] == {"accountId": "712020:myself-id"}
        await client.close()

    asyncio.run(_test())


def test_create_issue_resolves_assignee_name_via_search() -> None:
    """Verify JiraCloudClient searches for assignee by name when account ID is not known."""

    async def _test() -> None:
        created_payload = None

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal created_payload
            url = str(request.url)
            if request.method == "GET" and "/rest/api/3/myself" in url:
                return httpx.Response(
                    200,
                    json={
                        "accountId": "712020:myself-id",
                        "displayName": "Jacek Marchwicki",
                    },
                )
            if request.method == "GET" and "/rest/api/3/user/assignable/search" in url:
                return httpx.Response(
                    200,
                    json=[
                        {
                            "accountId": "sarah-cloud-id",
                            "displayName": "Sarah Connor",
                        }
                    ],
                )
            if request.method == "POST" and "/rest/api/3/issue" in url:
                import json

                created_payload = json.loads(request.content)
                return httpx.Response(201, json={"id": "3002", "key": "DEV-3002"})
            if request.method == "GET" and "/rest/api/3/issue/DEV-3002" in url:
                return httpx.Response(
                    200,
                    json={
                        "id": "3002",
                        "key": "DEV-3002",
                        "fields": {
                            "summary": "Assigned to Sarah",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"id": 1, "key": "new", "name": "To Do"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="Assigned to Sarah",
            assignee_name="Sarah Connor",
            assignee_account_id=None,
            board_id="DEV",
        )
        assert created.key == "DEV-3002"
        assert created_payload is not None
        assert created_payload["fields"]["assignee"] == {"accountId": "sarah-cloud-id"}
        await client.close()

    asyncio.run(_test())


def test_create_issue_retries_without_assignee_when_jira_returns_400_for_assignee() -> None:
    """Verify JiraCloudClient retries unassigned if Jira Cloud returns 400
    invalid assignee error."""

    async def _test() -> None:
        attempts = 0
        payloads = []

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal attempts
            url = str(request.url)
            if request.method == "GET" and "/rest/api/3/myself" in url:
                return httpx.Response(500)
            if request.method == "GET" and "/rest/api/3/user" in url:
                return httpx.Response(404)
            if request.method == "POST" and "/rest/api/3/issue" in url:
                import json

                attempts += 1
                body = json.loads(request.content)
                payloads.append(body)
                if attempts == 1 and "assignee" in body.get("fields", {}):
                    # Jira Cloud error response for invalid user
                    return httpx.Response(
                        400,
                        json={
                            "errorMessages": [],
                            "errors": {"assignee": "Please select a valid user."},
                        },
                    )
                return httpx.Response(201, json={"id": "3003", "key": "DEV-3003"})
            if request.method == "GET" and "/rest/api/3/issue/DEV-3003" in url:
                return httpx.Response(
                    200,
                    json={
                        "id": "3003",
                        "key": "DEV-3003",
                        "fields": {
                            "summary": "Fallback Issue",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"id": 1, "key": "new", "name": "To Do"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="Fallback Issue",
            assignee_name="Invalid Unknown Person",
            assignee_account_id="bogus-id",
            board_id="DEV",
        )
        assert created.key == "DEV-3003"
        assert attempts == 2
        # First attempt sent assignee
        assert "assignee" in payloads[0]["fields"]
        # Second attempt retried without assignee
        assert "assignee" not in payloads[1]["fields"]
        await client.close()

    asyncio.run(_test())


def test_create_issue_ranks_before_key_and_preserves_top_rank() -> None:
    """Verify create_issue ranks relative to rank_before_key and enforces top rank."""

    async def _test() -> None:
        rank_payload = None

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal rank_payload
            url = str(request.url)
            if request.method == "POST" and "/rest/api/3/issue" in url:
                return httpx.Response(201, json={"id": "2001", "key": "DEV-2001"})
            if request.method == "PUT" and "/rest/agile/1.0/issue/rank" in url:
                import json

                rank_payload = json.loads(request.content)
                return httpx.Response(204)
            if request.method == "GET" and "/rest/api/3/issue/DEV-2001" in url:
                return httpx.Response(
                    200,
                    json={
                        "id": "2001",
                        "key": "DEV-2001",
                        "fields": {
                            "summary": "Top Ranked Issue",
                            "priority": {"name": "High"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"id": 1, "key": "new", "name": "To Do"},
                            },
                            "customfield_10019": "0|i00099:",  # Jira default bottom rank
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="Top Ranked Issue",
            board_id="DEV",
            rank="0|i00000:",
            rank_before_key="DEV-100",
        )
        assert created.key == "DEV-2001"
        # Agile rank API called with rankBeforeIssue
        assert rank_payload is not None
        assert rank_payload["issues"] == ["DEV-2001"]
        assert rank_payload["rankBeforeIssue"] == "DEV-100"
        # Even though Jira returned bottom rank '0|i00099:',
        # client preserves requested top rank '0|i00000:'
        assert created.rank == "0|i00000:"
        await client.close()

    asyncio.run(_test())


def test_parse_issue_with_adf_description() -> None:
    """Verify _parse_issue converts rich ADF description into Markdown."""
    settings = JiraDashboardSettings(
        jira_url="https://example.atlassian.net",
        jira_email="user@example.com",
        jira_api_token="token",
    )
    client = JiraCloudClient(settings)

    raw_issue = {
        "id": "100",
        "key": "DEV-100",
        "fields": {
            "summary": "Sample Issue",
            "description": {
                "type": "doc",
                "version": 1,
                "content": [
                    {
                        "type": "heading",
                        "attrs": {"level": 2},
                        "content": [{"type": "text", "text": "Step 1"}],
                    },
                    {
                        "type": "paragraph",
                        "content": [
                            {"type": "text", "text": "Do this with "},
                            {
                                "type": "text",
                                "text": "care",
                                "marks": [{"type": "strong"}],
                            },
                        ],
                    },
                ],
            },
            "priority": {"name": "Medium"},
            "issuetype": {"name": "Task"},
            "status": {
                "id": "1",
                "name": "To Do",
                "statusCategory": {"id": 1, "key": "new", "name": "To Do"},
            },
        },
    }

    issue = client._parse_issue(raw_issue)
    assert issue.description == "## Step 1\n\nDo this with **care**"


def test_create_and_update_issue_with_adf_description() -> None:
    """Verify create_issue and update_issue serialize markdown description to ADF."""

    async def _test() -> None:
        last_request_body: dict[str, Any] = {}

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal last_request_body
            if request.method == "POST" and "/issue" in str(request.url):
                last_request_body = json.loads(request.content.decode("utf-8"))
                return httpx.Response(
                    201,
                    json={
                        "id": "101",
                        "key": "DEV-101",
                        "fields": {
                            "summary": "Created with ADF",
                            "priority": {"name": "Low"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"id": 1, "key": "new", "name": "To Do"},
                            },
                        },
                    },
                )
            if request.method == "PUT" and "/issue/DEV-101" in str(request.url):
                last_request_body = json.loads(request.content.decode("utf-8"))
                return httpx.Response(204)
            if request.method == "GET" and "/issue/DEV-101" in str(request.url):
                return httpx.Response(
                    200,
                    json={
                        "id": "101",
                        "key": "DEV-101",
                        "fields": {
                            "summary": "Created with ADF",
                            "priority": {"name": "Low"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"id": 1, "key": "new", "name": "To Do"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        await client.create_issue(
            summary="Created with ADF",
            board_id="DEV",
            description="- Item 1\n- Item 2",
        )
        assert last_request_body["fields"]["description"]["type"] == "doc"
        assert last_request_body["fields"]["description"]["content"][0]["type"] == "bulletList"

        await client.update_issue(
            issue_key="DEV-101",
            description="Just updated text",
        )
        assert last_request_body["fields"]["description"]["type"] == "doc"
        assert last_request_body["fields"]["description"]["content"][0]["type"] == "paragraph"
        await client.close()

    asyncio.run(_test())


def test_parse_issue_links() -> None:
    """Verify JiraCloudClient parses inward and outward issuelinks correctly."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            if "/rest/api/3/issue/DEV-100" in str(request.url):
                return httpx.Response(
                    200,
                    json={
                        "id": "100",
                        "key": "DEV-100",
                        "fields": {
                            "summary": "Main issue with inward and outward links",
                            "priority": {"name": "High"},
                            "issuetype": {"name": "Story"},
                            "status": {
                                "id": "1",
                                "name": "To Do",
                                "statusCategory": {"id": 1, "key": "new", "name": "To Do"},
                            },
                            "issuelinks": [
                                {
                                    "id": "link-1",
                                    "type": {
                                        "name": "Cloners",
                                        "inward": "is cloned by",
                                        "outward": "clones",
                                    },
                                    "inwardIssue": {
                                        "id": "101",
                                        "key": "DEV-101",
                                        "fields": {
                                            "summary": "Cloned issue",
                                            "status": {
                                                "id": "3",
                                                "name": "Done",
                                                "statusCategory": {
                                                    "id": 3,
                                                    "key": "done",
                                                    "name": "Done",
                                                },
                                            },
                                            "priority": {"name": "Medium"},
                                            "issuetype": {"name": "Task"},
                                        },
                                    },
                                },
                                {
                                    "id": "link-2",
                                    "type": {
                                        "name": "Blocks",
                                        "inward": "is blocked by",
                                        "outward": "blocks",
                                    },
                                    "outwardIssue": {
                                        "id": "102",
                                        "key": "DEV-102",
                                        "fields": {
                                            "summary": "Blocked downstream task",
                                            "status": {
                                                "id": "2",
                                                "name": "In Progress",
                                                "statusCategory": {
                                                    "id": 2,
                                                    "key": "indeterminate",
                                                    "name": "In Progress",
                                                },
                                            },
                                            "priority": {"name": "Highest"},
                                            "issuetype": {"name": "Bug"},
                                        },
                                    },
                                },
                            ],
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        issue = await client.get_issue("DEV-100")
        assert issue is not None
        assert len(issue.issue_links) == 2

        link1 = issue.issue_links[0]
        assert link1.id == "link-1"
        assert link1.relationship == "is cloned by"
        assert link1.direction == "inward"
        assert link1.issue.key == "DEV-101"
        assert link1.issue.summary == "Cloned issue"
        assert link1.issue.status is not None
        assert link1.issue.status.name == "Done"
        assert link1.issue.priority == Priority.MEDIUM
        assert link1.issue.issue_type == IssueType.TASK

        link2 = issue.issue_links[1]
        assert link2.id == "link-2"
        assert link2.relationship == "blocks"
        assert link2.direction == "outward"
        assert link2.issue.key == "DEV-102"
        assert link2.issue.summary == "Blocked downstream task"
        assert link2.issue.status is not None
        assert link2.issue.status.name == "In Progress"
        assert link2.issue.priority == Priority.HIGHEST
        assert link2.issue.issue_type == IssueType.BUG

        await client.close()

    asyncio.run(_test())


def test_delete_issue_success() -> None:
    """Verify delete_issue sends DELETE request and returns True on 204."""

    async def _test() -> None:
        deleted_url: str | None = None

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal deleted_url
            if request.method == "DELETE" and "/rest/api/3/issue/DEV-101" in str(request.url):
                deleted_url = str(request.url)
                return httpx.Response(204)
            return httpx.Response(404)

        client = create_mock_client(handler)
        success = await client.delete_issue("DEV-101")
        assert success is True
        assert deleted_url is not None
        assert "/rest/api/3/issue/DEV-101" in deleted_url
        await client.close()

    asyncio.run(_test())


def test_delete_issue_error_handling() -> None:
    """Verify delete_issue raises JiraAPIError when Jira returns 404/400."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(
                404,
                json={"errorMessages": ["Issue does not exist or you do not have permission"]},
            )

        client = create_mock_client(handler)
        with pytest.raises(JiraAPIError) as exc_info:
            await client.delete_issue("DEV-404")
        assert exc_info.value.status_code == 404
        await client.close()

    asyncio.run(_test())


def test_get_completed_issues_jql_pagination_and_fields() -> None:
    """Verify get_completed_issues queries /rest/api/3/search/jql with nextPageToken pagination."""

    async def _test() -> None:
        requests_seen: list[dict[str, str]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            assert request.url.path == "/rest/api/3/search/jql"
            params = dict(request.url.params)
            requests_seen.append(params)
            assert "project = 'HOME'" in params["jql"]
            assert "statusCategory = Done" in params["jql"]
            assert "customfield_10027" in params["fields"]
            assert "resolutiondate" in params["fields"]

            if "nextPageToken" not in params:
                return httpx.Response(
                    200,
                    json={
                        "issues": [
                            {
                                "id": "1",
                                "key": "HOME-101",
                                "fields": {
                                    "summary": "Empty dishwasher",
                                    "issuetype": {"name": "Task"},
                                    "priority": {"name": "Medium"},
                                    "status": {
                                        "id": "4",
                                        "name": "Done",
                                        "statusCategory": {"key": "done"},
                                    },
                                    "assignee": {
                                        "accountId": "acc-1",
                                        "displayName": "Jacek M",
                                        "avatarUrls": {"48x48": "https://avatar/1"},
                                    },
                                    "customfield_10027": "1d",
                                    "resolutiondate": "2026-12-05T18:30:00.000+0100",
                                    "updated": "2026-12-05T18:30:00.000+0100",
                                },
                            }
                        ],
                        "nextPageToken": "page-2-tok",
                        "isLast": False,
                    },
                )

            assert params["nextPageToken"] == "page-2-tok"
            return httpx.Response(
                200,
                json={
                    "issues": [
                        {
                            "id": "2",
                            "key": "HOME-102",
                            "fields": {
                                "summary": "Fix lamp",
                                "issuetype": {"name": "Task"},
                                "priority": {"name": "Low"},
                                "status": {
                                    "id": "4",
                                    "name": "Done",
                                    "statusCategory": {"key": "done"},
                                },
                                "assignee": None,
                                "updated": "2026-12-06T10:00:00Z",
                            },
                        }
                    ],
                    "isLast": True,
                },
            )

        client = create_mock_client(handler)
        issues = await client.get_completed_issues("HOME", "2026-12-01", "2026-12-31")
        assert len(requests_seen) == 2
        assert len(issues) == 2
        assert issues[0].key == "HOME-101"
        assert issues[0].recreate_after == "1d"
        assert issues[0].resolved_at == "2026-12-05T18:30:00.000+0100"
        assert issues[0].assignee is not None
        assert issues[0].assignee.account_id == "acc-1"
        assert issues[1].key == "HOME-102"
        assert issues[1].recreate_after is None
        assert issues[1].resolved_at is None
        await client.close()

    asyncio.run(_test())


def test_get_completed_issues_falls_back_to_classic_search_on_404() -> None:
    """Verify get_completed_issues falls back to /rest/api/3/search if /search/jql returns 404."""

    async def _test() -> None:
        paths: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            paths.append(request.url.path)
            if request.url.path == "/rest/api/3/search/jql":
                return httpx.Response(404)
            return httpx.Response(
                200,
                json={
                    "issues": [
                        {
                            "id": "10",
                            "key": "HOME-10",
                            "fields": {
                                "summary": "Water plants",
                                "status": {
                                    "id": "4",
                                    "name": "Done",
                                    "statusCategory": {"key": "done"},
                                },
                                "customfield_10027": "1w",
                                "updated": "2026-12-10T10:00:00Z",
                            },
                        }
                    ],
                    "total": 1,
                },
            )

        client = create_mock_client(handler)
        issues = await client.get_completed_issues("HOME", "2026-12-01", "2026-12-31")
        assert paths == ["/rest/api/3/search/jql", "/rest/api/3/search"]
        assert len(issues) == 1
        assert issues[0].recreate_after == "1w"
        await client.close()

    asyncio.run(_test())


def test_get_completed_issues_network_error_raises_503() -> None:
    """Verify network failures raise JiraAPIError with status 503."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("Connection refused")

        client = create_mock_client(handler)
        with pytest.raises(JiraAPIError) as exc_info:
            await client.get_completed_issues("HOME", "2026-12-01", "2026-12-31")
        assert exc_info.value.status_code == 503
        await client.close()

    asyncio.run(_test())


def test_link_issues_posts_cloners_payload() -> None:
    """Verify link_issues posts inwardIssue -> clones -> outwardIssue to /rest/api/3/issueLink."""

    async def _test() -> None:
        captured: list[tuple[str, str, dict[str, Any] | None]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            body = json.loads(request.content.decode("utf-8")) if request.content else None
            captured.append((request.method, request.url.path, body))
            assert request.method == "POST"
            assert request.url.path == "/rest/api/3/issueLink"
            return httpx.Response(201)

        client = create_mock_client(handler)
        await client.link_issues(
            inward_issue_key="HOME-999",
            outward_issue_key="HOME-250",
            link_type="Cloners",
        )
        assert len(captured) == 1
        assert captured[0] == (
            "POST",
            "/rest/api/3/issueLink",
            {
                "type": {"name": "Cloners"},
                "inwardIssue": {"key": "HOME-999"},
                "outwardIssue": {"key": "HOME-250"},
            },
        )
        await client.close()

    asyncio.run(_test())


def test_link_issues_falls_back_to_issue_link_type_discovery_on_404() -> None:
    """Verify link_issues discovers customized clone link type via GET /rest/api/3/issueLinkType."""

    async def _test() -> None:
        captured: list[tuple[str, str, dict[str, Any] | None]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            body = json.loads(request.content.decode("utf-8")) if request.content else None
            captured.append((request.method, request.url.path, body))
            if request.method == "POST" and request.url.path == "/rest/api/3/issueLink":
                assert body is not None
                if body["type"]["name"] == "Cloners":
                    return httpx.Response(
                        404,
                        json={"errorMessages": ["No issue link type with name 'Cloners' found."]},
                    )
                if body["type"]["name"] == "Clone":
                    return httpx.Response(201)
            if request.method == "GET" and request.url.path == "/rest/api/3/issueLinkType":
                return httpx.Response(
                    200,
                    json={
                        "issueLinkTypes": [
                            {
                                "id": "10000",
                                "name": "Blocks",
                                "inward": "is blocked by",
                                "outward": "blocks",
                            },
                            {
                                "id": "10001",
                                "name": "Clone",
                                "inward": "is cloned by",
                                "outward": "clones",
                            },
                        ]
                    },
                )
            return httpx.Response(500)

        client = create_mock_client(handler)
        await client.link_issues(
            inward_issue_key="HOME-999",
            outward_issue_key="HOME-250",
            link_type="Cloners",
        )
        assert len(captured) == 3
        assert captured[0][0:2] == ("POST", "/rest/api/3/issueLink")
        assert captured[0][2]["type"]["name"] == "Cloners"
        assert captured[1][0:2] == ("GET", "/rest/api/3/issueLinkType")
        assert captured[2] == (
            "POST",
            "/rest/api/3/issueLink",
            {
                "type": {"name": "Clone"},
                "inwardIssue": {"key": "HOME-999"},
                "outwardIssue": {"key": "HOME-250"},
            },
        )
        await client.close()

    asyncio.run(_test())


def test_link_issues_error_propagation() -> None:
    """Verify link_issues propagates 403, unresolved 404, and network errors as JiraAPIError."""

    async def _test() -> None:
        # 403 Forbidden -> immediate JiraAPIError without link type discovery
        calls_403: list[str] = []

        def handler_403(request: httpx.Request) -> httpx.Response:
            calls_403.append(request.url.path)
            return httpx.Response(
                403, json={"errorMessages": ["You do not have permission to link issues"]}
            )

        client_403 = create_mock_client(handler_403)
        with pytest.raises(JiraAPIError) as exc_403:
            await client_403.link_issues("HOME-999", "HOME-250")
        assert exc_403.value.status_code == 403
        assert calls_403 == ["/rest/api/3/issueLink"]
        await client_403.close()

        # 404 when no alternative clone link type exists
        def handler_404(request: httpx.Request) -> httpx.Response:
            if request.url.path == "/rest/api/3/issueLinkType":
                return httpx.Response(
                    200,
                    json={
                        "issueLinkTypes": [
                            {
                                "id": "10000",
                                "name": "Relates",
                                "inward": "relates to",
                                "outward": "relates to",
                            }
                        ]
                    },
                )
            return httpx.Response(404, json={"errorMessages": ["Issue link type not found"]})

        client_404 = create_mock_client(handler_404)
        with pytest.raises(JiraAPIError) as exc_404:
            await client_404.link_issues("HOME-999", "HOME-250")
        assert exc_404.value.status_code == 404
        await client_404.close()

        # Network error -> 503
        def handler_net(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("Connection refused")

        client_net = create_mock_client(handler_net)
        with pytest.raises(JiraAPIError) as exc_net:
            await client_net.link_issues("HOME-999", "HOME-250")
        assert exc_net.value.status_code == 503
        await client_net.close()

    asyncio.run(_test())


def test_get_assignable_users_prunes_removed_user_from_cache() -> None:
    """Verify removed Jira users previously seen in _user_cache are not resurrected."""

    async def _test() -> None:
        phase = {"removed": False}

        def handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            if request.method == "GET" and "/rest/api/3/myself" in url:
                return httpx.Response(
                    200,
                    json={"accountId": "acc-jacek", "displayName": "Jacek"},
                )
            if request.method == "GET" and "/rest/api/3/user/assignable/search" in url:
                if not phase["removed"]:
                    return httpx.Response(
                        200,
                        json=[
                            {"accountId": "acc-jacek", "displayName": "Jacek", "active": True},
                            {"accountId": "acc-old", "displayName": "Removed User", "active": True},
                        ],
                    )
                return httpx.Response(
                    200,
                    json=[
                        {"accountId": "acc-jacek", "displayName": "Jacek", "active": True},
                        {
                            "accountId": "acc-new",
                            "displayName": "Replacement User",
                            "active": True,
                        },
                    ],
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        initial = await client.get_assignable_users(project_key="HOME")
        assert {u.account_id for u in initial} == {"acc-jacek", "acc-old"}

        # Simulate removing acc-old in Jira and replacing with acc-new
        phase["removed"] = True
        updated = await client.get_assignable_users(project_key="HOME")
        assert {u.account_id for u in updated} == {"acc-jacek", "acc-new"}
        assert all(u.display_name != "Removed User" for u in updated)
        assert "removed user" not in client._user_cache
        assert "acc-old" not in client._user_cache
        await client.close()

    asyncio.run(_test())


def test_get_assignable_users_skips_inactive_users() -> None:
    """Verify deactivated Jira users (active=False) are filtered out."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            if request.method == "GET" and "/rest/api/3/user/assignable/search" in url:
                return httpx.Response(
                    200,
                    json=[
                        {"accountId": "acc-active", "displayName": "Active Person", "active": True},
                        {
                            "accountId": "acc-inactive",
                            "displayName": "Former Person",
                            "active": False,
                        },
                    ],
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        users = await client.get_assignable_users(project_key="HOME")
        assert [u.account_id for u in users] == ["acc-active"]
        await client.close()

    asyncio.run(_test())


def test_get_assignable_users_updates_renamed_user_and_evicts_old_name_cache() -> None:
    """Verify renaming a user updates _user_cache and _myself_user without stale names."""

    async def _test() -> None:
        phase = {"renamed": False}

        def handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            if request.method == "GET" and "/rest/api/3/myself" in url:
                name = "New Display Name" if phase["renamed"] else "Old Display Name"
                return httpx.Response(
                    200,
                    json={"accountId": "acc-1", "displayName": name},
                )
            if request.method == "GET" and "/rest/api/3/user/assignable/search" in url:
                name = "New Display Name" if phase["renamed"] else "Old Display Name"
                return httpx.Response(
                    200,
                    json=[{"accountId": "acc-1", "displayName": name, "active": True}],
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        initial = await client.get_assignable_users(project_key="HOME")
        assert [(u.account_id, u.display_name) for u in initial] == [("acc-1", "Old Display Name")]

        # Rename user on Jira
        phase["renamed"] = True
        updated = await client.get_assignable_users(project_key="HOME")
        assert [(u.account_id, u.display_name) for u in updated] == [("acc-1", "New Display Name")]
        assert "old display name" not in client._user_cache
        assert client._user_cache["acc-1"].display_name == "New Display Name"
        if client._myself_user is not None:
            assert client._myself_user.display_name == "New Display Name"
        await client.close()

    asyncio.run(_test())


def test_create_issue_returns_best_effort_issue_when_post_create_get_fails() -> None:
    """If POST /rest/api/3/issue returns 201 and subsequent GET fails, do NOT raise."""

    async def _test() -> None:
        post_calls = 0

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal post_calls
            if request.method == "POST" and request.url.path == "/rest/api/3/issue":
                post_calls += 1
                return httpx.Response(201, json={"id": "555", "key": "HOME-555"})
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-555":
                return httpx.Response(503, text="Transient Jira outage")
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="Created then GET failed",
            description="Details",
            issue_type=IssueType.TASK,
            priority=Priority.HIGH,
            status_category=StatusCategory.TODO,
            status_name="Ready",
            assignee_name="Alice",
            assignee_account_id="acc-alice",
            due_date="2026-05-01",
            start_date="2026-04-20",
            recreate_after="1w",
            board_id="HOME",
            project_key="HOME",
            rank="0|i00001:",
        )

        assert post_calls == 1
        assert created.key == "HOME-555"
        assert created.id == "555"
        assert created.summary == "Created then GET failed"
        assert created.description == "Details"
        assert created.priority == Priority.HIGH
        assert created.status.name == "Ready"
        assert created.rank == "0|i00001:"
        assert created.recreate_after == "1w"
        await client.close()

    asyncio.run(_test())


def test_create_issue_skips_transition_when_status_matches_and_avoids_redundant_gets() -> None:
    """When Jira creates an issue already in the requested status, skip transition_issue
    and do NOT issue redundant GET /issue calls."""

    async def _test() -> None:
        calls: list[tuple[str, str]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            calls.append((request.method, request.url.path))
            if request.method == "POST" and request.url.path == "/rest/api/3/issue":
                return httpx.Response(201, json={"id": "700", "key": "HOME-700"})
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-700":
                return httpx.Response(
                    200,
                    json={
                        "id": "700",
                        "key": "HOME-700",
                        "fields": {
                            "summary": "Default Ready Task",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "10003",
                                "name": "Ready",
                                "statusCategory": {"id": 2, "key": "new", "name": "To Do"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="Default Ready Task",
            status_category=StatusCategory.TODO,
            status_name="Ready",
            board_id="HOME",
            project_key="HOME",
        )
        assert created.key == "HOME-700"
        assert created.status.name == "Ready"
        # Exactly 1 POST /issue and 1 GET /issue; ZERO /transitions calls!
        assert calls == [
            ("POST", "/rest/api/3/issue"),
            ("GET", "/rest/api/3/issue/HOME-700"),
        ]
        await client.close()

    asyncio.run(_test())


def test_create_issue_transitions_only_when_status_differs_without_extra_trailing_get() -> None:
    """When created status differs from requested status_name, transition_issue runs once
    and reuses its result without a redundant trailing GET."""

    async def _test() -> None:
        calls: list[tuple[str, str]] = []
        transitioned = False

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal transitioned
            calls.append((request.method, request.url.path))
            if request.method == "POST" and request.url.path == "/rest/api/3/issue":
                return httpx.Response(201, json={"id": "701", "key": "HOME-701"})
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-701":
                status_obj = (
                    {
                        "id": "31",
                        "name": "In Progress",
                        "statusCategory": {"id": 4, "key": "indeterminate", "name": "In Progress"},
                    }
                    if transitioned
                    else {
                        "id": "10003",
                        "name": "Ready",
                        "statusCategory": {"id": 2, "key": "new", "name": "To Do"},
                    }
                )
                return httpx.Response(
                    200,
                    json={
                        "id": "701",
                        "key": "HOME-701",
                        "fields": {
                            "summary": "In Progress Task",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": status_obj,
                        },
                    },
                )
            if (
                request.method == "GET"
                and request.url.path == "/rest/api/3/issue/HOME-701/transitions"
            ):
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "21",
                                "name": "Start Progress",
                                "to": {
                                    "id": "31",
                                    "name": "In Progress",
                                    "statusCategory": {
                                        "id": 4,
                                        "key": "indeterminate",
                                        "name": "In Progress",
                                    },
                                },
                            }
                        ]
                    },
                )
            if (
                request.method == "POST"
                and request.url.path == "/rest/api/3/issue/HOME-701/transitions"
            ):
                transitioned = True
                return httpx.Response(204)
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="In Progress Task",
            status_category=StatusCategory.IN_PROGRESS,
            status_name="In Progress",
            board_id="HOME",
            project_key="HOME",
        )
        assert created.key == "HOME-701"
        assert created.status.name == "In Progress"
        assert created.status.category == StatusCategory.IN_PROGRESS
        # POST /issue, initial GET /issue, GET /transitions, POST /transitions,
        # GET /issue inside transition_issue — NO extra trailing GET!
        get_issue_calls = [c for c in calls if c == ("GET", "/rest/api/3/issue/HOME-701")]
        assert len(get_issue_calls) == 2
        assert ("POST", "/rest/api/3/issue/HOME-701/transitions") in calls
        await client.close()

    asyncio.run(_test())


def test_create_issue_with_rank_reuses_ranked_issue_without_extra_trailing_get() -> None:
    """When rank_before_key is requested on default status, create_issue skips transition
    and reuses rank_issue's return value without an extra trailing GET /issue."""

    async def _test() -> None:
        calls: list[tuple[str, str]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            calls.append((request.method, request.url.path))
            if request.method == "POST" and request.url.path == "/rest/api/3/issue":
                return httpx.Response(201, json={"id": "702", "key": "HOME-702"})
            if request.method == "PUT" and request.url.path == "/rest/agile/1.0/issue/rank":
                return httpx.Response(204)
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-702":
                return httpx.Response(
                    200,
                    json={
                        "id": "702",
                        "key": "HOME-702",
                        "fields": {
                            "summary": "Ranked Task",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "10003",
                                "name": "Ready",
                                "statusCategory": {"id": 2, "key": "new", "name": "To Do"},
                            },
                            "customfield_10019": "0|i00000:",
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="Ranked Task",
            status_category=StatusCategory.TODO,
            status_name="Ready",
            board_id="HOME",
            project_key="HOME",
            rank="0|i00000:",
            rank_before_key="HOME-100",
        )
        assert created.key == "HOME-702"
        assert created.rank == "0|i00000:"
        # POST /issue, initial GET /issue, PUT /rank, GET /issue inside rank_issue (2 GETs total)
        assert calls == [
            ("POST", "/rest/api/3/issue"),
            ("GET", "/rest/api/3/issue/HOME-702"),
            ("PUT", "/rest/agile/1.0/issue/rank"),
            ("GET", "/rest/api/3/issue/HOME-702"),
        ]
        await client.close()

    asyncio.run(_test())


def test_create_issue_ready_stays_ready_and_does_not_transition_to_backlog() -> None:
    """Issue created as Ready with status_name='Ready' and category=TODO must stay Ready
    even when available transitions are [Backlog, In Progress, Done]."""

    async def _test() -> None:
        calls: list[tuple[str, str]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            calls.append((request.method, request.url.path))
            if request.method == "POST" and request.url.path == "/rest/api/3/issue":
                return httpx.Response(201, json={"id": "710", "key": "HOME-710"})
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-710":
                return httpx.Response(
                    200,
                    json={
                        "id": "710",
                        "key": "HOME-710",
                        "fields": {
                            "summary": "Ready Task",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "10003",
                                "name": "Ready",
                                "statusCategory": {"id": 2, "key": "new", "name": "To Do"},
                            },
                        },
                    },
                )
            if request.method == "GET" and request.url.path.endswith("/transitions"):
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "11",
                                "name": "Backlog",
                                "to": {
                                    "id": "10002",
                                    "name": "Backlog",
                                    "statusCategory": {"key": "new"},
                                },
                            },
                            {
                                "id": "21",
                                "name": "In Progress",
                                "to": {
                                    "id": "31",
                                    "name": "In Progress",
                                    "statusCategory": {"key": "indeterminate"},
                                },
                            },
                            {
                                "id": "31",
                                "name": "Done",
                                "to": {
                                    "id": "41",
                                    "name": "Done",
                                    "statusCategory": {"key": "done"},
                                },
                            },
                        ]
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="Ready Task",
            status_category=StatusCategory.TODO,
            status_name="Ready",
            board_id="HOME",
            project_key="HOME",
        )
        assert created.status.name == "Ready"
        assert ("POST", "/rest/api/3/issue/HOME-710/transitions") not in calls
        await client.close()

    asyncio.run(_test())


def test_create_issue_backlog_default_transitions_to_requested_ready() -> None:
    """Issue created in Backlog when user requested status_name='Ready' transitions to Ready."""

    async def _test() -> None:
        executed_trans_id: str | None = None

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal executed_trans_id
            if request.method == "POST" and request.url.path == "/rest/api/3/issue":
                return httpx.Response(201, json={"id": "711", "key": "HOME-711"})
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-711":
                st = (
                    {
                        "id": "10003",
                        "name": "Ready",
                        "statusCategory": {"id": 2, "key": "new", "name": "To Do"},
                    }
                    if executed_trans_id == "21"
                    else {
                        "id": "10002",
                        "name": "Backlog",
                        "statusCategory": {"id": 2, "key": "new", "name": "To Do"},
                    }
                )
                return httpx.Response(
                    200,
                    json={
                        "id": "711",
                        "key": "HOME-711",
                        "fields": {
                            "summary": "Move From Backlog To Ready",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": st,
                        },
                    },
                )
            if request.method == "GET" and request.url.path.endswith("/transitions"):
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "21",
                                "name": "Ready",
                                "to": {
                                    "id": "10003",
                                    "name": "Ready",
                                    "statusCategory": {"key": "new"},
                                },
                            },
                            {
                                "id": "31",
                                "name": "In Progress",
                                "to": {
                                    "id": "31",
                                    "name": "In Progress",
                                    "statusCategory": {"key": "indeterminate"},
                                },
                            },
                            {
                                "id": "41",
                                "name": "Done",
                                "to": {
                                    "id": "41",
                                    "name": "Done",
                                    "statusCategory": {"key": "done"},
                                },
                            },
                        ]
                    },
                )
            if request.method == "POST" and request.url.path.endswith("/transitions"):
                import json

                executed_trans_id = json.loads(request.content)["transition"]["id"]
                return httpx.Response(204)
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="Move From Backlog To Ready",
            status_category=StatusCategory.TODO,
            status_name="Ready",
            board_id="HOME",
            project_key="HOME",
        )
        assert executed_trans_id == "21"
        assert created.status.name == "Ready"
        await client.close()

    asyncio.run(_test())


def test_create_issue_ready_default_transitions_to_requested_backlog() -> None:
    """Issue created in Ready when user requested status_name='Backlog' transitions to Backlog."""

    async def _test() -> None:
        executed_trans_id: str | None = None

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal executed_trans_id
            if request.method == "POST" and request.url.path == "/rest/api/3/issue":
                return httpx.Response(201, json={"id": "712", "key": "HOME-712"})
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-712":
                st = (
                    {
                        "id": "10002",
                        "name": "Backlog",
                        "statusCategory": {"id": 2, "key": "new", "name": "To Do"},
                    }
                    if executed_trans_id == "11"
                    else {
                        "id": "10003",
                        "name": "Ready",
                        "statusCategory": {"id": 2, "key": "new", "name": "To Do"},
                    }
                )
                return httpx.Response(
                    200,
                    json={
                        "id": "712",
                        "key": "HOME-712",
                        "fields": {
                            "summary": "Move From Ready To Backlog",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": st,
                        },
                    },
                )
            if request.method == "GET" and request.url.path.endswith("/transitions"):
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "11",
                                "name": "Backlog",
                                "to": {
                                    "id": "10002",
                                    "name": "Backlog",
                                    "statusCategory": {"key": "new"},
                                },
                            },
                            {
                                "id": "31",
                                "name": "In Progress",
                                "to": {
                                    "id": "31",
                                    "name": "In Progress",
                                    "statusCategory": {"key": "indeterminate"},
                                },
                            },
                            {
                                "id": "41",
                                "name": "Done",
                                "to": {
                                    "id": "41",
                                    "name": "Done",
                                    "statusCategory": {"key": "done"},
                                },
                            },
                        ]
                    },
                )
            if request.method == "POST" and request.url.path.endswith("/transitions"):
                import json

                executed_trans_id = json.loads(request.content)["transition"]["id"]
                return httpx.Response(204)
            return httpx.Response(404)

        client = create_mock_client(handler)
        created = await client.create_issue(
            summary="Move From Ready To Backlog",
            status_category=StatusCategory.TODO,
            status_name="Backlog",
            board_id="HOME",
            project_key="HOME",
        )
        assert executed_trans_id == "11"
        assert created.status.name == "Backlog"
        await client.close()

    asyncio.run(_test())


def test_transition_issue_already_in_target_status_is_noop_not_backlog() -> None:
    """transition_issue(key, TODO, target_status='Ready') when issue is ALREADY Ready
    must return Ready as a no-op and NEVER fall back to Backlog via StatusCategory.TODO."""

    async def _test() -> None:
        post_called = False

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal post_called
            if request.method == "GET" and request.url.path.endswith("/transitions"):
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "11",
                                "name": "Backlog",
                                "to": {
                                    "id": "10002",
                                    "name": "Backlog",
                                    "statusCategory": {"key": "new"},
                                },
                            },
                            {
                                "id": "21",
                                "name": "In Progress",
                                "to": {
                                    "id": "31",
                                    "name": "In Progress",
                                    "statusCategory": {"key": "indeterminate"},
                                },
                            },
                            {
                                "id": "31",
                                "name": "Done",
                                "to": {
                                    "id": "41",
                                    "name": "Done",
                                    "statusCategory": {"key": "done"},
                                },
                            },
                        ]
                    },
                )
            if request.method == "POST" and request.url.path.endswith("/transitions"):
                post_called = True
                return httpx.Response(204)
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-713":
                return httpx.Response(
                    200,
                    json={
                        "id": "713",
                        "key": "HOME-713",
                        "fields": {
                            "summary": "Already Ready",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "10003",
                                "name": "Ready",
                                "statusCategory": {"id": 2, "key": "new", "name": "To Do"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        result = await client.transition_issue(
            "HOME-713",
            target_category=StatusCategory.TODO,
            target_status="Ready",
        )
        assert post_called is False
        assert result.status.name == "Ready"
        await client.close()

    asyncio.run(_test())


def test_transition_issue_todo_category_prefers_non_backlog_over_backlog() -> None:
    """transition_issue(key, TODO) without target_status prefers Ready over Backlog."""

    async def _test() -> None:
        executed_trans_id: str | None = None

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal executed_trans_id
            if request.method == "GET" and request.url.path.endswith("/transitions"):
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "11",
                                "name": "Backlog",
                                "to": {
                                    "id": "10002",
                                    "name": "Backlog",
                                    "statusCategory": {"key": "new"},
                                },
                            },
                            {
                                "id": "21",
                                "name": "Ready",
                                "to": {
                                    "id": "10003",
                                    "name": "Ready",
                                    "statusCategory": {"key": "new"},
                                },
                            },
                        ]
                    },
                )
            if request.method == "POST" and request.url.path.endswith("/transitions"):
                import json

                executed_trans_id = json.loads(request.content)["transition"]["id"]
                return httpx.Response(204)
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-714":
                return httpx.Response(
                    200,
                    json={
                        "id": "714",
                        "key": "HOME-714",
                        "fields": {
                            "summary": "Moved To Ready",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "10003",
                                "name": "Ready",
                                "statusCategory": {"id": 2, "key": "new", "name": "To Do"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        result = await client.transition_issue("HOME-714", target_category=StatusCategory.TODO)
        assert executed_trans_id == "21"
        assert result.status.name == "Ready"
        await client.close()

    asyncio.run(_test())


def test_create_issue_read_timeout_raises_504_while_connect_error_raises_503() -> None:
    """create_issue maps ambiguous ReadTimeout to 504 and pre-send ConnectError to 503."""

    async def _test() -> None:
        def timeout_handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ReadTimeout("Timed out waiting for response")

        client_timeout = create_mock_client(timeout_handler)
        with pytest.raises(JiraAPIError) as exc_timeout:
            await client_timeout.create_issue(summary="Slow create", project_key="HOME")
        assert exc_timeout.value.status_code == 504
        assert isinstance(exc_timeout.value.__cause__, httpx.ReadTimeout)
        await client_timeout.close()

        def connect_handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("Connection refused")

        client_connect = create_mock_client(connect_handler)
        with pytest.raises(JiraAPIError) as exc_connect:
            await client_connect.create_issue(summary="Offline create", project_key="HOME")
        assert exc_connect.value.status_code == 503
        await client_connect.close()

    asyncio.run(_test())


def test_transition_issue_category_only_already_in_category_is_idempotent_noop() -> None:
    """Category-only transition returns current issue if already in target_category without
    an explicit self-transition in Jira's /transitions response."""

    async def _test() -> None:
        post_calls = 0

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal post_calls
            if request.method == "GET" and request.url.path.endswith("/transitions"):
                # Only transitions to To Do / In Progress exist; issue is already Done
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
            if request.method == "POST" and request.url.path.endswith("/transitions"):
                post_calls += 1
                return httpx.Response(204)
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-715":
                return httpx.Response(
                    200,
                    json={
                        "id": "715",
                        "key": "HOME-715",
                        "fields": {
                            "summary": "Already Done Task",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "10005",
                                "name": "Closed",
                                "statusCategory": {"id": 3, "key": "done", "name": "Done"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        result = await client.transition_issue("HOME-715", target_category=StatusCategory.DONE)
        assert post_calls == 0
        assert result.status.name == "Closed"
        assert result.status.category == StatusCategory.DONE
        await client.close()

    asyncio.run(_test())


def test_get_transitions_returns_jira_transitions_with_polish_status() -> None:
    """Verify get_transitions queries Jira /transitions and parses JiraTransition objects."""

    async def _test() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            if (
                request.method == "GET"
                and request.url.path == "/rest/api/3/issue/HOME-801/transitions"
            ):
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "11",
                                "name": "W toku",
                                "to": {
                                    "id": "10010",
                                    "name": "W toku",
                                    "statusCategory": {
                                        "key": "indeterminate",
                                        "colorName": "yellow",
                                    },
                                },
                            },
                            {
                                "id": "21",
                                "name": "Gotowe",
                                "to": {
                                    "id": "10020",
                                    "name": "Gotowe",
                                    "statusCategory": {"key": "done", "colorName": "green"},
                                },
                            },
                        ]
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        transitions = await client.get_transitions("HOME-801")
        assert len(transitions) == 2
        assert transitions[0].id == "11"
        assert transitions[0].to_status.id == "10010"
        assert transitions[0].to_status.name == "W toku"
        assert transitions[0].to_status.category == StatusCategory.IN_PROGRESS
        assert transitions[1].id == "21"
        assert transitions[1].to_status.id == "10020"
        assert transitions[1].to_status.name == "Gotowe"
        assert transitions[1].to_status.category == StatusCategory.DONE
        await client.close()

    asyncio.run(_test())


def test_transition_issue_by_transition_id_and_status_id() -> None:
    """Verify transition_issue prioritizes explicit transition_id and target_status_id."""

    async def _test() -> None:
        posted_ids: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            if request.method == "GET" and request.url.path.endswith("/transitions"):
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "31",
                                "name": "Complete",
                                "to": {
                                    "id": "10050",
                                    "name": "Gotowe",
                                    "statusCategory": {"key": "done"},
                                },
                            },
                            {
                                "id": "41",
                                "name": "Start",
                                "to": {
                                    "id": "10051",
                                    "name": "W toku",
                                    "statusCategory": {"key": "indeterminate"},
                                },
                            },
                        ]
                    },
                )
            if request.method == "POST" and request.url.path.endswith("/transitions"):
                body = json.loads(request.content)
                posted_ids.append(str(body.get("transition", {}).get("id")))
                return httpx.Response(204)
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-802":
                return httpx.Response(
                    200,
                    json={
                        "id": "802",
                        "key": "HOME-802",
                        "fields": {
                            "summary": "Localized task",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "10050",
                                "name": "Gotowe",
                                "statusCategory": {"key": "done"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        # 1. Explicit transition_id
        await client.transition_issue("HOME-802", transition_id="41")
        # 2. Explicit target_status_id even when target_status is English fallback name
        await client.transition_issue(
            "HOME-802",
            target_category=StatusCategory.DONE,
            target_status="Done",
            target_status_id="10050",
        )
        assert posted_ids == ["41", "31"]
        await client.close()

    asyncio.run(_test())


def test_transition_issue_allow_category_fallback_for_polish_workflow() -> None:
    """When allow_category_fallback=True, English target_status mismatch falls back to DONE."""

    async def _test() -> None:
        posted_ids: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            if request.method == "GET" and request.url.path.endswith("/transitions"):
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "99",
                                "name": "Zakończ",
                                "to": {
                                    "id": "10099",
                                    "name": "Gotowe",
                                    "statusCategory": {"key": "done"},
                                },
                            }
                        ]
                    },
                )
            if request.method == "POST" and request.url.path.endswith("/transitions"):
                body = json.loads(request.content)
                posted_ids.append(str(body.get("transition", {}).get("id")))
                return httpx.Response(204)
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-803":
                return httpx.Response(
                    200,
                    json={
                        "id": "803",
                        "key": "HOME-803",
                        "fields": {
                            "summary": "Polish Done task",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "10099",
                                "name": "Gotowe",
                                "statusCategory": {"key": "done"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        updated = await client.transition_issue(
            "HOME-803",
            target_category=StatusCategory.DONE,
            target_status="Done",
            allow_category_fallback=True,
        )
        assert posted_ids == ["99"]
        assert updated.status.category == StatusCategory.DONE
        assert updated.status.name == "Gotowe"
        await client.close()

    asyncio.run(_test())


def test_map_category_key_supports_polish_review_and_blocked() -> None:
    """Verify map_category_key handles Polish In Review and Blocked status names."""
    assert map_category_key("indeterminate", "W przeglądzie") == StatusCategory.IN_REVIEW
    assert map_category_key("indeterminate", "Przeglad") == StatusCategory.IN_REVIEW
    assert map_category_key("new", "Zablokowane") == StatusCategory.BLOCKED
    assert map_category_key("indeterminate", "Blokada") == StatusCategory.BLOCKED
    assert map_category_key("done", "Gotowe") == StatusCategory.DONE


def test_update_issue_forwards_status_id_to_transition() -> None:
    """Verify update_issue forwards status_id as target_status_id to transition_issue."""

    async def _test() -> None:
        posted_ids: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            if request.method == "GET" and request.url.path.endswith("/transitions"):
                return httpx.Response(
                    200,
                    json={
                        "transitions": [
                            {
                                "id": "55",
                                "name": "Zakończ",
                                "to": {
                                    "id": "10055",
                                    "name": "Ukończone",
                                    "statusCategory": {"key": "done"},
                                },
                            }
                        ]
                    },
                )
            if request.method == "POST" and request.url.path.endswith("/transitions"):
                body = json.loads(request.content)
                posted_ids.append(str(body.get("transition", {}).get("id")))
                return httpx.Response(204)
            if request.method == "GET" and request.url.path == "/rest/api/3/issue/HOME-804":
                return httpx.Response(
                    200,
                    json={
                        "id": "804",
                        "key": "HOME-804",
                        "fields": {
                            "summary": "Updated via ID",
                            "priority": {"name": "Medium"},
                            "issuetype": {"name": "Task"},
                            "status": {
                                "id": "10055",
                                "name": "Ukończone",
                                "statusCategory": {"key": "done"},
                            },
                        },
                    },
                )
            return httpx.Response(404)

        client = create_mock_client(handler)
        updated = await client.update_issue(
            "HOME-804",
            status_id="10055",
            status_name="Done",
            status_category=StatusCategory.DONE,
        )
        assert posted_ids == ["55"]
        assert updated.status.id == "10055"
        await client.close()

    asyncio.run(_test())
