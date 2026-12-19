"""Unit tests for asynchronous Jira outbox synchronization worker and conflict resolution."""

from __future__ import annotations

import asyncio
from typing import Any

from jira_dashboard.adapters import FakeJiraClient
from jira_dashboard.adapters.jira_client import JiraAPIError
from jira_dashboard.adapters.storage import SQLiteStorage
from jira_dashboard.adapters.sync_worker import JiraSyncWorker
from jira_dashboard.domain import (
    IssueType,
    JiraIssue,
    JiraStatus,
    Priority,
    StatusCategory,
)


def test_sync_worker_processes_transition_fifo() -> None:
    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()

        broadcast_events: list[dict[str, Any]] = []

        async def mock_broadcast(msg: dict[str, Any]) -> None:
            broadcast_events.append(msg)

        worker = JiraSyncWorker(storage, fake_jira, ws_broadcast_func=mock_broadcast)

        # Seed local storage with initial issue
        remote_issue = await fake_jira.get_issue("PROJ-101")
        assert remote_issue is not None
        storage.upsert_issue(remote_issue)

        # Enqueue a transition
        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-t1",
            action_type="transition_issue",
            issue_key="PROJ-101",
            payload={"target_category": "inprogress", "target_status": "In Progress"},
            base_updated_at=remote_issue.updated_at,
        )

        processed = await worker.process_next_pending()
        assert processed is True

        # Outbox status must be completed
        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        assert item["status"] == "completed"

        # Jira remote issue must be In Progress
        jira_issue = await fake_jira.get_issue("PROJ-101")
        assert jira_issue is not None
        assert jira_issue.status.category == StatusCategory.IN_PROGRESS

        # Local SQLite issue must also be updated
        local_issue = storage.get_issue("PROJ-101")
        assert local_issue is not None
        assert local_issue.status.category == StatusCategory.IN_PROGRESS

        # Broadcast event sent
        assert len(broadcast_events) == 1
        assert broadcast_events[0]["event"] == "issue_transitioned"
        assert broadcast_events[0]["issue_key"] == "PROJ-101"

    asyncio.run(_test())


def test_sync_worker_partial_field_update() -> None:
    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()

        worker = JiraSyncWorker(storage, fake_jira)

        remote_issue = await fake_jira.get_issue("PROJ-101")
        assert remote_issue is not None
        storage.upsert_issue(remote_issue)
        orig_summary = remote_issue.summary

        # Enqueue update with ONLY assignee_name
        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-u1",
            action_type="update_issue",
            issue_key="PROJ-101",
            payload={"assignee_name": "Bob Builder"},
            base_updated_at=remote_issue.updated_at,
        )

        processed = await worker.process_next_pending()
        assert processed is True

        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        assert item["status"] == "completed"

        # Remote issue should have new assignee, summary left intact
        jira_issue = await fake_jira.get_issue("PROJ-101")
        assert jira_issue is not None
        assert jira_issue.assignee is not None
        assert jira_issue.assignee.display_name == "Bob Builder"
        assert jira_issue.summary == orig_summary

    asyncio.run(_test())


def test_sync_worker_offline_backoff() -> None:
    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()
        fake_jira.simulate_failure = True
        fake_jira.failure_status_code = 503
        fake_jira.failure_message = "Jira API Unreachable"

        worker = JiraSyncWorker(storage, fake_jira)

        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-fail",
            action_type="update_issue",
            issue_key="PROJ-101",
            payload={"summary": "New Summary"},
            base_updated_at="2026-10-04T12:00:00Z",
        )

        processed = await worker.process_next_pending()
        assert processed is False

        # Outbox item remains pending, but retry count incremented
        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        assert item["status"] == "pending"
        assert item["retry_count"] >= 1
        assert "Jira API Unreachable" in (item["error_message"] or "")

    asyncio.run(_test())


