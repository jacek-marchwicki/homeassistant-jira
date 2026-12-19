"""Compliance test suite ensuring all StorageProtocol implementations behave identically."""

from __future__ import annotations

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from jira_dashboard.adapters.storage import SQLiteStorage
from jira_dashboard.adapters.storage_protocol import StorageProtocol
from jira_dashboard.domain.models import (
    BoardColumn,
    IssueType,
    JiraIssue,
    JiraStatus,
    JiraUser,
    Priority,
)


class BaseStorageComplianceTest:
    """Contract tests that must pass for any StorageProtocol implementation."""

    def create_storage(self) -> StorageProtocol:
        raise NotImplementedError

    def _sample_issue(self, key: str = "PROJ-101", summary: str = "Test Task") -> JiraIssue:
        return JiraIssue(
            id=key.replace("PROJ-", ""),
            key=key,
            summary=summary,
            status=JiraStatus(id="1", name="To Do", category="todo"),
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            assignee=JiraUser(account_id="u1", display_name="Alice", avatar_url=""),
            description="Sample description",
            rank="0|i00001:",
            updated_at="2026-10-25T12:00:00.000Z",
        )

    def test_board_meta_roundtrip(self) -> None:
        storage = self.create_storage()
        columns = [
            BoardColumn(id="col-1", name="To Do", category="todo", status_ids=["1"]),
            BoardColumn(id="col-2", name="Done", category="done", status_ids=["3"]),
        ]
        storage.save_board_meta(
            board_id="board-42",
            board_name="Sprint Board",
            sprint_name="Sprint 1",
            jira_url="https://jira.example.com",
            columns=columns,
        )

        meta = storage.get_board_meta("board-42")
        assert meta is not None
        assert meta["board_id"] == "board-42"
        assert meta["board_name"] == "Sprint Board"
        assert meta["sprint_name"] == "Sprint 1"
        assert meta["jira_url"] == "https://jira.example.com"
        assert meta.get("last_synced_at") is not None
        assert isinstance(meta["last_synced_at"], (int, float))
        assert len(meta["columns"]) == 2
        assert meta["columns"][0].name == "To Do"
        assert meta["columns"][1].name == "Done"

    def test_issues_crud_and_filtering(self) -> None:
        storage = self.create_storage()
        issue1 = self._sample_issue("PROJ-1", "First")
        issue2 = JiraIssue(
            id="2",
            key="PROJ-2",
            summary="Second",
            status=JiraStatus(id="3", name="Done", category="done"),
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            assignee=JiraUser(account_id="u2", display_name="Bob", avatar_url=""),
            description="",
            rank="0|i00002:",
            updated_at="2026-10-25T12:05:00.000Z",
        )

        storage.save_issues([issue1, issue2])

        # Get all
        all_issues = storage.get_issues()
        assert len(all_issues) == 2
        keys = {i.key for i in all_issues}
        assert keys == {"PROJ-1", "PROJ-2"}

        # Single get
        retrieved = storage.get_issue("PROJ-1")
        assert retrieved is not None
        assert retrieved.summary == "First"
        assert storage.get_issue("NONEXISTENT") is None

        # Upsert: update existing
        updated_issue1 = issue1.model_copy(update={"summary": "Updated First"})
        storage.upsert_issue(updated_issue1)
        assert storage.get_issue("PROJ-1").summary == "Updated First"

        # Delete issue
        storage.delete_issue("PROJ-1")
        assert storage.get_issue("PROJ-1") is None
        assert len(storage.get_issues()) == 1

        # Replace all issues
        storage.replace_all_issues([issue1])
        refreshed = storage.get_issues()
        assert len(refreshed) == 1
        assert refreshed[0].key == "PROJ-1"

    def test_outbox_fifo_and_status(self) -> None:
        storage = self.create_storage()
        id1 = storage.enqueue_outbox("mut-1", "transition_issue", "PROJ-1", {"status_id": "3"})
        id2 = storage.enqueue_outbox("mut-2", "update_issue", "PROJ-2", {"summary": "New Title"})

        pending = storage.get_pending_outbox()
        assert len(pending) == 2
        assert pending[0]["id"] == id1
        assert pending[0]["issue_key"] == "PROJ-1"
        assert pending[1]["id"] == id2
        assert pending[1]["issue_key"] == "PROJ-2"

        # Update status
        storage.update_outbox_status(id1, "sent")
        pending_after = storage.get_pending_outbox()
        assert len(pending_after) == 1
        assert pending_after[0]["id"] == id2

        storage.update_outbox_status(
            id2, "failed", error_message="Network error", increment_retry=True
        )
        item2 = storage.get_outbox_item(id2)
        assert item2 is not None
        assert item2["status"] == "failed"
        assert item2["error_message"] == "Network error"
        assert item2["retry_count"] >= 1

        # Clear outbox
        storage.clear_outbox()
        assert len(storage.get_pending_outbox()) == 0
        assert storage.get_outbox_item(id2) is None

    def test_daily_generation_quota(self) -> None:
        storage = self.create_storage()
        today = "2026-10-25"
        tomorrow = "2026-10-26"

        assert storage.get_daily_generation_count(today) == 0
        new_cnt1 = storage.increment_daily_generation_count(today)
        assert new_cnt1 == 1
        new_cnt2 = storage.increment_daily_generation_count(today)
        assert new_cnt2 == 2
        assert storage.get_daily_generation_count(today) == 2

        # Tomorrow is a fresh 0 count
        assert storage.get_daily_generation_count(tomorrow) == 0

    def test_background_image_metadata_and_pruning(self) -> None:
        storage = self.create_storage()
        h1 = "hash-1"
        h2 = "hash-2"

        storage.save_background_image(h1, "/data/cache/h1.webp", 1024, issue_key="PROJ-1")
        storage.save_background_image(h2, "/data/cache/h2.webp", 2048, issue_key="PROJ-2")

        rec1 = storage.get_background_image(h1)
        assert rec1 is not None
        assert rec1["content_hash"] == h1
        assert rec1["byte_size"] == 1024
        assert rec1["file_path"] == "/data/cache/h1.webp"

        # Check last background hash for issue
        assert storage.get_issue_last_background_hash("PROJ-1") == h1
        assert storage.get_issue_last_background_hash("PROJ-999") is None

        # Touch last accessed
        storage.touch_background_image(h1)

        # Prune with retention_seconds: with retention=0 or high value
        deleted = storage.prune_expired_background_images(retention_seconds=86400)
        assert isinstance(deleted, list)

    def test_oauth_codes_and_tokens(self) -> None:
        storage = self.create_storage()

        # OAuth code lifecycle (single-use constraint)
        code = "secret-auth-code-123"
        storage.save_oauth_code(
            code=code,
            email="user@example.com",
            client_id="gemini-client",
            redirect_uri="https://oauth.google.com/callback",
            code_challenge="challenge-abc",
            code_challenge_method="S256",
            ttl_seconds=300,
        )

        consumed = storage.consume_oauth_code(code)
        assert consumed is not None
        assert consumed["client_id"] == "gemini-client"
        assert consumed["email"] == "user@example.com"
        assert consumed["code_challenge"] == "challenge-abc"

        # Must be single use: second consumption returns None
        assert storage.consume_oauth_code(code) is None

        # Refresh token lifecycle
        r_token = "refresh-tok-xyz"
        storage.save_refresh_token(
            token=r_token,
            email="user@example.com",
            client_id="gemini-client",
            ttl_seconds=2592000,
        )

        got_token = storage.get_refresh_token(r_token)
        assert got_token is not None
        assert got_token["email"] == "user@example.com"

        storage.revoke_refresh_token(r_token)
        assert storage.get_refresh_token(r_token) is None

    def test_account_types(self) -> None:
        storage = self.create_storage()
        assert storage.get_account_types() == {}

        storage.set_account_type("Alice", "child")
        types = storage.get_account_types()
        assert types == {"alice": "child"}

        # Setting to 'parent' removes child classification
        storage.set_account_type("Alice", "parent")
        assert storage.get_account_types() == {}

        storage.set_account_type("Bob", "child")
        assert storage.get_account_types() == {"bob": "child"}
        storage.clear_account_types()
        assert storage.get_account_types() == {}

    def test_claim_next_pending_outbox_is_atomic_and_fifo(self) -> None:
        storage = self.create_storage()
        id1 = storage.enqueue_outbox("mut-claim-1", "create_issue", "TEMP-1", {"summary": "First"})
        id2 = storage.enqueue_outbox(
            "mut-claim-2", "transition_issue", "PROJ-2", {"target_category": "done"}
        )

        claimed1 = storage.claim_next_pending_outbox(worker_id="worker-a")
        assert claimed1 is not None
        assert claimed1["id"] == id1
        assert claimed1["status"] == "in_progress"
        assert claimed1.get("worker_id") == "worker-a"
        assert claimed1.get("claimed_at") is not None

        # Second claim must NOT return id1 again; must return id2
        claimed2 = storage.claim_next_pending_outbox(worker_id="worker-b")
        assert claimed2 is not None
        assert claimed2["id"] == id2
        assert claimed2["status"] == "in_progress"
        assert claimed2.get("worker_id") == "worker-b"

        # Third claim returns None because both items are actively leased
        assert storage.claim_next_pending_outbox(worker_id="worker-c") is None

    def test_claim_next_pending_outbox_stale_lease_safety(self) -> None:
        storage = self.create_storage()
        # Non-create action can be safely reclaimed when lease expires
        id_trans = storage.enqueue_outbox(
            "mut-stale-trans", "transition_issue", "PROJ-10", {"target_category": "done"}
        )
        claimed = storage.claim_next_pending_outbox(worker_id="worker-a", lease_seconds=60.0)
        assert claimed is not None
        assert claimed["id"] == id_trans

        # With lease_seconds=0, stale transition_issue IS reclaimable
        reclaimed = storage.claim_next_pending_outbox(worker_id="worker-b", lease_seconds=-1.0)
        assert reclaimed is not None
        assert reclaimed["id"] == id_trans
        assert reclaimed.get("worker_id") == "worker-b"

        storage.update_outbox_status(id_trans, "completed")

        # create_issue WITHOUT created_issue_key must NOT be blindly reclaimed
        id_create = storage.enqueue_outbox(
            "mut-stale-create", "create_issue", "TEMP-10", {"summary": "Never duplicate"}
        )
        claimed_create = storage.claim_next_pending_outbox(worker_id="worker-a", lease_seconds=60.0)
        assert claimed_create is not None
        assert claimed_create["id"] == id_create

        assert storage.claim_next_pending_outbox(worker_id="worker-b", lease_seconds=-1.0) is None

        # Once created_issue_key is recorded, stale create_issue CAN be safely reclaimed to finalize
        storage.update_outbox_status(id_create, "in_progress", created_issue_key="PROJ-555")
        reclaimed_create = storage.claim_next_pending_outbox(
            worker_id="worker-b", lease_seconds=-1.0
        )
        assert reclaimed_create is not None
        assert reclaimed_create["id"] == id_create
        assert reclaimed_create.get("created_issue_key") == "PROJ-555"

    def test_enqueue_outbox_idempotent_by_mutation_id(self) -> None:
        storage = self.create_storage()
        id1 = storage.enqueue_outbox(
            "mut-idem-1", "create_issue", "TEMP-1", {"summary": "Idempotent task"}
        )
        id2 = storage.enqueue_outbox(
            "mut-idem-1", "create_issue", "TEMP-2", {"summary": "Duplicate replay"}
        )
        assert id1 == id2

        pending = storage.get_pending_outbox()
        assert len(pending) == 1
        assert pending[0]["id"] == id1
        assert pending[0]["issue_key"] == "TEMP-1"

        found = storage.get_outbox_by_mutation_id("mut-idem-1")
        assert found is not None
        assert found["id"] == id1
        assert found["client_mutation_id"] == "mut-idem-1"
        assert storage.get_outbox_by_mutation_id("nonexistent-mut") is None

    def test_recurrence_clone_claim_record_and_release(self) -> None:
        storage = self.create_storage()

        # First caller wins claim
        assert storage.claim_recurrence_clone("HOME-100") is True
        # Second caller is rejected
        assert storage.claim_recurrence_clone("HOME-100") is False

        # Releasing an unrecorded claim (before Jira create succeeded) allows retry
        storage.release_recurrence_clone("HOME-100")
        assert storage.claim_recurrence_clone("HOME-100") is True

        # Recording a completed clone makes the claim permanent
        storage.record_recurrence_clone("HOME-100", "HOME-101")
        assert storage.claim_recurrence_clone("HOME-100") is False

        # Releasing after recording must NOT delete the permanent record
        storage.release_recurrence_clone("HOME-100")
        assert storage.claim_recurrence_clone("HOME-100") is False

        # Different source key is independent
        assert storage.claim_recurrence_clone("HOME-200") is True

    def test_issue_aliases_resolve_get_issue_and_survive_replace_all(self) -> None:
        storage = self.create_storage()
        canonical = self._sample_issue("HOME-1234", "Canonical Task")
        storage.upsert_issue(canonical)

        # Direct alias + multi-hop alias + self-alias no-op
        storage.save_issue_alias("TMP-a8f3k29d1c4e", "HOME-1234")
        storage.save_issue_alias("TMP-legacy-1", "TMP-a8f3k29d1c4e")
        storage.save_issue_alias("HOME-1234", "HOME-1234")  # no-op

        assert storage.resolve_issue_key("HOME-1234") == "HOME-1234"
        assert storage.resolve_issue_key("TMP-a8f3k29d1c4e") == "HOME-1234"
        assert storage.resolve_issue_key("TMP-legacy-1") == "HOME-1234"
        assert storage.resolve_issue_key("UNKNOWN-1") == "UNKNOWN-1"

        # get_issue transparently resolves aliases
        resolved_issue = storage.get_issue("TMP-a8f3k29d1c4e")
        assert resolved_issue is not None
        assert resolved_issue.key == "HOME-1234"
        assert resolved_issue.summary == "Canonical Task"

        multi_hop_issue = storage.get_issue("TMP-legacy-1")
        assert multi_hop_issue is not None
        assert multi_hop_issue.key == "HOME-1234"

        # Cycle safety: never infinite loop
        storage.save_issue_alias("CYCLE-A", "CYCLE-B")
        storage.save_issue_alias("CYCLE-B", "CYCLE-A")
        resolved_cycle = storage.resolve_issue_key("CYCLE-A")
        assert resolved_cycle in ("CYCLE-A", "CYCLE-B")

        # Aliases MUST survive replace_all_issues()
        refreshed_canonical = canonical.model_copy(update={"summary": "Refreshed From Jira"})
        storage.replace_all_issues([refreshed_canonical])
        assert storage.resolve_issue_key("TMP-a8f3k29d1c4e") == "HOME-1234"
        after_replace = storage.get_issue("TMP-a8f3k29d1c4e")
        assert after_replace is not None
        assert after_replace.summary == "Refreshed From Jira"

    def test_prune_expired_issue_aliases(self) -> None:
        import time as _time
        from unittest.mock import patch

        storage = self.create_storage()
        now = _time.time()

        # Save an old alias (10 days ago) and a recent alias (now)
        with patch("time.time", return_value=now - 10 * 86400):
            storage.save_issue_alias("TMP-old-alias", "HOME-100")
        with patch("time.time", return_value=now):
            storage.save_issue_alias("TMP-fresh-alias", "HOME-200")
            deleted_count = storage.prune_expired_issue_aliases(retention_seconds=7 * 86400)

        assert deleted_count == 1
        assert storage.resolve_issue_key("TMP-old-alias") == "TMP-old-alias"
        assert storage.resolve_issue_key("TMP-fresh-alias") == "HOME-200"

    def test_remap_outbox_issue_key_remaps_pending_followups_only(self) -> None:
        storage = self.create_storage()

        # Enqueue create_issue (must NOT be remapped), pending follow-ups (MUST be remapped),
        # and an unrelated issue (must NOT be remapped)
        create_id = storage.enqueue_outbox(
            "mut-remap-create",
            "create_issue",
            "TMP-abc123456789",
            {"summary": "Created"},
            base_updated_at=None,
        )
        update_id = storage.enqueue_outbox(
            "mut-remap-update",
            "update_issue",
            "TMP-abc123456789",
            {"description": "Added offline"},
            base_updated_at="2026-10-01T10:00:00Z",
        )
        trans_id = storage.enqueue_outbox(
            "mut-remap-trans",
            "transition_issue",
            "TMP-abc123456789",
            {"target_category": "inprogress"},
            base_updated_at="2026-10-01T10:01:00Z",
        )
        other_id = storage.enqueue_outbox(
            "mut-remap-other",
            "update_issue",
            "HOME-999",
            {"summary": "Other"},
            base_updated_at="2026-10-01T10:02:00Z",
        )

        remapped = storage.remap_outbox_issue_key("TMP-abc123456789", "HOME-555")
        assert remapped == 2

        create_item = storage.get_outbox_item(create_id)
        assert create_item is not None
        assert create_item["issue_key"] == "TMP-abc123456789"

        update_item = storage.get_outbox_item(update_id)
        assert update_item is not None
        assert update_item["issue_key"] == "HOME-555"
        assert update_item["base_updated_at"] is None

        trans_item = storage.get_outbox_item(trans_id)
        assert trans_item is not None
        assert trans_item["issue_key"] == "HOME-555"
        assert trans_item["base_updated_at"] is None

        other_item = storage.get_outbox_item(other_id)
        assert other_item is not None
        assert other_item["issue_key"] == "HOME-999"
        assert other_item["base_updated_at"] == "2026-10-01T10:02:00Z"

    def test_claim_next_pending_outbox_skips_followup_while_create_in_progress(self) -> None:
        storage = self.create_storage()
        create_id = storage.enqueue_outbox(
            "mut-active-create",
            "create_issue",
            "TMP-inflight1234",
            {"summary": "In Flight"},
            initial_status="in_progress",
            worker_id="http-create-1",
        )
        followup_id = storage.enqueue_outbox(
            "mut-followup-edit",
            "update_issue",
            "TMP-inflight1234",
            {"description": "Edited while creating"},
        )
        unrelated_id = storage.enqueue_outbox(
            "mut-unrelated-edit",
            "update_issue",
            "HOME-777",
            {"description": "Unrelated"},
        )

        assert storage.has_active_create_outbox("TMP-inflight1234") is True
        assert storage.has_active_create_outbox("HOME-777") is False

        # Must skip follow-up on TMP-inflight1234 and claim unrelated HOME-777 instead
        claimed_first = storage.claim_next_pending_outbox(worker_id="worker-1")
        assert claimed_first is not None
        assert claimed_first["id"] == unrelated_id
        assert claimed_first["issue_key"] == "HOME-777"

        # Next claim must return None while TMP-inflight1234 create_issue is still in_progress
        assert storage.claim_next_pending_outbox(worker_id="worker-1") is None
        followup = storage.get_outbox_item(followup_id)
        assert followup is not None
        assert followup["status"] == "pending"

        # Complete create_issue and remap -> follow-up becomes claimable
        storage.remap_outbox_issue_key("TMP-inflight1234", "HOME-888")
        storage.update_outbox_status(create_id, "completed", created_issue_key="HOME-888")
        assert storage.has_active_create_outbox("TMP-inflight1234") is False

        claimed_second = storage.claim_next_pending_outbox(worker_id="worker-1")
        assert claimed_second is not None
        assert claimed_second["id"] == followup_id
        assert claimed_second["issue_key"] == "HOME-888"

    def test_clear_board_cache_clears_cached_data_and_preserves_settings(self) -> None:
        """clear_board_cache clears cached board/issues/outbox while keeping account types."""
        storage = self.create_storage()
        storage.save_board_meta(
            board_id="HOME",
            board_name="HOME Board",
            sprint_name="Sprint",
            jira_url="https://example.atlassian.net",
            columns=[BoardColumn(id="col-1", name="To Do", category="todo", status_ids=["1"])],
        )
        storage.save_issues(
            [
                JiraIssue(
                    id="1",
                    key="HOME-1",
                    summary="Cached issue",
                    issue_type=IssueType.TASK,
                    priority=Priority.MEDIUM,
                    status=JiraStatus(id="1", name="To Do", category="todo"),
                    updated_at="2026-10-25T12:00:00Z",
                ),
                JiraIssue(
                    id="tmp",
                    key="TMP-999",
                    summary="Pending temp issue",
                    issue_type=IssueType.TASK,
                    priority=Priority.MEDIUM,
                    status=JiraStatus(id="1", name="To Do", category="todo"),
                    updated_at="2026-10-25T12:00:00Z",
                ),
            ]
        )
        storage.enqueue_outbox("mut-cache-1", "update_issue", "HOME-1", {"summary": "Stale"})
        storage.save_issue_alias("TMP-999", "HOME-1")
        storage.set_account_type("Luna", "child")

        storage.clear_board_cache()

        assert storage.get_board_meta("HOME") is None
        assert storage.get_issues() == []
        assert storage.get_pending_outbox() == []
        assert storage.resolve_issue_key("TMP-999") == "TMP-999"
        assert storage.get_account_types() == {"luna": "child"}


