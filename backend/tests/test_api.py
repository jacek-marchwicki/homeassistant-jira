import os
import unittest

os.environ.setdefault("JIRA_USE_FAKE", "1")
os.environ.setdefault("SQLITE_DB_PATH", ":memory:")
os.environ.setdefault("HA_OPTIONS_PATH", "/nonexistent/test-options.json")

from fastapi.testclient import TestClient

from jira_dashboard.presentation.main import app


class TestPresentationApi(unittest.TestCase):
    """Test suite verifying REST endpoints."""

    def setUp(self) -> None:
        self.client = TestClient(app)
        self.client.post("/api/test/reset")

    def test_health_endpoint(self) -> None:
        """Verify GET /health returns 200 OK and expected metadata."""
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["app"], "homeassistant-jira")

    def test_get_board_endpoint(self) -> None:
        """Verify GET /api/board returns active board with issues."""
        response = self.client.get("/api/board")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertIn("board_id", data)
        self.assertIn("jira_url", data)
        self.assertTrue(data["jira_url"].startswith("http"))
        self.assertIn("issues", data)
        self.assertGreater(len(data["issues"]), 0)
        self.assertTrue(data["issues"][0]["url"].endswith("/browse/PROJ-101"))

    def test_get_issue_endpoint(self) -> None:
        """Verify GET /api/issues/{key} returns issue details or 404."""
        response = self.client.get("/api/issues/PROJ-101")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["key"], "PROJ-101")
        self.assertIn("issue_links", data)

        res_404 = self.client.get("/api/issues/NONEXISTENT-999")
        self.assertEqual(res_404.status_code, 404)

    def test_transition_issue_endpoint(self) -> None:
        """Verify POST /api/issues/{key}/transition transitions an issue."""
        response = self.client.post(
            "/api/issues/PROJ-101/transition",
            json={"target_category": "done"},
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["key"], "PROJ-101")
        self.assertEqual(data["status"]["category"], "done")

    def test_transition_nonexistent_issue(self) -> None:
        """Verify 404 is returned for an invalid issue key."""
        response = self.client.post(
            "/api/issues/NONEXISTENT-999/transition",
            json={"target_category": "done"},
        )
        self.assertEqual(response.status_code, 404)

    def test_get_issue_transitions_endpoint(self) -> None:
        """Verify GET /api/issues/{key}/transitions returns available workflow transitions."""
        response = self.client.get("/api/issues/PROJ-101/transitions")
        self.assertEqual(response.status_code, 200)
        transitions = response.json()
        self.assertIsInstance(transitions, list)
        self.assertGreater(len(transitions), 0)
        first = transitions[0]
        self.assertIn("id", first)
        self.assertIn("name", first)
        self.assertIn("to_status", first)
        self.assertIn("id", first["to_status"])
        self.assertIn("category", first["to_status"])

    def test_transition_issue_polish_status_and_id_fields(self) -> None:
        """Verify transition endpoint infers Polish category and stores IDs in outbox."""
        import json

        import jira_dashboard.presentation.main as main_module

        response = self.client.post(
            "/api/issues/PROJ-101/transition",
            json={
                "target_status": "Gotowe",
                "target_status_id": "10050",
                "transition_id": "31",
                "allow_category_fallback": True,
            },
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"]["category"], "done")
        self.assertEqual(data["status"]["id"], "10050")
        self.assertEqual(data["status"]["name"], "Gotowe")

        conn = main_module.storage._get_connection()
        row = conn.execute(
            "SELECT payload_json FROM sync_outbox WHERE action_type = 'transition_issue' "
            "AND issue_key = 'PROJ-101' ORDER BY id DESC LIMIT 1;"
        ).fetchone()
        self.assertIsNotNone(row)
        payload = json.loads(row["payload_json"])
        self.assertEqual(payload.get("target_status_id"), "10050")
        self.assertEqual(payload.get("transition_id"), "31")
        self.assertTrue(payload.get("allow_category_fallback"))

    def test_update_issue_endpoint(self) -> None:
        """Verify PATCH and PUT /api/issues/{key} updates issue fields."""
        response = self.client.patch(
            "/api/issues/PROJ-101",
            json={
                "summary": "Updated summary from API test",
                "description": "Updated issue description details",
                "priority": "highest",
                "story_points": 5.0,
                "recreate_after": "7 days",
            },
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["key"], "PROJ-101")
        self.assertEqual(data["summary"], "Updated summary from API test")
        self.assertEqual(data["description"], "Updated issue description details")
        self.assertEqual(data["priority"], "highest")
        self.assertEqual(data["story_points"], 5.0)
        self.assertEqual(data["recreate_after"], "7 days")

    def test_update_issue_preserves_rank_links_resolved_and_avatar(self) -> None:
        """Verify PATCH /api/issues/{key} preserves rank, issue_links, resolved_at, and avatar."""
        import jira_dashboard.presentation.main as main_module

        # Seed avatar_url and resolved_at on PROJ-101 so we verify all metadata is preserved
        existing = main_module.storage.get_issue("PROJ-101")
        self.assertIsNotNone(existing)
        assert existing is not None
        enriched = existing.model_copy(
            update={
                "rank": "0|i00001:",
                "resolved_at": "2026-10-04T20:00:00Z",
                "assignee": existing.assignee.model_copy(
                    update={"avatar_url": "https://avatar.example.com/jacek.png"}
                )
                if existing.assignee
                else None,
            }
        )
        main_module.storage.upsert_issue(enriched)
        main_module.jira_client._issues["PROJ-101"] = enriched

        latest_seq_before = main_module.storage.get_latest_board_seq(
            main_module.settings.jira_board_id
        )

        response = self.client.patch(
            "/api/issues/PROJ-101",
            json={
                "summary": "Edited summary preserving rank",
                "assignee_name": "Jacek Marchwicki",
            },
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["rank"], "0|i00001:")
        self.assertEqual(data["resolved_at"], "2026-10-04T20:00:00Z")
        self.assertEqual(len(data["issue_links"]), len(enriched.issue_links))
        self.assertEqual(data["assignee"]["avatar_url"], "https://avatar.example.com/jacek.png")

        # Also verify the immediate broadcast event recorded in board_events preserves rank
        events = main_module.storage.get_board_events_since(
            board_id=main_module.settings.jira_board_id,
            since_seq=latest_seq_before,
        )
        issue_updated_events = [ev for ev in events if ev.get("event_type") == "issue_updated"]
        self.assertGreaterEqual(len(issue_updated_events), 1)
        first_event_issue = issue_updated_events[0]["payload"]["issue"]
        self.assertEqual(first_event_issue["rank"], "0|i00001:")
        self.assertEqual(len(first_event_issue["issue_links"]), len(enriched.issue_links))

    def test_update_nonexistent_issue(self) -> None:
        """Verify 404 is returned when updating an invalid issue key."""
        response = self.client.patch(
            "/api/issues/NONEXISTENT-999",
            json={"summary": "New summary"},
        )
        self.assertEqual(response.status_code, 404)

    def test_create_issue_endpoint(self) -> None:
        """Verify POST /api/issues creates a new issue and returns 201."""
        response = self.client.post(
            "/api/issues",
            json={
                "summary": "Created issue via REST",
                "description": "New issue description body",
                "issue_type": "bug",
                "priority": "high",
                "assignee_name": "Bob Jones",
                "story_points": 3.0,
                "recreate_after": "1 month",
            },
        )
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertTrue(data["key"].startswith("PROJ-"))
        self.assertEqual(data["summary"], "Created issue via REST")
        self.assertEqual(data["description"], "New issue description body")
        self.assertEqual(data["issue_type"], "bug")
        self.assertEqual(data["priority"], "high")
        self.assertEqual(data["assignee"]["display_name"], "Bob Jones")
        self.assertEqual(data["story_points"], 3.0)
        self.assertEqual(data["recreate_after"], "1 month")

    def test_create_issue_with_board_id_sets_correct_project_prefix(self) -> None:
        """Verify POST /api/issues with board_id uses proper board prefix (HOME-15503)."""
        response = self.client.post(
            "/api/issues",
            json={
                "summary": "Task with HOME board_id",
                "issue_type": "task",
                "priority": "medium",
                "board_id": "HOME",
            },
        )
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertTrue(data["key"].startswith("HOME-"))
        self.assertEqual(data["summary"], "Task with HOME board_id")

    def test_create_issue_when_board_has_jira_cloud_timezone_offset_timestamp(self) -> None:
        """Verify POST /api/issues does not crash when board contains Jira Cloud timestamps
        with numeric timezone offsets (e.g. 2026-10-08T16:25:43.045+0200)."""
        from jira_dashboard.domain import IssueType, JiraIssue, JiraStatus, Priority, StatusCategory
        from jira_dashboard.presentation import main as main_module

        # Ensure board is loaded into cache
        self.client.get("/api/board")
        self.assertIsNotNone(main_module._cached_board_response)

        jira_cloud_issue = JiraIssue(
            id="105",
            key="PROJ-105",
            summary="Issue with Jira Cloud ISO timestamp",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
            updated_at="2026-10-08T16:25:43.045+0200",
        )
        main_module._cached_board_response.issues.append(jira_cloud_issue)

        response = self.client.post(
            "/api/issues",
            json={
                "summary": "Ticket created after Jira Cloud sync",
                "issue_type": "task",
                "priority": "medium",
            },
        )
        self.assertEqual(response.status_code, 201)

    def test_get_users_endpoint(self) -> None:
        """Verify GET /api/users returns list of assignable and known users."""
        response = self.client.get("/api/users")
        self.assertEqual(response.status_code, 200)
        users = response.json()
        self.assertIsInstance(users, list)
        self.assertGreater(len(users), 0)
        self.assertTrue(any(u["display_name"] == "Jacek Marchwicki" for u in users))

    def test_get_users_excludes_removed_user_with_only_done_tasks(self) -> None:
        """Verify GET /api/users does not resurrect a removed user who only has Done issues."""
        from unittest.mock import AsyncMock, patch

        from jira_dashboard.domain.models import (
            IssueType,
            JiraIssue,
            JiraStatus,
            JiraUser,
            Priority,
            StatusCategory,
        )
        from jira_dashboard.presentation import main

        done_issue_for_removed = JiraIssue(
            id="9001",
            key="HOME-9001",
            summary="Old finished chore",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="30", name="Done", category=StatusCategory.DONE),
            assignee=JiraUser(account_id="acc-removed", display_name="Removed User"),
            updated_at="2026-10-01T10:00:00Z",
        )
        active_issue_for_new = JiraIssue(
            id="9002",
            key="HOME-9002",
            summary="Active chore",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="10", name="To Do", category=StatusCategory.TODO),
            assignee=JiraUser(account_id="acc-new", display_name="New User"),
            updated_at="2026-10-05T10:00:00Z",
        )

        with (
            patch.object(
                main.storage,
                "get_issues",
                return_value=[done_issue_for_removed, active_issue_for_new],
            ),
            patch.object(
                main.jira_client,
                "get_assignable_users",
                new=AsyncMock(
                    return_value=[JiraUser(account_id="acc-new", display_name="New User")]
                ),
            ),
        ):
            response = self.client.get("/api/users")

        self.assertEqual(response.status_code, 200)
        users = response.json()
        account_ids = [u["account_id"] for u in users]
        self.assertEqual(account_ids, ["acc-new"])

    def test_get_users_prefers_fresh_display_name_over_stale_issue_assignee(self) -> None:
        """Verify GET /api/users uses fresh Jira displayName without duplicating renamed users."""
        from unittest.mock import AsyncMock, patch

        from jira_dashboard.domain.models import (
            IssueType,
            JiraIssue,
            JiraStatus,
            JiraUser,
            Priority,
            StatusCategory,
        )
        from jira_dashboard.presentation import main

        stale_issue = JiraIssue(
            id="9003",
            key="HOME-9003",
            summary="Active chore with old cached name",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="10", name="To Do", category=StatusCategory.TODO),
            assignee=JiraUser(account_id="acc-1", display_name="Old Name"),
            updated_at="2026-10-05T10:00:00Z",
        )

        with (
            patch.object(main.storage, "get_issues", return_value=[stale_issue]),
            patch.object(
                main.jira_client,
                "get_assignable_users",
                new=AsyncMock(return_value=[JiraUser(account_id="acc-1", display_name="New Name")]),
            ),
        ):
            response = self.client.get("/api/users")

        self.assertEqual(response.status_code, 200)
        users = response.json()
        self.assertEqual(len(users), 1)
        self.assertEqual(users[0]["account_id"], "acc-1")
        self.assertEqual(users[0]["display_name"], "New Name")

    def test_account_types_shared_settings(self) -> None:
        """Verify account types persist in the backend and default to parent."""
        self.assertEqual(self.client.get("/api/account-types").json(), {"account_types": {}})
        res = self.client.put(
            "/api/account-types",
            json={"display_name": " Kid Kim ", "account_type": "child"},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"account_types": {"kid kim": "child"}})
        self.assertEqual(
            self.client.get("/api/account-types").json(),
            {"account_types": {"kid kim": "child"}},
        )
        res = self.client.put(
            "/api/account-types",
            json={"display_name": "Kid Kim", "account_type": "parent"},
        )
        self.assertEqual(res.json(), {"account_types": {}})

    def test_account_types_accepts_dotted_usernames(self) -> None:
        """Regression: names like 'luna.marchwicka' (as sent by the frontend) must save."""
        res = self.client.put(
            "/api/account-types",
            json={"display_name": "luna.marchwicka", "account_type": "child"},
        )
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json(), {"account_types": {"luna.marchwicka": "child"}})

    def test_account_types_route_registered_for_get_and_put(self) -> None:
        """Guards against a backend missing the endpoint (404/405) the frontend relies on."""
        self.assertNotIn(self.client.get("/api/account-types").status_code, (404, 405))
        self.assertNotIn(
            self.client.put(
                "/api/account-types", json={"display_name": "a", "account_type": "parent"}
            ).status_code,
            (404, 405),
        )

    def test_account_types_validation(self) -> None:
        """Invalid type or empty name is rejected."""
        bad_type = self.client.put(
            "/api/account-types", json={"display_name": "A", "account_type": "robot"}
        )
        self.assertEqual(bad_type.status_code, 422)
        empty = self.client.put(
            "/api/account-types", json={"display_name": "  ", "account_type": "child"}
        )
        self.assertEqual(empty.status_code, 422)

    def test_account_types_broadcast_over_websocket(self) -> None:
        """Changing an account type notifies connected clients."""
        from jira_dashboard.presentation.main import settings, storage

        latest_seq = storage.get_latest_board_seq(settings.jira_board_id)
        with self.client.websocket_connect(f"/ws?last_seq={latest_seq}") as ws:
            self.assertEqual(ws.receive_json()["event"], "connected")
            self.assertEqual(ws.receive_json()["event"], "catchup_complete")
            self.client.put(
                "/api/account-types", json={"display_name": "Kid", "account_type": "child"}
            )
            msg = ws.receive_json()
            self.assertEqual(msg["event"], "outbox_delta")
            self.assertEqual(msg["type"], "account_types_updated")
            self.assertEqual(msg["payload"]["account_types"], {"kid": "child"})

    def test_comments_crud_lifecycle(self) -> None:
        """Verify viewing, adding, updating, and deleting comments on an issue."""
        # 1. View comments
        get_res = self.client.get("/api/issues/PROJ-101/comments")
        self.assertEqual(get_res.status_code, 200)
        comments = get_res.json()
        self.assertIsInstance(comments, list)
        self.assertGreaterEqual(len(comments), 1)
        initial_count = len(comments)

        # 2. Add comment
        post_res = self.client.post(
            "/api/issues/PROJ-101/comments",
            json={
                "body": "New test comment added by automation.",
                "author_name": "Test Runner",
            },
        )
        self.assertEqual(post_res.status_code, 201)
        new_comment = post_res.json()
        comment_id = new_comment["id"]
        self.assertEqual(new_comment["body"], "New test comment added by automation.")
        self.assertEqual(new_comment["author"]["display_name"], "Test Runner")

        # Verify comment list increased
        get_res2 = self.client.get("/api/issues/PROJ-101/comments")
        self.assertEqual(len(get_res2.json()), initial_count + 1)

        # 3. Update comment
        put_res = self.client.put(
            f"/api/issues/PROJ-101/comments/{comment_id}",
            json={"body": "Edited test comment body."},
        )
        self.assertEqual(put_res.status_code, 200)
        updated_comment = put_res.json()
        self.assertEqual(updated_comment["id"], comment_id)
        self.assertEqual(updated_comment["body"], "Edited test comment body.")
        self.assertIsNotNone(updated_comment["updated"])

        # 4. Delete comment
        del_res = self.client.delete(f"/api/issues/PROJ-101/comments/{comment_id}")
        self.assertEqual(del_res.status_code, 200)
        self.assertEqual(del_res.json()["status"], "deleted")

        # Verify comment list returned to initial count
        get_res3 = self.client.get("/api/issues/PROJ-101/comments")
        self.assertEqual(len(get_res3.json()), initial_count)

    def test_comments_empty_body_rejected(self) -> None:
        """Verify empty comment body is rejected with 400 Bad Request."""
        res = self.client.post(
            "/api/issues/PROJ-101/comments",
            json={"body": "   "},
        )
        self.assertEqual(res.status_code, 400)

    def test_board_caching_and_refresh(self) -> None:
        """Verify GET /api/board serves cached state and refresh=true refreshes."""
        res1 = self.client.get("/api/board")
        self.assertEqual(res1.status_code, 200)

        # Force refresh via query param
        res2 = self.client.get("/api/board?refresh=true")
        self.assertEqual(res2.status_code, 200)
        self.assertEqual(res1.json()["board_id"], res2.json()["board_id"])

    def test_board_cache_updated_on_mutation(self) -> None:
        """Verify mutations update the cached board issues immediately."""
        self.client.post("/api/test/reset")
        board_before = self.client.get("/api/board").json()
        target_issue = next(i for i in board_before["issues"] if i["key"] == "PROJ-101")
        self.assertNotEqual(target_issue["status"]["category"], "done")

        # Mutate issue
        trans_res = self.client.post(
            "/api/issues/PROJ-101/transition",
            json={"target_category": "done"},
        )
        self.assertEqual(trans_res.status_code, 200)

        # Board served from cache should reflect mutation
        board_after = self.client.get("/api/board").json()
        updated_issue = next(i for i in board_after["issues"] if i["key"] == "PROJ-101")
        self.assertEqual(updated_issue["status"]["category"], "done")

    def test_rank_issue_endpoint(self) -> None:
        """Verify PUT /api/issues/{key}/rank updates issue rank and orders board."""
        res = self.client.put(
            "/api/issues/PROJ-101/rank",
            json={"rank_after_key": "PROJ-98"},
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["key"], "PROJ-101")
        self.assertIsNotNone(data["rank"])

    def test_create_issue_enqueues_rank_before_key_matching_top_issue(self) -> None:
        """Verify POST /api/issues automatically computes rank_before_key from the top issue."""
        import json

        from jira_dashboard.presentation import main as main_module

        # Ensure board is loaded
        board = self.client.get("/api/board").json()
        real_issues = [
            i
            for i in board["issues"]
            if not i["key"].startswith("TEMP-") and "-TEMP-" not in i["key"]
        ]
        real_issues.sort(key=lambda x: (x.get("rank") or "~", x["key"]))
        top_key = real_issues[0]["key"] if real_issues else None

        res = self.client.post(
            "/api/issues",
            json={
                "summary": "Auto ranked issue",
                "issue_type": "task",
                "priority": "medium",
            },
        )
        self.assertEqual(res.status_code, 201)
        created = res.json()

        conn = main_module.storage._get_connection()
        cur = conn.execute(
            "SELECT * FROM sync_outbox "
            "WHERE action_type = 'create_issue' AND (issue_key = ? OR created_issue_key = ?);",
            (created["key"], created["key"]),
        )
        row = cur.fetchone()
        self.assertIsNotNone(row)
        self.assertEqual(row["status"], "completed")
        self.assertEqual(row["created_issue_key"], created["key"])
        payload = json.loads(row["payload_json"])
        if top_key:
            self.assertEqual(payload.get("rank_before_key"), top_key)
        self.assertEqual(payload.get("rank"), created.get("rank"))

    def test_delete_issue_endpoint_success(self) -> None:
        """Verify DELETE /api/issues/{key} removes issue and returns deleted status."""
        # Ensure PROJ-101 exists initially
        board = self.client.get("/api/board").json()
        self.assertTrue(any(i["key"] == "PROJ-101" for i in board["issues"]))

        response = self.client.delete("/api/issues/PROJ-101")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"], "deleted")
        self.assertEqual(data["key"], "PROJ-101")

        # Confirm it is no longer returned in /api/board
        board_after = self.client.get("/api/board").json()
        self.assertFalse(any(i["key"] == "PROJ-101" for i in board_after["issues"]))

    def test_delete_nonexistent_issue_endpoint(self) -> None:
        """Verify DELETE /api/issues/{key} returns 404 for nonexistent issue."""
        response = self.client.delete("/api/issues/NONEXISTENT-999")
        self.assertEqual(response.status_code, 404)

    def test_tests_use_in_memory_database_isolated_from_local_preview(self) -> None:
        """Verify test execution uses :memory: SQLite rather than local preview data/*.sqlite3."""
        from jira_dashboard.presentation import main as main_module

        self.assertEqual(main_module.settings.effective_sqlite_db_path, ":memory:")
        self.assertEqual(main_module.storage.db_path, ":memory:")

    def test_clear_cache_endpoint_purges_backend_caches_and_preserves_account_types(self) -> None:
        """POST /api/cache/clear wipes cached issues (even TMP-), meta, outbox, and user cache."""
        from unittest.mock import patch

        from jira_dashboard.domain.models import (
            IssueType,
            JiraIssue,
            JiraStatus,
            JiraUser,
            Priority,
            StatusCategory,
        )
        from jira_dashboard.presentation import main as main_module

        stale_tmp = JiraIssue(
            id="tmp-1",
            key="TMP-stale-1",
            summary="Stale Alex Lead temp issue",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
            assignee=JiraUser(account_id="usr-2", display_name="Alex Lead"),
            updated_at="2026-10-05T10:00:00Z",
        )
        main_module.storage.upsert_issue(stale_tmp)
        main_module.storage.enqueue_outbox(
            "mut-stale-1", "update_issue", "TMP-stale-1", {"summary": "stale"}
        )
        main_module.storage.set_account_type("Luna", "child")
        self.client.get("/api/board")
        self.assertIsNotNone(main_module._cached_board_response)

        with patch.object(main_module.jira_client, "clear_user_cache", create=True) as mock_clear:
            res = self.client.post("/api/cache/clear")

        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"status": "cleared"})
        mock_clear.assert_called_once()
        self.assertIsNone(main_module._cached_board_response)
        self.assertEqual(main_module._board_cache_timestamp, 0.0)
        self.assertEqual(main_module._cached_issue_state, {})
        self.assertEqual(main_module.storage.get_issues(), [])
        self.assertEqual(main_module.storage.get_pending_outbox(), [])
        self.assertEqual(main_module.storage.get_account_types(), {"luna": "child"})


if __name__ == "__main__":
    unittest.main()