def test_sync_worker_conflict_resolution_remote_wins() -> None:
    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()

        broadcast_events: list[dict[str, Any]] = []

        async def mock_broadcast(msg: dict[str, Any]) -> None:
            broadcast_events.append(msg)

        worker = JiraSyncWorker(storage, fake_jira, ws_broadcast_func=mock_broadcast)

        remote_issue = await fake_jira.get_issue("PROJ-101")
        assert remote_issue is not None

        # Simulate an external update on Jira happening in the meantime:
        # Remote issue updated_at is newer than base_updated_at
        await fake_jira.update_issue("PROJ-101", summary="Updated by someone else on Jira")
        current_remote = await fake_jira.get_issue("PROJ-101")
        assert current_remote is not None

        # Enqueue a conflicting local mutation based on OLD timestamp
        old_timestamp = "2026-10-01T00:00:00Z"
        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-conflict",
            action_type="update_issue",
            issue_key="PROJ-101",
            payload={"summary": "My local offline edit"},
            base_updated_at=old_timestamp,
        )

        processed = await worker.process_next_pending()
        assert processed is True

        # Outbox item should be marked skipped_conflict
        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        assert item["status"] == "skipped_conflict"

        # Local SQLite issue should adopt the remote Jira issue (remote wins)
        local_issue = storage.get_issue("PROJ-101")
        assert local_issue is not None
        assert local_issue.summary == "Updated by someone else on Jira"

        # Broadcast event informs clients of authoritative remote issue
        assert len(broadcast_events) >= 1
        assert broadcast_events[-1]["event"] == "issue_updated"
        assert broadcast_events[-1]["issue"]["summary"] == "Updated by someone else on Jira"

    asyncio.run(_test())


def test_sync_worker_create_issue_remaps_temp_key() -> None:
    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()

        broadcast_events: list[dict[str, Any]] = []

        async def mock_broadcast(msg: dict[str, Any]) -> None:
            broadcast_events.append(msg)

        worker = JiraSyncWorker(storage, fake_jira, ws_broadcast_func=mock_broadcast)

        # Save a temporary local issue in SQLite
        temp_issue = JiraIssue(
            id="TEMP-999",
            key="TEMP-999",
            summary="Offline Created Issue",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
            created_at="2026-10-07T12:00:00Z",
            updated_at="2026-10-07T12:00:00Z",
        )
        storage.upsert_issue(temp_issue)

        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-create",
            action_type="create_issue",
            issue_key="TEMP-999",
            payload={
                "summary": "Offline Created Issue",
                "issue_type": "task",
                "priority": "medium",
                "status_category": "todo",
            },
            base_updated_at=None,
        )

        processed = await worker.process_next_pending()
        assert processed is True

        # Outbox item completed
        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        assert item["status"] == "completed"

        # TEMP-999 should be deleted from cached_issues and aliased to the new real key
        assert "TEMP-999" not in [i.key for i in storage.get_issues()]

        # New real issue should exist in SQLite and FakeJiraClient
        assert len(broadcast_events) == 1
        created_key = broadcast_events[0]["issue_key"]
        assert not created_key.startswith("TEMP-")
        assert storage.get_issue(created_key) is not None
        assert storage.resolve_issue_key("TEMP-999") == created_key
        aliased = storage.get_issue("TEMP-999")
        assert aliased is not None
        assert aliased.key == created_key

    asyncio.run(_test())