class TestSQLiteStorage(BaseStorageComplianceTest, unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = TemporaryDirectory()
        self.db_path = Path(self.temp_dir.name) / "test.sqlite3"
        self.storage = SQLiteStorage(self.db_path)
        self.storage.init_db()

    def tearDown(self) -> None:
        self.storage.close()
        self.temp_dir.cleanup()

    def create_storage(self) -> StorageProtocol:
        return self.storage


class TestFirestoreStorage(BaseStorageComplianceTest, unittest.TestCase):
    def setUp(self) -> None:
        import sys

        tests_dir = Path(__file__).resolve().parent
        if str(tests_dir) not in sys.path:
            sys.path.insert(0, str(tests_dir))

        from mocks.fake_firestore import FakeFirestoreClient

        from jira_dashboard.adapters.firestore_storage import FirestoreStorage

        self.client = FakeFirestoreClient()
        self.storage = FirestoreStorage(client=self.client)
        self.storage.init_db()

    def tearDown(self) -> None:
        self.storage.close()

    def create_storage(self) -> StorageProtocol:
        return self.storage


class TestFirestoreReplaceAllIssuesOptimization(unittest.TestCase):
    """Verify FirestoreStorage.replace_all_issues diffing, temp preservation, and WriteBatch."""

    def _make_issue(self, key: str, summary: str = "Task") -> JiraIssue:
        return JiraIssue(
            id=key.split("-")[-1],
            key=key,
            summary=summary,
            status=JiraStatus(id="1", name="To Do", category="todo"),
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            description="desc",
            rank="0|i00001:",
            updated_at="2026-10-25T12:00:00.000Z",
        )

    def _create_instrumented_firestore(self):
        import sys

        tests_dir = Path(__file__).resolve().parent
        if str(tests_dir) not in sys.path:
            sys.path.insert(0, str(tests_dir))

        from mocks.fake_firestore import FakeFirestoreClient

        from jira_dashboard.adapters.firestore_storage import FirestoreStorage

        class BatchTrackingBatch:
            def __init__(self, parent: BatchTrackingClient) -> None:
                self._parent = parent
                self._ops: list[tuple[str, object, object]] = []

            def set(self, doc_ref: object, data: dict, merge: bool = False) -> None:
                self._ops.append(("set", doc_ref, (data, merge)))

            def delete(self, doc_ref: object) -> None:
                self._ops.append(("delete", doc_ref, None))

            def commit(self) -> None:
                self._parent.batch_commits.append(len(self._ops))
                for op_type, doc_ref, payload in self._ops:
                    if op_type == "set":
                        data, merge = payload  # type: ignore[misc]
                        doc_ref.set(data, merge=merge)  # type: ignore[attr-defined]
                        self._parent.sets += 1
                    else:
                        doc_ref.delete()  # type: ignore[attr-defined]
                        self._parent.deletes += 1

        class BatchTrackingClient(FakeFirestoreClient):
            def __init__(self) -> None:
                super().__init__()
                self.batch_commits: list[int] = []
                self.sets = 0
                self.deletes = 0

            def batch(self) -> BatchTrackingBatch:
                return BatchTrackingBatch(self)

        client = BatchTrackingClient()
        storage = FirestoreStorage(client=client)
        storage.init_db()
        return client, storage

    def test_replace_all_issues_zero_writes_when_unchanged_and_minimal_diff(self) -> None:
        client, storage = self._create_instrumented_firestore()
        i1 = self._make_issue("HOME-1", "First")
        i2 = self._make_issue("HOME-2", "Second")
        i3 = self._make_issue("HOME-3", "Third")

        storage.save_issues([i1, i2, i3])
        assert client.batch_commits == [3]
        assert client.sets == 3

        # Reset counters and replace with exact same issues -> 0 writes, 0 deletes, 0 batch commits
        client.batch_commits.clear()
        client.sets = 0
        client.deletes = 0

        storage.replace_all_issues([i1, i2, i3])
        assert client.batch_commits == []
        assert client.sets == 0
        assert client.deletes == 0

        # Change only i2, remove i3, add i4 -> 1 delete (i3), 2 sets (i2, i4)
        i2_mod = i2.model_copy(update={"summary": "Second Updated"})
        i4 = self._make_issue("HOME-4", "Fourth")
        storage.replace_all_issues([i1, i2_mod, i4])
        assert client.deletes == 1
        assert client.sets == 2
        assert client.batch_commits == [3]

        keys = {i.key for i in storage.get_issues()}
        assert keys == {"HOME-1", "HOME-2", "HOME-4"}
        assert storage.get_issue("HOME-2").summary == "Second Updated"

    def test_replace_all_issues_preserves_pending_and_in_progress_create_temp_keys(self) -> None:
        client, storage = self._create_instrumented_firestore()
        real = self._make_issue("HOME-1", "Real")
        temp_pending = self._make_issue("HOME-TEMP-1", "Pending Create")
        temp_inprog = self._make_issue("HOME-TEMP-2", "In Progress Create")
        stale = self._make_issue("HOME-OLD", "Stale Removed")

        storage.save_issues([real, temp_pending, temp_inprog, stale])
        storage.enqueue_outbox("m-p", "create_issue", "HOME-TEMP-1", {"summary": "Pending Create"})
        id_inprog = storage.enqueue_outbox(
            "m-ip", "create_issue", "HOME-TEMP-2", {"summary": "In Progress Create"}
        )
        storage.update_outbox_status(id_inprog, "in_progress")

        storage.replace_all_issues([real])
        keys = {i.key for i in storage.get_issues()}
        assert "HOME-1" in keys
        assert "HOME-TEMP-1" in keys
        assert "HOME-TEMP-2" in keys
        assert "HOME-OLD" not in keys

    def test_replace_all_issues_chunks_batches_at_450_ops(self) -> None:
        client, storage = self._create_instrumented_firestore()
        many_issues = [self._make_issue(f"HOME-{idx}", f"Task {idx}") for idx in range(500)]

        storage.replace_all_issues(many_issues)
        assert client.batch_commits == [450, 50]
        assert client.sets == 500
        assert len(storage.get_issues()) == 500

    def test_append_board_event_writes_event_doc_before_updating_current_seq(self) -> None:
        """Non-transactional fallback writes events/{new_seq} before board_streams.current_seq."""
        import sys

        tests_dir = Path(__file__).resolve().parent
        if str(tests_dir) not in sys.path:
            sys.path.insert(0, str(tests_dir))

        from mocks.fake_firestore import (
            FakeCollectionReference,
            FakeDocumentReference,
            FakeFirestoreClient,
        )

        from jira_dashboard.adapters.firestore_storage import FirestoreStorage

        write_order: list[str] = []

        class OrderTrackingDocRef(FakeDocumentReference):
            def __init__(self, doc_id: str, col: FakeCollectionReference, path: str) -> None:
                super().__init__(doc_id, col)
                self._path = path
                self._subcollections: dict[str, OrderTrackingColRef] = {}

            def collection(self, name: str) -> OrderTrackingColRef:
                if name not in self._subcollections:
                    self._subcollections[name] = OrderTrackingColRef(
                        name, prefix=f"{self._path}/{name}"
                    )
                return self._subcollections[name]

            def set(self, document_data: dict, merge: bool = False) -> None:
                write_order.append(self._path)
                super().set(document_data, merge=merge)

        class OrderTrackingColRef(FakeCollectionReference):
            def __init__(self, name: str, prefix: str | None = None) -> None:
                super().__init__(name)
                self._prefix = prefix or name

            def document(self, document_id: str | None = None) -> OrderTrackingDocRef:
                doc_id = document_id or "auto"
                return OrderTrackingDocRef(doc_id, self, f"{self._prefix}/{doc_id}")

        class OrderTrackingClient(FakeFirestoreClient):
            def collection(self, collection_name: str) -> OrderTrackingColRef:
                if collection_name not in self._collections:
                    self._collections[collection_name] = OrderTrackingColRef(collection_name)
                return self._collections[collection_name]  # type: ignore[return-value]

        client = OrderTrackingClient()
        storage = FirestoreStorage(client=client)
        seq = storage.append_board_event("HOME", "issue_created", {"issue_key": "HOME-1"})
        assert seq == 1
        assert write_order == ["board_streams/HOME/events/1", "board_streams/HOME"]

    def test_append_board_event_uses_firestore_transaction_when_supported(self) -> None:
        """When Firestore client supports transaction(), append_board_event runs atomically."""
        import sys
        import types
        from unittest.mock import patch

        tests_dir = Path(__file__).resolve().parent
        if str(tests_dir) not in sys.path:
            sys.path.insert(0, str(tests_dir))

        from mocks.fake_firestore import (
            FakeCollectionReference,
            FakeDocumentReference,
            FakeFirestoreClient,
        )

        from jira_dashboard.adapters.firestore_storage import FirestoreStorage

        tx_ops: list[str] = []

        class FakeTx:
            def set(self, doc_ref: object, data: dict, merge: bool = False) -> None:
                tx_ops.append(getattr(doc_ref, "_path", ""))
                doc_ref.set(data, merge=merge)  # type: ignore[attr-defined]

        class TxDocRef(FakeDocumentReference):
            def __init__(self, doc_id: str, col: FakeCollectionReference, path: str) -> None:
                super().__init__(doc_id, col)
                self._path = path
                self._subcollections: dict[str, TxColRef] = {}

            def collection(self, name: str) -> TxColRef:
                if name not in self._subcollections:
                    self._subcollections[name] = TxColRef(name, prefix=f"{self._path}/{name}")
                return self._subcollections[name]

            def get(self, transaction: object = None):  # type: ignore[override]
                return super().get()

        class TxColRef(FakeCollectionReference):
            def __init__(self, name: str, prefix: str | None = None) -> None:
                super().__init__(name)
                self._prefix = prefix or name

            def document(self, document_id: str | None = None) -> TxDocRef:
                doc_id = document_id or "auto"
                return TxDocRef(doc_id, self, f"{self._prefix}/{doc_id}")

        class TxClient(FakeFirestoreClient):
            def __init__(self) -> None:
                super().__init__()
                self.tx_created = 0

            def transaction(self) -> FakeTx:
                self.tx_created += 1
                return FakeTx()

            def collection(self, collection_name: str) -> TxColRef:
                if collection_name not in self._collections:
                    self._collections[collection_name] = TxColRef(collection_name)
                return self._collections[collection_name]  # type: ignore[return-value]

        fake_firestore_mod = types.ModuleType("google.cloud.firestore")
        fake_firestore_mod.transactional = lambda fn: fn  # type: ignore[attr-defined]
        fake_cloud_mod = types.ModuleType("google.cloud")
        fake_cloud_mod.firestore = fake_firestore_mod  # type: ignore[attr-defined]

        client = TxClient()
        storage = FirestoreStorage(client=client)
        with patch.dict(
            sys.modules,
            {"google.cloud": fake_cloud_mod, "google.cloud.firestore": fake_firestore_mod},
        ):
            seq1 = storage.append_board_event("HOME", "issue_created", {"issue_key": "HOME-1"})
            seq2 = storage.append_board_event("HOME", "issue_updated", {"issue_key": "HOME-1"})

        assert seq1 == 1
        assert seq2 == 2
        assert client.tx_created == 2
        assert tx_ops == [
            "board_streams/HOME/events/1",
            "board_streams/HOME",
            "board_streams/HOME/events/2",
            "board_streams/HOME",
        ]

    def test_firestore_mutation_doc_id_sanitizes_reserved_and_long_ids(self) -> None:
        import re
        import sys

        tests_dir = Path(__file__).resolve().parent
        if str(tests_dir) not in sys.path:
            sys.path.insert(0, str(tests_dir))

        from mocks.fake_firestore import FakeFirestoreClient

        from jira_dashboard.adapters.firestore_storage import FirestoreStorage

        storage = FirestoreStorage(client=FakeFirestoreClient())
        unsafe_ids = [
            "",
            ".",
            "..",
            "__reserved__",
            "a/b/c",
            "x" * 2000,
        ]
        seen_doc_ids: set[str] = set()
        for raw_id in unsafe_ids:
            doc_id = storage._mutation_doc_id(raw_id)
            assert re.fullmatch(r"[0-9a-f]{64}", doc_id)
            assert doc_id not in seen_doc_ids
            seen_doc_ids.add(doc_id)

            outbox_id = storage.enqueue_outbox(
                client_mutation_id=raw_id,
                action_type="create_issue",
                issue_key="TMP-unsafe",
                payload={"summary": "Test"},
            )
            found = storage.get_outbox_by_mutation_id(raw_id)
            assert found is not None
            assert found["id"] == outbox_id
