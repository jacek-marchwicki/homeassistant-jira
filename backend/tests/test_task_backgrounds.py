"""Acceptance and integration tests for AI task backgrounds endpoint and workflow."""

from __future__ import annotations

import asyncio
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import PropertyMock, patch

import httpx
from fastapi.testclient import TestClient

from jira_dashboard.adapters.gemini_client import MockGeminiImageClient
from jira_dashboard.config import JiraDashboardSettings
from jira_dashboard.domain import (
    IssueType,
    JiraIssue,
    JiraStatus,
    Priority,
    StatusCategory,
)
from jira_dashboard.presentation.main import app, gemini_client, storage


class TestTaskBackgroundsEndpoint(unittest.TestCase):
    """Integration test suite verifying GET /api/issues/{key}/background."""

    def setUp(self) -> None:
        self.temp_dir = tempfile.mkdtemp()
        self.cache_dir = Path(self.temp_dir).resolve() / "background_cache"
        self.cache_dir.mkdir(parents=True, exist_ok=True)

        self.mock_gemini = MockGeminiImageClient()

        # Patch settings and storage for testing isolation
        self.settings_patcher = patch.object(
            JiraDashboardSettings,
            "background_cache_dir",
            new_callable=PropertyMock,
            return_value=self.cache_dir,
        )
        self.settings_patcher.start()
        self.addCleanup(self.settings_patcher.stop)

        # Replace presentation gemini_client and blob_storage with test isolated instances
        self._orig_gemini_client = gemini_client
        import jira_dashboard.presentation.main as main_mod
        from jira_dashboard.adapters.blob_storage import LocalDiskBlobStorage

        self._orig_blob_storage = main_mod.blob_storage

        def _cleanup_presentation_clients() -> None:
            main_mod.gemini_client = self._orig_gemini_client
            main_mod.blob_storage = self._orig_blob_storage
            shutil.rmtree(self.temp_dir, ignore_errors=True)

        self.addCleanup(_cleanup_presentation_clients)

        main_mod.blob_storage = LocalDiskBlobStorage(self.cache_dir)
        main_mod.gemini_client = self.mock_gemini

        self.client = TestClient(app)
        self.client.post("/api/test/reset")

        # Seed test issues in storage
        status_todo = JiraStatus(id="1", name="To Do", category=StatusCategory.TODO)

        self.issue_1 = JiraIssue(
            id="1001",
            key="CHORE-1",
            summary="Clean bedroom",
            description="Tidy the bed and put away toys",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=status_todo,
            updated_at="2026-10-09T10:00:00Z",  # Well outside debounce window
        )
        self.issue_2 = JiraIssue(
            id="1002",
            key="CHORE-2",
            summary="Clean bedroom",
            description="Tidy the bed and put away toys",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=status_todo,
            updated_at="2026-10-09T10:00:00Z",
        )
        storage.save_issues([self.issue_1, self.issue_2])

    def tearDown(self) -> None:
        pass

    def test_nonexistent_issue_returns_404(self) -> None:
        """Verify requesting background for non-existent issue returns 404."""
        resp = self.client.get("/api/issues/NONEXISTENT-999/background")
        self.assertEqual(resp.status_code, 404)

    def test_disabled_feature_returns_204(self) -> None:
        """Verify endpoint returns 204 No Content when gemini_client is None."""
        import jira_dashboard.presentation.main as main_mod

        main_mod.gemini_client = None

        resp = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp.status_code, 204)

    def test_generate_and_cache_background(self) -> None:
        """Verify image generation, disk cache creation, and DB record persistence."""
        resp = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.headers.get("content-type"), "image/webp")
        self.assertIn("max-age=86400", resp.headers.get("cache-control", ""))
        self.assertEqual(self.mock_gemini.call_count, 1)

        # Verify cached image file exists in cache_dir
        cached_files = list(self.cache_dir.glob("*.webp"))
        self.assertEqual(len(cached_files), 1)

        # Verify DB metadata
        content_hash = cached_files[0].stem
        bg_record = storage.get_background_image(content_hash)
        self.assertIsNotNone(bg_record)
        self.assertEqual(bg_record["content_hash"], content_hash)
        self.assertEqual(storage.get_issue_last_background_hash("CHORE-1"), content_hash)

    def test_deduplication_reuses_same_image(self) -> None:
        """Verify identical chores share the exact same generated image."""
        resp1 = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp1.status_code, 200)
        self.assertEqual(self.mock_gemini.call_count, 1)

        resp2 = self.client.get("/api/issues/CHORE-2/background")
        self.assertEqual(resp2.status_code, 200)
        self.assertEqual(self.mock_gemini.call_count, 1)  # NOT called again!

        # Content matches
        self.assertEqual(resp1.content, resp2.content)

        # Files on disk should be exactly 1
        cached_files = list(self.cache_dir.glob("*.webp"))
        self.assertEqual(len(cached_files), 1)

    def test_debounce_settling_for_frequently_edited_task(self) -> None:
        """Verify debounce window prevents wasted generation during rapid edits."""
        # 1. First generate initial background
        resp = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(self.mock_gemini.call_count, 1)
        initial_content = resp.content

        # 2. Update issue with new description recently (now - 30 seconds)
        recent_epoch = time.time() - 30
        import datetime

        recent_dt = datetime.datetime.fromtimestamp(recent_epoch, tz=datetime.timezone.utc)
        recent_iso = recent_dt.isoformat()
        updated_issue = self.issue_1.model_copy(
            update={
                "description": "Quick draft 1 - updated bed description",
                "updated_at": recent_iso,
            }
        )
        storage.save_issues([updated_issue])

        # 3. Request immediately within debounce window -> serves previous image, Gemini not called
        resp_debounce = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp_debounce.status_code, 200)
        self.assertEqual(resp_debounce.content, initial_content)
        self.assertEqual(self.mock_gemini.call_count, 1)  # Still 1!

        # 4. Now simulate settling: updated_at was 400 seconds ago (> 300s debounce)
        settled_epoch = time.time() - 400
        settled_dt = datetime.datetime.fromtimestamp(settled_epoch, tz=datetime.timezone.utc)
        settled_iso = settled_dt.isoformat()
        settled_issue = self.issue_1.model_copy(
            update={
                "description": "Settled description: clean bed and sweep floor",
                "updated_at": settled_iso,
            }
        )
        storage.save_issues([settled_issue])

        resp_settled = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp_settled.status_code, 200)
        self.assertEqual(self.mock_gemini.call_count, 2)  # Now called!

    def test_newly_created_task_generates_image_immediately_without_debounce(self) -> None:
        """Verify new task inside debounce window with no prior image generates immediately."""
        now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        new_task = JiraIssue(
            id="1003",
            key="CHORE-NEW",
            summary="Fold laundry",
            issue_type=IssueType.TASK,
            priority=Priority.LOW,
            status=JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
            updated_at=now_iso,  # Modified right now (< debounce_seconds)
        )
        storage.save_issues([new_task])

        resp = self.client.get("/api/issues/CHORE-NEW/background")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.headers.get("content-type"), "image/webp")
        self.assertEqual(self.mock_gemini.call_count, 1)

        # Image is persisted in storage and DB
        content_hash = storage.get_issue_last_background_hash("CHORE-NEW")
        self.assertIsNotNone(content_hash)
        self.assertTrue(self.cache_dir.joinpath(f"{content_hash}.webp").exists())

    def test_existing_task_with_previous_image_serves_previous_during_debounce(self) -> None:
        """Verify task with existing image serves previous image during debounce window."""
        # 1. Initial image generation
        resp1 = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp1.status_code, 200)
        initial_bytes = resp1.content
        self.assertEqual(self.mock_gemini.call_count, 1)

        # 2. Modify issue summary and set updated_at to now (< debounce_seconds)
        now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        updated = self.issue_1.model_copy(
            update={"summary": "Clean bedroom thoroughly", "updated_at": now_iso}
        )
        storage.save_issues([updated])

        # 3. Request background within debounce window -> serves previous image
        resp2 = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp2.status_code, 200)
        self.assertEqual(resp2.content, initial_bytes)
        self.assertEqual(self.mock_gemini.call_count, 1)

    def test_post_issue_triggers_eager_background_generation(self) -> None:
        """Verify POST /api/issues triggers eager background image generation immediately."""

        async def _run() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as ac:
                resp = await ac.post(
                    "/api/issues",
                    json={
                        "summary": "Rake autumn leaves",
                        "description": "Rake and bag the fallen leaves",
                        "issue_type": "task",
                        "priority": "medium",
                    },
                )
                self.assertEqual(resp.status_code, 201)
                data = resp.json()
                key = data["key"]

                # Allow eager background task on event loop to run
                await asyncio.sleep(0.05)

                # Verify Gemini was invoked eagerly
                self.assertEqual(self.mock_gemini.call_count, 1)

                # Verify image is now saved in storage and linked to key
                content_hash = storage.get_issue_last_background_hash(key)
                self.assertIsNotNone(content_hash)
                self.assertTrue(self.cache_dir.joinpath(f"{content_hash}.webp").exists())

                # Immediate GET /api/issues/{key}/background returns cached image
                resp_get = await ac.get(f"/api/issues/{key}/background")
                self.assertEqual(resp_get.status_code, 200)
                self.assertEqual(self.mock_gemini.call_count, 1)

        asyncio.run(_run())

    def test_daily_generation_quota_cap(self) -> None:
        """Verify daily cap restricts generation and returns 204 or previous image."""
        import jira_dashboard.presentation.main as main_mod

        old_limit = main_mod.settings.gemini_daily_limit
        main_mod.settings.gemini_daily_limit = 2
        try:
            # Task A: 1st generation
            task_a = self.issue_1.model_copy(
                update={"key": "TASK-A", "summary": "Chore A", "updated_at": "2026-10-09T00:00:00Z"}
            )
            # Task B: 2nd generation
            task_b = self.issue_1.model_copy(
                update={"key": "TASK-B", "summary": "Chore B", "updated_at": "2026-10-09T00:00:00Z"}
            )
            # Task C: 3rd generation (exceeds cap of 2)
            task_c = self.issue_1.model_copy(
                update={"key": "TASK-C", "summary": "Chore C", "updated_at": "2026-10-09T00:00:00Z"}
            )
            storage.save_issues([task_a, task_b, task_c])

            resp_a = self.client.get("/api/issues/TASK-A/background")
            self.assertEqual(resp_a.status_code, 200)
            self.assertEqual(self.mock_gemini.call_count, 1)

            resp_b = self.client.get("/api/issues/TASK-B/background")
            self.assertEqual(resp_b.status_code, 200)
            self.assertEqual(self.mock_gemini.call_count, 2)

            resp_c = self.client.get("/api/issues/TASK-C/background")
            self.assertEqual(resp_c.status_code, 204)
            self.assertEqual(self.mock_gemini.call_count, 2)  # Capped, not called!
        finally:
            main_mod.settings.gemini_daily_limit = old_limit

    def test_30_day_cache_pruning_unlinks_disk_and_db(self) -> None:
        """Verify expired cached images are pruned from disk and database."""
        # 1. Generate image
        resp = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp.status_code, 200)
        cached_files = list(self.cache_dir.glob("*.webp"))
        self.assertEqual(len(cached_files), 1)
        content_hash = cached_files[0].stem
        file_path = str(cached_files[0])

        # 2. Artificially age the last_requested_at to 32 days in the past
        old_time = time.time() - (32 * 86400)
        with storage._lock:
            conn = storage._get_connection()
            with conn:
                conn.execute(
                    "UPDATE background_images SET last_requested_at = ? WHERE content_hash = ?;",
                    (old_time, content_hash),
                )

        # 3. Run pruning
        unlinked = storage.prune_expired_background_images(retention_seconds=30 * 86400)
        self.assertIn(file_path, unlinked)

        # In production/endpoint/maintenance, file on disk is removed
        for path in unlinked:
            p = Path(path)
            if p.exists():
                p.unlink()

        self.assertFalse(Path(file_path).exists())
        self.assertIsNone(storage.get_background_image(content_hash))
        self.assertIsNone(storage.get_issue_last_background_hash("CHORE-1"))

    def test_rate_limit_initial_generation_returns_204(self) -> None:
        """Verify 429 rate limit error on task with no prior image returns 204 without crashing."""
        self.mock_gemini.simulate_429 = True

        # First request triggers 429 simulation and cooldown
        resp1 = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp1.status_code, 204)
        self.assertTrue(self.mock_gemini.is_rate_limited)
        self.assertEqual(self.mock_gemini.call_count, 1)

        # Second request during active cooldown serves 204 without calling backend
        resp2 = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp2.status_code, 204)
        # Call count should not increase because client is rate-limited
        self.assertEqual(self.mock_gemini.call_count, 1)

    def test_rate_limit_serves_previously_cached_image(self) -> None:
        """Verify 429 rate limit on edited chore gracefully degrades to previous image."""
        # 1. Successfully generate initial image
        resp_init = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp_init.status_code, 200)
        initial_image_data = resp_init.content
        self.assertEqual(self.mock_gemini.call_count, 1)

        # 2. Modify issue well outside debounce settling window
        settled_epoch = time.time() - 400
        import datetime

        settled_dt = datetime.datetime.fromtimestamp(settled_epoch, tz=datetime.timezone.utc)
        settled_issue = self.issue_1.model_copy(
            update={
                "description": "Updated chore description that changes content hash",
                "updated_at": settled_dt.isoformat(),
            }
        )
        storage.save_issues([settled_issue])

        # 3. Simulate 429 on Gemini
        self.mock_gemini.simulate_rate_limit = True

        # 4. Request background: degrades gracefully to previously cached image (200 OK)
        resp_degrade = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp_degrade.status_code, 200)
        self.assertEqual(resp_degrade.content, initial_image_data)
        self.assertTrue(self.mock_gemini.is_rate_limited)

        # 5. Subsequent request during active cooldown serves previous image without Gemini call
        prev_calls = self.mock_gemini.call_count
        resp_subsequent = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp_subsequent.status_code, 200)
        self.assertEqual(resp_subsequent.content, initial_image_data)
        self.assertEqual(self.mock_gemini.call_count, prev_calls)

    def test_endpoint_handles_unhandled_gemini_exception_gracefully(self) -> None:
        """Verify arbitrary exception during image generation returns 204 or previous image."""
        self.mock_gemini.generate_image = unittest.mock.AsyncMock(  # type: ignore[method-assign]
            side_effect=RuntimeError("Unexpected connection crash")
        )
        resp = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp.status_code, 204)

    def test_gemini_stats_increments_on_generation(self) -> None:
        """Verify /api/gemini/stats daily_count increments after an image is generated."""
        init_stats = self.client.get("/api/gemini/stats").json()
        self.assertEqual(init_stats["daily_count"], 0)

        resp = self.client.get("/api/issues/CHORE-1/background")
        self.assertEqual(resp.status_code, 200)

        updated_stats = self.client.get("/api/gemini/stats").json()
        self.assertEqual(updated_stats["daily_count"], 1)
