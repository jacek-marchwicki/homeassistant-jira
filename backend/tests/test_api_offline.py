"""Tests verifying immediate offline API responses and outbox queuing when Jira is offline."""

from __future__ import annotations

import os
import time
import unittest
from typing import Any
from unittest.mock import patch

os.environ.setdefault("JIRA_USE_FAKE", "1")
os.environ.setdefault("SQLITE_DB_PATH", ":memory:")
os.environ.setdefault("HA_OPTIONS_PATH", "/nonexistent/test-options.json")

from fastapi.testclient import TestClient

from jira_dashboard.presentation.main import app, storage


class TestOfflinePresentationApi(unittest.TestCase):
    """Test suite verifying immediate API responses while Jira is offline."""

    def setUp(self) -> None:
        self.client = TestClient(app)
        self.client.post("/api/test/reset")

    def tearDown(self) -> None:
        self.client.post("/api/test/reset")

    def _get_pending_outbox(self, predicate: Any | None = None) -> list[dict[str, Any]]:
        """Read pending outbox, waiting briefly if sync worker transiently leased an item."""
        deadline = time.monotonic() + 1.0
        while True:
            pending = storage.get_pending_outbox()
            if predicate is None:
                if pending or time.monotonic() >= deadline:
                    return pending
            else:
                if any(predicate(p) for p in pending) or time.monotonic() >= deadline:
                    return pending
            time.sleep(0.01)

    def test_transition_succeeds_offline_and_enqueues_outbox(self) -> None:
        """When Jira is offline (503), transitioning an issue must succeed immediately (200)."""
        # Disconnect Jira / simulate Jira failure
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira Unreachable (Offline)",
                "target": "all",
            },
        )

        response = self.client.post(
            "/api/issues/PROJ-101/transition",
            json={"target_category": "done", "target_status": "Done"},
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["key"], "PROJ-101")
        self.assertEqual(data["status"]["category"], "done")

        # Board endpoint must immediately return the updated status
        board_res = self.client.get("/api/board")
        self.assertEqual(board_res.status_code, 200)
        issues = board_res.json()["issues"]
        target = next(i for i in issues if i["key"] == "PROJ-101")
        self.assertEqual(target["status"]["category"], "done")

        # Storage outbox must contain pending outbox action
        pending = self._get_pending_outbox(
            lambda p: p["action_type"] == "transition_issue" and p["issue_key"] == "PROJ-101"
        )
        self.assertTrue(
            any(
                p["action_type"] == "transition_issue" and p["issue_key"] == "PROJ-101"
                for p in pending
            )
        )

    def test_update_single_field_offline(self) -> None:
        """When Jira is offline, single field update must succeed immediately with 200."""
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira Unreachable (Offline)",
                "target": "all",
            },
        )

        orig_issue = self.client.get("/api/board").json()["issues"][0]
        orig_summary = orig_issue["summary"]

        response = self.client.patch(
            f"/api/issues/{orig_issue['key']}",
            json={"assignee_name": "Offline Worker"},
        )
        self.assertEqual(response.status_code, 200)
        updated = response.json()
        self.assertEqual(updated["assignee"]["display_name"], "Offline Worker")
        # Summary must remain untouched
        self.assertEqual(updated["summary"], orig_summary)

        # Pending outbox entry must contain ONLY assignee_name
        pending = self._get_pending_outbox(
            lambda p: p["action_type"] == "update_issue" and p["issue_key"] == orig_issue["key"]
        )
        outbox_entry = next(
            p
            for p in pending
            if p["action_type"] == "update_issue" and p["issue_key"] == orig_issue["key"]
        )
        self.assertIn("assignee_name", outbox_entry["payload"])
        self.assertNotIn("summary", outbox_entry["payload"])

    def test_create_issue_offline(self) -> None:
        """When Jira is offline, creating an issue must succeed immediately with 201."""
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira Unreachable (Offline)",
                "target": "all",
            },
        )

        response = self.client.post(
            "/api/issues",
            json={
                "summary": "Offline Created Task",
                "issue_type": "task",
                "priority": "high",
                "status_category": "todo",
            },
        )
        self.assertEqual(response.status_code, 201)
        created = response.json()
        self.assertEqual(created["summary"], "Offline Created Task")
        self.assertTrue(created["key"].startswith("TEMP-") or created["key"].startswith("PROJ-"))

        # Verify board contains newly created issue
        board = self.client.get("/api/board").json()
        self.assertTrue(any(i["key"] == created["key"] for i in board["issues"]))

    def test_create_issue_offline_with_status_and_assignee_ranks_highest(self) -> None:
        """When offline, creating an issue with custom status and assignee preserves all fields
        and ranks highest."""
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira Unreachable (Offline)",
                "target": "all",
            },
        )

        board_before = self.client.get("/api/board").json()
        ranked_before = [i["rank"] for i in board_before["issues"] if i.get("rank")]
        min_rank_before = min(ranked_before) if ranked_before else None

        response = self.client.post(
            "/api/issues",
            json={
                "summary": "Urgent Offline Task",
                "issue_type": "task",
                "priority": "high",
                "status_category": "todo",
                "status_name": "Ready",
                "status_id": "col-todo",
                "assignee_name": "Jacek Marchwicki",
                "assignee_account_id": "usr-1",
            },
        )
        self.assertEqual(response.status_code, 201)
        created = response.json()
        self.assertEqual(created["summary"], "Urgent Offline Task")
        self.assertEqual(created["status"]["name"], "Ready")
        self.assertEqual(created["status"]["id"], "col-todo")
        self.assertIsNotNone(created["assignee"])
        self.assertEqual(created["assignee"]["display_name"], "Jacek Marchwicki")
        self.assertEqual(created["assignee"]["account_id"], "usr-1")

        if min_rank_before:
            self.assertIsNotNone(created.get("rank"))
            self.assertLess(created["rank"], min_rank_before)

        # Verify board contains newly created issue at index 0 (top rank)
        board_after = self.client.get("/api/board").json()
        self.assertEqual(board_after["issues"][0]["key"], created["key"])

        # Storage outbox must contain all fields in payload
        pending = self._get_pending_outbox(
            lambda p: p["action_type"] == "create_issue" and p["issue_key"] == created["key"]
        )
        outbox_entry = next(
            p
            for p in pending
            if p["action_type"] == "create_issue" and p["issue_key"] == created["key"]
        )
        self.assertEqual(outbox_entry["payload"]["status_name"], "Ready")
        self.assertEqual(outbox_entry["payload"]["status_id"], "col-todo")
        self.assertEqual(outbox_entry["payload"]["assignee_name"], "Jacek Marchwicki")
        self.assertEqual(outbox_entry["payload"]["assignee_account_id"], "usr-1")
        self.assertIsNotNone(outbox_entry["payload"].get("rank"))

    def test_update_assignee_unassign_offline(self) -> None:
        """When offline, setting assignee_name to empty string unassigns the ticket."""
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira Unreachable (Offline)",
                "target": "all",
            },
        )

        response = self.client.patch(
            "/api/issues/PROJ-101",
            json={"assignee_name": ""},
        )
        self.assertEqual(response.status_code, 200)
        updated = response.json()
        self.assertIsNone(updated["assignee"])

        # Check board response
        board = self.client.get("/api/board").json()
        target = next(i for i in board["issues"] if i["key"] == "PROJ-101")
        self.assertIsNone(target["assignee"])

    def test_rank_issue_offline_and_enqueues_outbox(self) -> None:
        """When Jira is offline (503), ranking must succeed immediately and queue outbox."""
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira Offline",
                "target": "all",
            },
        )
        response = self.client.put(
            "/api/issues/PROJ-101/rank",
            json={"rank_after_key": "PROJ-98", "rank": "0|i00003:"},
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["key"], "PROJ-101")
        self.assertEqual(data["rank"], "0|i00003:")

        # Outbox must contain rank_issue
        pending = self._get_pending_outbox(
            lambda p: p["action_type"] == "rank_issue" and p["issue_key"] == "PROJ-101"
        )
        self.assertTrue(
            any(p["action_type"] == "rank_issue" and p["issue_key"] == "PROJ-101" for p in pending)
        )

    def test_create_issue_idempotent_by_client_mutation_id_and_header(self) -> None:
        """Replaying POST /api/issues with same mutation ID or Idempotency-Key returns same key."""
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira Offline",
                "target": "all",
            },
        )

        # 1. Replay via JSON body client_mutation_id
        res1 = self.client.post(
            "/api/issues",
            json={
                "summary": "Idempotent Body Task",
                "issue_type": "task",
                "priority": "medium",
                "status_category": "todo",
                "client_mutation_id": "mut-body-123",
            },
        )
        self.assertEqual(res1.status_code, 201)
        first_issue = res1.json()

        res2 = self.client.post(
            "/api/issues",
            json={
                "summary": "Idempotent Body Task",
                "issue_type": "task",
                "priority": "medium",
                "status_category": "todo",
                "client_mutation_id": "mut-body-123",
            },
        )
        self.assertEqual(res2.status_code, 201)
        second_issue = res2.json()
        self.assertEqual(second_issue["key"], first_issue["key"])

        pending = self._get_pending_outbox(lambda p: p["client_mutation_id"] == "mut-body-123")
        matching_body = [p for p in pending if p["client_mutation_id"] == "mut-body-123"]
        self.assertEqual(len(matching_body), 1)

        # 2. Replay via Idempotency-Key header
        res3 = self.client.post(
            "/api/issues",
            headers={"Idempotency-Key": "mut-hdr-456"},
            json={
                "summary": "Idempotent Header Task",
                "issue_type": "task",
                "priority": "high",
                "status_category": "todo",
            },
        )
        self.assertEqual(res3.status_code, 201)
        hdr_first = res3.json()

        res4 = self.client.post(
            "/api/issues",
            headers={"Idempotency-Key": "mut-hdr-456"},
            json={
                "summary": "Idempotent Header Task",
                "issue_type": "task",
                "priority": "high",
                "status_category": "todo",
            },
        )
        self.assertEqual(res4.status_code, 201)
        self.assertEqual(res4.json()["key"], hdr_first["key"])

        pending_after = self._get_pending_outbox(lambda p: p["client_mutation_id"] == "mut-hdr-456")
        matching_hdr = [p for p in pending_after if p["client_mutation_id"] == "mut-hdr-456"]
        self.assertEqual(len(matching_hdr), 1)

        # 3. After sync drains to Jira, replaying same Idempotency-Key returns real Jira key
        self.client.post(
            "/api/test/simulate-error",
            json={"enable": False},
        )
        self.client.post("/api/test/sync-drain")

        res5 = self.client.post(
            "/api/issues",
            headers={"Idempotency-Key": "mut-hdr-456"},
            json={
                "summary": "Idempotent Header Task",
                "issue_type": "task",
                "priority": "high",
                "status_category": "todo",
            },
        )
        self.assertEqual(res5.status_code, 201)
        synced_issue = res5.json()
        self.assertNotIn("-TEMP-", synced_issue["key"])
        self.assertEqual(len(storage.get_pending_outbox()), 0)

    def test_create_issue_with_unified_temp_key_idempotency_and_alias_resolution(self) -> None:
        """Unified TMP-... temp_key is preserved, never overwritten on create retry, and
        all {key} endpoints resolve TMP-... -> canonical key transparently after sync."""
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira Offline",
                "target": "all",
            },
        )

        temp_key = "TMP-abc123456789"

        # Invalid non-temp temp_key must return 400
        bad_res = self.client.post(
            "/api/issues",
            json={"summary": "Invalid Temp Key", "temp_key": "HOME-999"},
        )
        self.assertEqual(bad_res.status_code, 400)

        # 1. Create issue with client-generated TMP-... key
        create_res = self.client.post(
            "/api/issues",
            json={
                "summary": "Unified Temp Key Task",
                "description": "Initial description",
                "issue_type": "task",
                "priority": "high",
                "status_category": "todo",
                "temp_key": temp_key,
            },
        )
        self.assertEqual(create_res.status_code, 201)
        created = create_res.json()
        self.assertEqual(created["key"], temp_key)
        self.assertEqual(created["summary"], "Unified Temp Key Task")

        # 2. Edit description while still offline (before Jira sync)
        patch_res = self.client.patch(
            f"/api/issues/{temp_key}",
            json={"description": "Edited while offline"},
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertEqual(patch_res.json()["description"], "Edited while offline")

        # 3. Retry POST /api/issues with same temp_key -> create-if-not-exists MUST NOT overwrite
        retry_res = self.client.post(
            "/api/issues",
            json={
                "summary": "Stale Retry Title",
                "description": "Initial description",
                "temp_key": temp_key,
            },
        )
        self.assertEqual(retry_res.status_code, 201)
        retried = retry_res.json()
        self.assertEqual(retried["key"], temp_key)
        self.assertEqual(retried["summary"], "Unified Temp Key Task")
        self.assertEqual(retried["description"], "Edited while offline")

        # Only 1 create_issue outbox entry exists
        pending = self._get_pending_outbox(lambda p: p["action_type"] == "create_issue")
        creates = [p for p in pending if p["action_type"] == "create_issue"]
        self.assertEqual(len(creates), 1)

        # 4. Come back online and drain sync worker
        self.client.post("/api/test/simulate-error", json={"enable": False})
        self.client.post("/api/test/sync-drain")

        # 5. GET /api/issues/TMP-... resolves transparently to canonical key with edited description
        get_res = self.client.get(f"/api/issues/{temp_key}")
        self.assertEqual(get_res.status_code, 200)
        resolved = get_res.json()
        real_key = resolved["key"]
        self.assertNotEqual(real_key, temp_key)
        self.assertFalse(real_key.startswith("TMP-"))
        self.assertEqual(resolved["description"], "Edited while offline")

        # 6. Retry POST /api/issues with same temp_key AFTER Jira sync returns canonical issue
        post_sync_retry = self.client.post(
            "/api/issues",
            json={
                "summary": "Stale Post-Sync Retry",
                "temp_key": temp_key,
            },
        )
        self.assertEqual(post_sync_retry.status_code, 201)
        self.assertEqual(post_sync_retry.json()["key"], real_key)
        self.assertEqual(post_sync_retry.json()["description"], "Edited while offline")

        # 7. PATCH /api/issues/TMP-... resolves to real_key
        post_sync_patch = self.client.patch(
            f"/api/issues/{temp_key}",
            json={"summary": "Updated Via Alias"},
        )
        self.assertEqual(post_sync_patch.status_code, 200)
        self.assertEqual(post_sync_patch.json()["key"], real_key)
        self.assertEqual(post_sync_patch.json()["summary"], "Updated Via Alias")

        # 8. POST /api/issues/TMP-.../transition resolves to real_key
        trans_res = self.client.post(
            f"/api/issues/{temp_key}/transition",
            json={"target_category": "done", "target_status": "Done"},
        )
        self.assertEqual(trans_res.status_code, 200)
        self.assertEqual(trans_res.json()["key"], real_key)
        self.assertEqual(trans_res.json()["status"]["category"], "done")

    def test_delete_unsynced_temp_issue_cancels_outbox_without_jira_error(self) -> None:
        """Deleting an unsynced TMP-... issue removes it locally and cancels pending outbox."""
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira Offline",
                "target": "all",
            },
        )

        temp_key = "TMP-del123456789"
        create_res = self.client.post(
            "/api/issues",
            json={"summary": "Delete Before Sync", "temp_key": temp_key},
        )
        self.assertEqual(create_res.status_code, 201)
        self.assertEqual(create_res.json()["key"], temp_key)

        del_res = self.client.delete(f"/api/issues/{temp_key}")
        self.assertEqual(del_res.status_code, 200)
        self.assertEqual(del_res.json()["key"], temp_key)
        self.assertIsNone(storage.get_issue(temp_key))
        self.assertEqual(
            [p for p in storage.get_pending_outbox() if p["issue_key"] == temp_key],
            [],
        )

    def test_create_issue_online_fast_path_returns_canonical_key_saves_alias_and_is_idempotent(
        self,
    ) -> None:
        """When Jira is online, POST /api/issues creates inline, returns canonical key,
        saves TMP-... alias, and replays idempotently without creating duplicates."""
        temp_key = "TMP-fast123456789"
        res1 = self.client.post(
            "/api/issues",
            json={
                "summary": "Online Fast Path Task",
                "description": "Created directly online",
                "issue_type": "task",
                "priority": "high",
                "status_category": "todo",
                "board_id": "HOME",
                "temp_key": temp_key,
                "client_mutation_id": "mut-online-fast-1",
            },
        )
        self.assertEqual(res1.status_code, 201)
        created = res1.json()
        real_key = created["key"]
        # Returned key must already be canonical (not TMP-/TEMP-)
        self.assertTrue(real_key.startswith("HOME-"))
        self.assertFalse(real_key.startswith("TMP-"))
        self.assertNotIn("-TEMP-", real_key)

        # Alias saved & resolves TMP-... -> HOME-xyz
        self.assertEqual(storage.resolve_issue_key(temp_key), real_key)
        get_alias = self.client.get(f"/api/issues/{temp_key}")
        self.assertEqual(get_alias.status_code, 200)
        self.assertEqual(get_alias.json()["key"], real_key)

        # Outbox item already completed (no pending duplicate work)
        self.assertEqual(storage.get_pending_outbox(), [])
        outbox_rec = storage.get_outbox_by_mutation_id("mut-online-fast-1")
        self.assertIsNotNone(outbox_rec)
        self.assertEqual(outbox_rec["status"], "completed")
        self.assertEqual(outbox_rec["created_issue_key"], real_key)

        # Idempotent retry returns exact same canonical key without creating a second Jira issue
        jira_before = self.client.get("/api/test/jira/issues").json()
        res2 = self.client.post(
            "/api/issues",
            json={
                "summary": "Online Fast Path Task",
                "board_id": "HOME",
                "temp_key": temp_key,
                "client_mutation_id": "mut-online-fast-1",
            },
        )
        self.assertEqual(res2.status_code, 201)
        self.assertEqual(res2.json()["key"], real_key)
        jira_after = self.client.get("/api/test/jira/issues").json()
        self.assertEqual(len(jira_after), len(jira_before))

    def test_create_issue_non_transient_4xx_cleans_up_temp_issue_and_returns_error(self) -> None:
        """Non-transient 400 rejection from Jira must return 400 and clean up local temp issue."""
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 400,
                "message": "Invalid issue field value",
                "target": "all",
            },
        )
        temp_key = "TMP-bad400123456"
        res = self.client.post(
            "/api/issues",
            json={
                "summary": "Rejected Task",
                "temp_key": temp_key,
            },
        )
        self.assertEqual(res.status_code, 400)
        self.assertIsNone(storage.get_issue(temp_key))
        self.assertEqual(storage.get_pending_outbox(), [])

    def test_create_issue_fast_path_persists_created_issue_key_before_post_create_writes(
        self,
    ) -> None:
        """Inline fast-path must record created_issue_key on the outbox before upsert/delete."""
        recorded_calls: list[tuple[str, str | None]] = []
        orig_update = storage.update_outbox_status
        orig_upsert = storage.upsert_issue

        def spy_update(outbox_id: int, status: str, **kwargs):
            recorded_calls.append((f"outbox:{status}", kwargs.get("created_issue_key")))
            return orig_update(outbox_id, status, **kwargs)

        def spy_upsert(issue):
            recorded_calls.append(("upsert", issue.key))
            return orig_upsert(issue)

        temp_key = "TMP-order1234567"
        with (
            patch.object(storage, "update_outbox_status", side_effect=spy_update),
            patch.object(storage, "upsert_issue", side_effect=spy_upsert),
        ):
            res = self.client.post(
                "/api/issues",
                json={
                    "summary": "Ordering Check Task",
                    "board_id": "HOME",
                    "temp_key": temp_key,
                    "client_mutation_id": "mut-order-check",
                },
            )

        self.assertEqual(res.status_code, 201)
        real_key = res.json()["key"]
        in_progress_idx = recorded_calls.index(("outbox:in_progress", real_key))
        real_upsert_idx = recorded_calls.index(("upsert", real_key))
        self.assertLess(in_progress_idx, real_upsert_idx)

    def test_create_issue_ambiguous_read_timeout_suppresses_retry_and_returns_504(self) -> None:
        """Ambiguous post-send ReadTimeout/504 must return 504 and NOT re-queue create_issue."""
        import httpx

        from jira_dashboard.adapters.jira_client import JiraAPIError
        from jira_dashboard.presentation import main as main_module

        async def raise_read_timeout(*args, **kwargs):
            cause = httpx.ReadTimeout("timed out reading Jira response")
            raise JiraAPIError("Timeout", status_code=504) from cause

        temp_key = "TMP-timeout12345"
        with patch.object(main_module.jira_client, "create_issue", side_effect=raise_read_timeout):
            res = self.client.post(
                "/api/issues",
                json={
                    "summary": "Timeout Task",
                    "temp_key": temp_key,
                    "client_mutation_id": "mut-timeout-504",
                },
            )

        self.assertEqual(res.status_code, 504)
        self.assertIsNone(storage.get_issue(temp_key))
        self.assertEqual(storage.get_pending_outbox(), [])
        rec = storage.get_outbox_by_mutation_id("mut-timeout-504")
        self.assertIsNotNone(rec)
        self.assertEqual(rec["status"], "failed")

    def test_replay_failed_create_mutation_returns_409_instead_of_phantom_201(self) -> None:
        """Replaying a failed client_mutation_id must return 409, not a phantom 201 TMP- card."""
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 400,
                "message": "Invalid field value",
                "target": "all",
            },
        )
        temp_key = "TMP-failrep12345"
        mutation_id = "mut-fail-replay-1"
        res1 = self.client.post(
            "/api/issues",
            json={
                "summary": "Will Fail First",
                "temp_key": temp_key,
                "client_mutation_id": mutation_id,
            },
        )
        self.assertEqual(res1.status_code, 400)
        self.assertIsNone(storage.get_issue(temp_key))

        # Disable simulated error and replay the exact same failed mutation_id
        self.client.post("/api/test/simulate-error", json={"enable": False, "target": "all"})
        jira_before = self.client.get("/api/test/jira/issues").json()

        res2 = self.client.post(
            "/api/issues",
            json={
                "summary": "Will Fail First",
                "temp_key": temp_key,
                "client_mutation_id": mutation_id,
            },
        )
        self.assertEqual(res2.status_code, 409)
        self.assertIn("Invalid field value", res2.json()["detail"])
        self.assertIsNone(storage.get_issue(temp_key))
        jira_after = self.client.get("/api/test/jira/issues").json()
        self.assertEqual(len(jira_after), len(jira_before))

    def test_replay_deleted_before_sync_create_mutation_returns_409(self) -> None:
        """Replaying a create mutation for a temp task deleted before Jira sync must return 409."""
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira temporarily offline",
                "target": "all",
            },
        )
        temp_key = "TMP-delrep123456"
        mutation_id = "mut-del-replay-1"
        res1 = self.client.post(
            "/api/issues",
            json={
                "summary": "Delete Before Sync",
                "temp_key": temp_key,
                "client_mutation_id": mutation_id,
            },
        )
        self.assertEqual(res1.status_code, 201)
        self.assertEqual(res1.json()["key"], temp_key)

        del_res = self.client.delete(f"/api/issues/{temp_key}")
        self.assertEqual(del_res.status_code, 200)
        self.assertIsNone(storage.get_issue(temp_key))

        # Re-enable Jira and replay the old mutation_id -> must NOT resurrect phantom TMP- task
        self.client.post("/api/test/simulate-error", json={"enable": False, "target": "all"})
        jira_before = self.client.get("/api/test/jira/issues").json()

        res2 = self.client.post(
            "/api/issues",
            json={
                "summary": "Delete Before Sync",
                "temp_key": temp_key,
                "client_mutation_id": mutation_id,
            },
        )
        self.assertEqual(res2.status_code, 409)
        self.assertIsNone(storage.get_issue(temp_key))
        jira_after = self.client.get("/api/test/jira/issues").json()
        self.assertEqual(len(jira_after), len(jira_before))

    def test_in_flight_edit_during_inline_create_survives_and_syncs_to_canonical_issue(
        self,
    ) -> None:
        """Editing a TMP- issue while inline create_issue is awaiting Jira must not fail."""
        import asyncio

        from jira_dashboard.presentation import main as main_module

        async def _run() -> None:
            entered_create = asyncio.Event()
            allow_finish = asyncio.Event()
            orig_create = main_module.jira_client.create_issue

            async def slow_create(*args: Any, **kwargs: Any):
                entered_create.set()
                await allow_finish.wait()
                return await orig_create(*args, **kwargs)

            temp_key = "TMP-race12345678"
            with patch.object(main_module.jira_client, "create_issue", side_effect=slow_create):
                create_task = asyncio.create_task(
                    main_module.create_issue(
                        main_module.IssueCreateRequest(
                            summary="Mid-flight Task",
                            description="Initial description",
                            board_id="HOME",
                            temp_key=temp_key,
                            client_mutation_id="mut-race-create",
                        ),
                        idempotency_key=None,
                    )
                )
                await asyncio.wait_for(entered_create.wait(), timeout=2.0)

                # While create_issue is mid-flight, edit TMP- and run sync_worker.drain_once()
                await main_module.update_issue(
                    temp_key,
                    main_module.IssueUpdateRequest(description="Edited while creating"),
                )
                drained_mid = await main_module.sync_worker.drain_once()
                self.assertEqual(drained_mid, 0)

                # Verify the follow-up update is still pending (NOT permanently failed)
                pending = storage.get_pending_outbox()
                self.assertEqual(len(pending), 1)
                self.assertEqual(pending[0]["action_type"], "update_issue")
                self.assertEqual(pending[0]["issue_key"], temp_key)

                # Let inline create complete, then drain remapped follow-up
                allow_finish.set()
                real_issue = await asyncio.wait_for(create_task, timeout=2.0)
                await main_module.sync_worker.drain_once()

            self.assertTrue(real_issue.key.startswith("HOME-"))
            final_jira = await main_module.jira_client.get_issue(real_issue.key)
            self.assertIsNotNone(final_jira)
            self.assertEqual(final_jira.description, "Edited while creating")
            self.assertEqual(storage.get_pending_outbox(), [])

        asyncio.run(_run())

    def test_category_only_transition_enqueues_null_target_status_and_clean_local_name(
        self,
    ) -> None:
        """Category-only transition must NOT synthesize target_status into sync_outbox."""
        # Keep Jira offline so outbox item remains pending for inspection
        self.client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira offline",
                "target": "all",
            },
        )

        res_prog = self.client.post(
            "/api/issues/PROJ-101/transition",
            json={"target_category": "inprogress"},
        )
        self.assertEqual(res_prog.status_code, 200)
        self.assertEqual(res_prog.json()["status"]["category"], "inprogress")
        self.assertEqual(res_prog.json()["status"]["name"], "In Progress")

        res_todo = self.client.post(
            "/api/issues/PROJ-101/transition",
            json={"target_category": "todo"},
        )
        self.assertEqual(res_todo.status_code, 200)
        self.assertEqual(res_todo.json()["status"]["category"], "todo")
        self.assertNotEqual(res_todo.json()["status"]["name"], "Todo")

        pending = self._get_pending_outbox(lambda x: x["action_type"] == "transition_issue")
        by_cat = {item["payload"]["target_category"]: item for item in pending}
        self.assertIn("inprogress", by_cat)
        self.assertIn("todo", by_cat)
        self.assertIsNone(by_cat["inprogress"]["payload"]["target_status"])
        self.assertIsNone(by_cat["todo"]["payload"]["target_status"])


if __name__ == "__main__":
    unittest.main()