def test_sync_worker_create_issue_preserves_top_rank_and_passes_rank_before_key() -> None:
    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()

        created_call_kwargs: dict[str, Any] = {}
        ranked_call_kwargs: dict[str, Any] = {}

        class StubJiraClient(FakeJiraClient):
            async def create_issue(self, **kwargs: Any) -> JiraIssue:
                nonlocal created_call_kwargs
                created_call_kwargs = kwargs
                # Simulate Jira Cloud assigning its default bottom rank
                issue = await super().create_issue(**kwargs)
                return issue.model_copy(update={"rank": "0|i00099:"})

            async def rank_issue(
                self,
                issue_key: str,
                rank_before_key: str | None = None,
                rank_after_key: str | None = None,
                target_rank: str | None = None,
            ) -> JiraIssue:
                nonlocal ranked_call_kwargs
                ranked_call_kwargs = {
                    "issue_key": issue_key,
                    "rank_before_key": rank_before_key,
                    "target_rank": target_rank,
                }
                issue = await super().rank_issue(
                    issue_key,
                    rank_before_key=rank_before_key,
                    rank_after_key=rank_after_key,
                    target_rank=target_rank,
                )
                return issue.model_copy(update={"rank": target_rank or "0|i00000:"})

        stub_jira = StubJiraClient()
        stub_jira.reset()

        broadcast_events: list[dict[str, Any]] = []

        async def mock_broadcast(msg: dict[str, Any]) -> None:
            broadcast_events.append(msg)

        worker = JiraSyncWorker(storage, stub_jira, ws_broadcast_func=mock_broadcast)

        storage.enqueue_outbox(
            client_mutation_id="mut-create-top-rank",
            action_type="create_issue",
            issue_key="TEMP-111",
            payload={
                "summary": "Urgent Top Rank Task",
                "issue_type": "task",
                "priority": "high",
                "status_category": "todo",
                "rank": "0|i00000:",
                "target_rank": "0|i00000:",
                "rank_before_key": "PROJ-101",
            },
            base_updated_at=None,
        )

        processed = await worker.process_next_pending()
        assert processed is True

        assert created_call_kwargs.get("rank_before_key") == "PROJ-101"
        assert created_call_kwargs.get("rank") == "0|i00000:"

        # sync_worker must NOT double-call rank_issue because create_issue already received
        # rank_before_key & rank (HOME-15806)
        assert ranked_call_kwargs == {}

        # SQLite issue still normalized to requested top rank
        assert len(broadcast_events) == 1
        created_key = broadcast_events[0]["issue_key"]
        stored = storage.get_issue(created_key)
        assert stored is not None
        assert stored.rank == "0|i00000:"
        assert broadcast_events[0]["issue"]["rank"] == "0|i00000:"

    asyncio.run(_test())


def test_sync_worker_processes_rank_issue() -> None:
    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()

        broadcast_events: list[dict[str, Any]] = []

        async def mock_broadcast(msg: dict[str, Any]) -> None:
            broadcast_events.append(msg)

        worker = JiraSyncWorker(storage, fake_jira, ws_broadcast_func=mock_broadcast)

        remote_issue = await fake_jira.get_issue("PROJ-101")
        assert remote_issue is not None
        storage.upsert_issue(remote_issue)

        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-r1",
            action_type="rank_issue",
            issue_key="PROJ-101",
            payload={"rank_after_key": "PROJ-98"},
            base_updated_at=remote_issue.updated_at,
        )

        processed = await worker.process_next_pending()
        assert processed is True

        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        assert item["status"] == "completed"

        # Check that issue was ranked and event broadcast
        ranked = await fake_jira.get_issue("PROJ-101")
        assert ranked is not None
        assert any(e["event"] in ("issue_ranked", "issue_updated") for e in broadcast_events)

    asyncio.run(_test())


def test_sync_worker_rank_issue_permanent_scope_error() -> None:
    """Verify that permanent 401 scope errors are marked as failed, not retried indefinitely."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()

        class ScopeFailingJira(FakeJiraClient):
            async def rank_issue(self, *args: Any, **kwargs: Any) -> Any:
                raise JiraAPIError("Jira Unauthorized (401): scope does not match", status_code=401)

        failing_jira = ScopeFailingJira()
        worker = JiraSyncWorker(storage, failing_jira)

        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-scope-err",
            action_type="rank_issue",
            issue_key="PROJ-101",
            payload={"rank_after_key": "PROJ-98"},
        )

        processed = await worker.process_next_pending()
        assert processed is False

        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        # Must be marked failed, not pending
        assert item["status"] == "failed"
        assert "write:issue:jira-software" in item["error_message"]

    asyncio.run(_test())


def test_sync_worker_create_issue_broadcasts_board_id_and_temp_key() -> None:
    """Verify sync_worker sends board_id & temp_key in issue_created broadcast (HOME-15503)."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()

        broadcast_events: list[dict[str, Any]] = []

        async def mock_broadcast(msg: dict[str, Any]) -> None:
            broadcast_events.append(msg)

        worker = JiraSyncWorker(storage, fake_jira, ws_broadcast_func=mock_broadcast)

        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-create-board-id",
            action_type="create_issue",
            issue_key="HOME-TEMP-9999",
            payload={
                "summary": "Task with specific board_id",
                "issue_type": "task",
                "priority": "high",
                "status_category": "todo",
                "board_id": "HOME",
                "project_key": "HOME",
            },
            base_updated_at=None,
        )

        processed = await worker.process_next_pending()
        assert processed is True

        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        assert item["status"] == "completed"

        assert len(broadcast_events) == 1
        ev = broadcast_events[0]
        assert ev["event"] == "issue_created"
        assert ev["temp_key"] == "HOME-TEMP-9999"
        assert ev["board_id"] == "HOME"
        assert not ev["issue_key"].startswith("HOME-TEMP-")
        assert ev["issue"]["key"] == ev["issue_key"]
        assert ev["issue"]["summary"] == "Task with specific board_id"

    asyncio.run(_test())


def test_sync_worker_concurrent_process_next_pending_creates_single_issue() -> None:
    """Concurrent process_next_pending calls (loop + eager task) must only create 1 Jira issue."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()

        create_calls = 0

        class SlowCreateJira(FakeJiraClient):
            async def create_issue(self, **kwargs: Any) -> JiraIssue:
                nonlocal create_calls
                create_calls += 1
                await asyncio.sleep(0.05)
                return await super().create_issue(**kwargs)

        slow_jira = SlowCreateJira()
        slow_jira.reset()

        worker = JiraSyncWorker(storage, slow_jira)

        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-concurrent-create",
            action_type="create_issue",
            issue_key="HOME-TEMP-1",
            payload={
                "summary": "Only Create Once",
                "issue_type": "task",
                "priority": "medium",
                "status_category": "todo",
                "board_id": "HOME",
                "project_key": "HOME",
            },
        )

        # Simulate run_sync_loop and POST /api/issues eager create_task firing simultaneously
        results = await asyncio.gather(
            worker.process_next_pending(),
            worker.process_next_pending(),
            worker.process_next_pending(),
        )

        assert results.count(True) == 1
        assert create_calls == 1
        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        assert item["status"] == "completed"
        assert item.get("created_issue_key") is not None

    asyncio.run(_test())


def test_sync_worker_concurrent_transition_creates_single_recurring_clone() -> None:
    """Two workers sharing storage processing concurrently must only transition & clone once."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()

        repeating = JiraIssue(
            id="300",
            key="HOME-300",
            summary="Weekly task",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="1", name="Ready", category=StatusCategory.TODO),
            recreate_after="1w",
            rank="0|i00010:",
            updated_at="2026-04-10T10:00:00Z",
        )
        storage.save_issues([repeating])

        create_calls = 0

        class SlowTransitionJira(FakeJiraClient):
            async def transition_issue(self, *args: Any, **kwargs: Any) -> JiraIssue:
                await asyncio.sleep(0.05)
                return await super().transition_issue(*args, **kwargs)

            async def create_issue(self, **kwargs: Any) -> JiraIssue:
                nonlocal create_calls
                create_calls += 1
                await asyncio.sleep(0.03)
                return await super().create_issue(**kwargs)

        slow_jira = SlowTransitionJira(initial_issues=[repeating])

        # Simulate two separate workers/instances sharing storage
        worker_a = JiraSyncWorker(storage, slow_jira, worker_id="inst-a")
        worker_b = JiraSyncWorker(storage, slow_jira, worker_id="inst-b")

        storage.enqueue_outbox(
            client_mutation_id="mut-concurrent-recur",
            action_type="transition_issue",
            issue_key="HOME-300",
            payload={"target_category": "done", "target_status": "Done", "board_id": "HOME"},
            base_updated_at=repeating.updated_at,
        )

        results = await asyncio.gather(
            worker_a.process_next_pending(),
            worker_b.process_next_pending(),
        )

        assert results.count(True) == 1
        assert create_calls == 1
        all_issues = storage.get_issues()
        clones = [i for i in all_issues if i.key != "HOME-300"]
        assert len(clones) == 1

    asyncio.run(_test())


def test_sync_worker_create_does_not_retry_post_after_jira_created_issue() -> None:
    """If broadcast or finalization fails after Jira create, never call create_issue again."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()

        create_calls = 0

        class CountingJira(FakeJiraClient):
            async def create_issue(self, **kwargs: Any) -> JiraIssue:
                nonlocal create_calls
                create_calls += 1
                return await super().create_issue(**kwargs)

        jira = CountingJira()
        jira.reset()

        async def exploding_broadcast(_msg: dict[str, Any]) -> None:
            raise RuntimeError("WebSocket broadcast exploded")

        worker = JiraSyncWorker(storage, jira, ws_broadcast_func=exploding_broadcast)

        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-post-create-err",
            action_type="create_issue",
            issue_key="HOME-TEMP-77",
            payload={
                "summary": "Created then broadcast fails",
                "issue_type": "task",
                "priority": "medium",
                "status_category": "todo",
                "board_id": "HOME",
                "project_key": "HOME",
            },
        )

        processed = await worker.process_next_pending()
        assert processed is True
        assert create_calls == 1

        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        assert item["status"] == "completed"
        assert item.get("created_issue_key") is not None

        # Even if a previously created outbox item is re-processed with created_issue_key set,
        # _process_create must finalize without calling jira.create_issue again.
        outbox_id2 = storage.enqueue_outbox(
            client_mutation_id="mut-already-created",
            action_type="create_issue",
            issue_key="HOME-TEMP-88",
            payload={
                "summary": "Already created in Jira",
                "issue_type": "task",
                "priority": "medium",
                "status_category": "todo",
                "board_id": "HOME",
                "project_key": "HOME",
            },
        )
        storage.update_outbox_status(
            outbox_id2, "pending", created_issue_key=item["created_issue_key"]
        )
        processed2 = await worker.process_next_pending()
        assert processed2 is True
        assert create_calls == 1  # Still 1!
        item2 = storage.get_outbox_item(outbox_id2)
        assert item2 is not None
        assert item2["status"] == "completed"

    asyncio.run(_test())


def test_sync_worker_offline_create_then_edit_remaps_and_applies_to_jira() -> None:
    """Offline create (TMP-...) followed by offline edit on TMP-... must NOT lose the edit."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()

        broadcast_events: list[dict[str, Any]] = []

        async def mock_broadcast(msg: dict[str, Any]) -> None:
            broadcast_events.append(msg)

        worker = JiraSyncWorker(storage, fake_jira, ws_broadcast_func=mock_broadcast)

        temp_key = "TMP-a8f3k29d1c4e"
        temp_issue = JiraIssue(
            id=temp_key,
            key=temp_key,
            summary="Offline Task Before Edit",
            description="Updated description written offline",
            issue_type=IssueType.TASK,
            priority=Priority.HIGH,
            status=JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
            created_at="2026-10-07T12:00:00Z",
            updated_at="2026-10-07T12:00:05Z",
        )
        storage.upsert_issue(temp_issue)

        create_outbox_id = storage.enqueue_outbox(
            client_mutation_id=temp_key,
            action_type="create_issue",
            issue_key=temp_key,
            payload={
                "summary": "Offline Task Before Edit",
                "description": None,
                "issue_type": "task",
                "priority": "high",
                "status_category": "todo",
            },
            base_updated_at=None,
        )
        # Follow-up PATCH queued against temp_key with an older base_updated_at
        update_outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-edit-after-create",
            action_type="update_issue",
            issue_key=temp_key,
            payload={"description": "Updated description written offline"},
            base_updated_at="2026-10-07T12:00:00Z",
        )

        # Drain full queue (create_issue then remapped update_issue)
        processed = await worker.drain_once()
        assert processed == 2

        create_item = storage.get_outbox_item(create_outbox_id)
        assert create_item is not None
        assert create_item["status"] == "completed"
        real_key = create_item["created_issue_key"]
        assert real_key is not None
        assert not real_key.startswith("TMP-")

        # Alias saved & resolves to canonical issue
        assert storage.resolve_issue_key(temp_key) == real_key
        aliased_issue = storage.get_issue(temp_key)
        assert aliased_issue is not None
        assert aliased_issue.key == real_key

        # Temp key removed from cached issues list
        assert temp_key not in [i.key for i in storage.get_issues()]

        # Follow-up update was remapped to real_key and applied to Jira (not lost or conflicted!)
        update_item = storage.get_outbox_item(update_outbox_id)
        assert update_item is not None
        assert update_item["status"] == "completed"
        assert update_item["issue_key"] == real_key

        jira_issue = await fake_jira.get_issue(real_key)
        assert jira_issue is not None
        assert jira_issue.description == "Updated description written offline"

        local_issue = storage.get_issue(real_key)
        assert local_issue is not None
        assert local_issue.description == "Updated description written offline"

    asyncio.run(_test())


def test_sync_worker_create_ambiguous_read_timeout_marks_failed_without_retry() -> None:
    """Ambiguous 504/ReadTimeout on create_issue must NOT re-queue to pending."""
    import httpx

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()

        create_calls = 0

        class TimeoutJira(FakeJiraClient):
            async def create_issue(self, **kwargs: Any) -> JiraIssue:
                nonlocal create_calls
                create_calls += 1
                cause = httpx.ReadTimeout("Read timed out")
                raise JiraAPIError("Timeout reading Jira response", status_code=504) from cause

        worker = JiraSyncWorker(storage, TimeoutJira())
        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-worker-read-timeout",
            action_type="create_issue",
            issue_key="TMP-timeout99999",
            payload={"summary": "Ambiguous Timeout Task", "project_key": "HOME"},
        )

        processed = await worker.process_next_pending()
        assert processed is False
        assert create_calls == 1

        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        assert item["status"] == "failed"
        assert storage.get_pending_outbox() == []

        # Subsequent worker pass must not retry POST /issue
        assert await worker.process_next_pending() is False
        assert create_calls == 1

    asyncio.run(_test())


def test_sync_worker_defers_followup_during_in_progress_create_and_applies_after_remap() -> None:
    """Follow-up update/transition on TMP- while create_issue is in_progress must NOT fail."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()

        get_issue_calls: list[str] = []
        orig_get_issue = fake_jira.get_issue

        async def tracking_get_issue(key: str) -> JiraIssue | None:
            get_issue_calls.append(key)
            return await orig_get_issue(key)

        fake_jira.get_issue = tracking_get_issue  # type: ignore[method-assign]
        worker = JiraSyncWorker(storage, fake_jira)

        temp_key = "TMP-inflight9876"
        create_id = storage.enqueue_outbox(
            client_mutation_id="mut-inflight-create",
            action_type="create_issue",
            issue_key=temp_key,
            payload={"summary": "In-flight task", "project_key": "HOME"},
            initial_status="in_progress",
            worker_id="http-create-1",
        )
        update_id = storage.enqueue_outbox(
            client_mutation_id="mut-inflight-update",
            action_type="update_issue",
            issue_key=temp_key,
            payload={"description": "Edited mid-flight"},
            base_updated_at="2026-10-07T12:00:00Z",
        )

        # Draining while create_issue is in_progress must NOT touch Jira or fail the update
        processed = await worker.drain_once()
        assert processed == 0
        assert get_issue_calls == []
        update_item = storage.get_outbox_item(update_id)
        assert update_item is not None
        assert update_item["status"] == "pending"
        assert update_item["retry_count"] == 0

        # Simulate inline create finishing in Jira, saving alias, remapping, and completing
        real_issue = await fake_jira.create_issue(summary="In-flight task", project_key="HOME")
        storage.save_issue_alias(temp_key, real_issue.key)
        storage.remap_outbox_issue_key(temp_key, real_issue.key)
        storage.upsert_issue(real_issue)
        storage.update_outbox_status(create_id, "completed", created_issue_key=real_issue.key)

        # Now draining applies the follow-up update to the real Jira issue
        processed_after = await worker.drain_once()
        assert processed_after == 1
        update_item_after = storage.get_outbox_item(update_id)
        assert update_item_after is not None
        assert update_item_after["status"] == "completed"
        updated_jira = await fake_jira.get_issue(real_issue.key)
        assert updated_jira is not None
        assert updated_jira.description == "Edited mid-flight"

    asyncio.run(_test())


def test_sync_worker_fails_orphaned_temp_followup_and_defers_if_claimed_while_active() -> None:
    """Defensive worker guard: defer if parent create is active; fail if parent create failed."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()

        jira_calls = 0

        async def fail_if_called(key: str) -> JiraIssue | None:
            nonlocal jira_calls
            jira_calls += 1
            return None

        fake_jira.get_issue = fail_if_called  # type: ignore[method-assign]
        worker = JiraSyncWorker(storage, fake_jira)

        # Case 1: Parent create failed -> orphaned follow-up is marked failed without hitting Jira
        temp_failed = "TMP-failedparent1"
        create_id = storage.enqueue_outbox(
            client_mutation_id="mut-parent-fail",
            action_type="create_issue",
            issue_key=temp_failed,
            payload={"summary": "Will Fail"},
        )
        storage.update_outbox_status(create_id, "failed", error_message="400 Bad Request")
        orphan_id = storage.enqueue_outbox(
            client_mutation_id="mut-orphan-update",
            action_type="update_issue",
            issue_key=temp_failed,
            payload={"description": "Orphan edit"},
        )

        assert await worker.process_next_pending() is True
        assert jira_calls == 0
        orphan_item = storage.get_outbox_item(orphan_id)
        assert orphan_item is not None
        assert orphan_item["status"] == "failed"

        # Case 2: Defensive check if a storage mock returned a temp follow-up while create is active
        temp_active = "TMP-activeguard1"
        storage.enqueue_outbox(
            client_mutation_id="mut-active-parent",
            action_type="create_issue",
            issue_key=temp_active,
            payload={"summary": "Still Creating"},
            initial_status="in_progress",
            worker_id="http-1",
        )
        deferred_id = storage.enqueue_outbox(
            client_mutation_id="mut-active-child",
            action_type="update_issue",
            issue_key=temp_active,
            payload={"description": "Deferred edit"},
        )
        deferred_row = storage.get_outbox_item(deferred_id)
        assert deferred_row is not None
        storage.update_outbox_status(deferred_id, "in_progress")
        orig_claim = storage.claim_next_pending_outbox
        storage.claim_next_pending_outbox = lambda **kwargs: deferred_row  # type: ignore[method-assign]
        try:
            assert await worker.process_next_pending() is False
        finally:
            storage.claim_next_pending_outbox = orig_claim  # type: ignore[method-assign]

        assert jira_calls == 0
        deferred_after = storage.get_outbox_item(deferred_id)
        assert deferred_after is not None
        assert deferred_after["status"] == "pending"
        assert deferred_after["retry_count"] == 0

    asyncio.run(_test())


def test_sync_worker_transition_400_marks_failed_and_rolls_back_storage() -> None:
    """Deterministic 400 transition error marks outbox failed, restores storage, and broadcasts."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        fake_jira = FakeJiraClient()
        fake_jira.reset()
        fake_jira.simulate_transition_failure = True
        fake_jira.failure_status_code = 400
        fake_jira.failure_message = "No transition available to move PROJ-101 to 'Done'"

        broadcast_events: list[dict[str, Any]] = []

        async def mock_broadcast(msg: dict[str, Any]) -> None:
            broadcast_events.append(msg)

        worker = JiraSyncWorker(storage, fake_jira, ws_broadcast_func=mock_broadcast)

        remote_issue = await fake_jira.get_issue("PROJ-101")
        assert remote_issue is not None
        assert remote_issue.status.category == StatusCategory.TODO

        # Simulate optimistic local Done status saved before background sync
        optimistic_issue = remote_issue.model_copy(
            update={"status": JiraStatus(id="4", name="Done", category=StatusCategory.DONE)}
        )
        storage.upsert_issue(optimistic_issue)

        outbox_id = storage.enqueue_outbox(
            client_mutation_id="mut-reject-400",
            action_type="transition_issue",
            issue_key="PROJ-101",
            payload={"target_category": "done", "target_status": "Done"},
            base_updated_at=remote_issue.updated_at,
        )

        processed = await worker.process_next_pending()
        assert processed is False

        item = storage.get_outbox_item(outbox_id)
        assert item is not None
        assert item["status"] == "failed"
        assert storage.get_pending_outbox() == []

        # Local storage rolled back to remote state
        restored = storage.get_issue("PROJ-101")
        assert restored is not None
        assert restored.status.category == StatusCategory.TODO

        # Broadcast emitted so connected UIs reconcile back to remote state
        assert any(
            evt.get("event") == "issue_updated"
            and evt.get("issue_key") == "PROJ-101"
            and evt.get("status_category") == "todo"
            for evt in broadcast_events
        )

    asyncio.run(_test())


def test_sync_worker_forwards_status_id_and_transition_id() -> None:
    """Verify SyncWorker forwards transition_id, target_status_id, fallback flag, and status_id."""

    async def _test() -> None:
        storage = SQLiteStorage(":memory:")
        storage.init_db()
        recorded_transitions: list[dict[str, Any]] = []
        recorded_updates: list[dict[str, Any]] = []

        class RecordingFakeJira(FakeJiraClient):
            async def transition_issue(self, issue_key: str, **kwargs: Any) -> JiraIssue:
                recorded_transitions.append({"issue_key": issue_key, **kwargs})
                return await super().transition_issue(issue_key, **kwargs)

            async def update_issue(self, issue_key: str, **kwargs: Any) -> JiraIssue:
                recorded_updates.append({"issue_key": issue_key, **kwargs})
                return await super().update_issue(issue_key, **kwargs)

        fake_jira = RecordingFakeJira()
        fake_jira.reset()
        worker = JiraSyncWorker(storage, fake_jira)

        remote_issue = await fake_jira.get_issue("PROJ-101")
        assert remote_issue is not None
        storage.upsert_issue(remote_issue)

        storage.enqueue_outbox(
            client_mutation_id="mut-trans-ids",
            action_type="transition_issue",
            issue_key="PROJ-101",
            payload={
                "target_category": "done",
                "target_status": "Gotowe",
                "target_status_id": "10050",
                "transition_id": "31",
                "allow_category_fallback": True,
            },
            base_updated_at=remote_issue.updated_at,
        )
        assert await worker.process_next_pending() is True
        assert recorded_transitions == [
            {
                "issue_key": "PROJ-101",
                "target_category": StatusCategory.DONE,
                "target_status": "Gotowe",
                "target_status_id": "10050",
                "transition_id": "31",
                "allow_category_fallback": True,
            }
        ]

        refreshed = await fake_jira.get_issue("PROJ-101")
        assert refreshed is not None
        storage.enqueue_outbox(
            client_mutation_id="mut-upd-id",
            action_type="update_issue",
            issue_key="PROJ-101",
            payload={
                "status_id": "10051",
                "status_name": "W toku",
                "status_category": "inprogress",
            },
            base_updated_at=refreshed.updated_at,
        )
        assert await worker.process_next_pending() is True
        assert recorded_updates[0]["status_id"] == "10051"

    asyncio.run(_test())
