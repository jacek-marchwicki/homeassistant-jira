"""Asynchronous Jira Outbox Synchronization Worker.

Continuously processes pending mutations from the local SQLite outbox queue,
pushes them to Jira in FIFO order, handles connectivity outages gracefully,
and resolves remote-first conflicts when remote timestamps are newer.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

from jira_dashboard.adapters.jira_client import JiraAPIError, JiraClientProtocol
from jira_dashboard.adapters.recurrence_service import clone_recurring_issue_if_needed
from jira_dashboard.adapters.storage_protocol import StorageProtocol
from jira_dashboard.domain import (
    IssueType,
    Priority,
    StatusCategory,
    is_temp_issue_key,
    parse_iso_timestamp,
)

logger = logging.getLogger(__name__)


class JiraSyncWorker:
    """Background worker draining SQLite sync_outbox against Jira API."""

    def __init__(
        self,
        storage: StorageProtocol,
        jira_client: JiraClientProtocol,
        ws_broadcast_func: Callable[[dict[str, Any]], Awaitable[None]] | None = None,
        worker_id: str | None = None,
    ) -> None:
        self.storage = storage
        self.jira_client = jira_client
        self.ws_broadcast = ws_broadcast_func
        self.worker_id = worker_id or f"worker-{uuid.uuid4().hex[:8]}"
        self._process_lock = asyncio.Lock()

    async def _broadcast(self, message: dict[str, Any]) -> None:
        if self.ws_broadcast:
            try:
                await self.ws_broadcast(message)
            except Exception as exc:
                logger.warning("Failed to broadcast WebSocket event from sync worker: %s", exc)

    async def drain_once(self) -> int:
        """Process all currently pending outbox items until empty or error.

        Returns the total number of items processed.
        """
        count = 0
        while await self.process_next_pending():
            count += 1
        return count

    async def process_next_pending(self) -> bool:
        """Atomically claim and process the oldest pending item from the outbox.

        Serialized within a single process via ``_process_lock`` and guarded across
        instances via ``storage.claim_next_pending_outbox()``.

        Returns True if an item was processed (either completed or skipped_conflict),
        or False if queue was empty or execution failed (e.g. offline/error).
        """
        async with self._process_lock:
            item = self.storage.claim_next_pending_outbox(worker_id=self.worker_id)
            if item is None:
                return False

            outbox_id = item["id"]
            action_type = item["action_type"]
            issue_key = item["issue_key"]
            payload = item["payload"]
            base_updated_at = item.get("base_updated_at")
            created_issue_key = item.get("created_issue_key")

            try:
                if action_type == "create_issue":
                    await self._process_create(
                        outbox_id,
                        issue_key,
                        payload,
                        created_issue_key=created_issue_key,
                    )
                    return True

                if is_temp_issue_key(issue_key):
                    resolved_key = self.storage.resolve_issue_key(issue_key)
                    if resolved_key != issue_key:
                        issue_key = resolved_key
                        base_updated_at = None
                    else:
                        if self.storage.has_active_create_outbox(issue_key):
                            logger.debug(
                                "Deferring outbox item %d (%s on %s) until create_issue finishes",
                                outbox_id,
                                action_type,
                                issue_key,
                            )
                            self.storage.update_outbox_status(outbox_id, "pending")
                            return False
                        self.storage.update_outbox_status(
                            outbox_id,
                            "failed",
                            error_message=f"Parent temporary issue {issue_key} was never created",
                        )
                        return True

                if action_type == "transition_issue":
                    await self._process_transition(outbox_id, issue_key, payload, base_updated_at)
                    return True

                if action_type == "update_issue":
                    await self._process_update(outbox_id, issue_key, payload, base_updated_at)
                    return True

                if action_type == "rank_issue":
                    await self._process_rank(outbox_id, issue_key, payload, base_updated_at)
                    return True

                # Unknown action type - mark failed
                self.storage.update_outbox_status(
                    outbox_id, "failed", error_message=f"Unknown action type: {action_type}"
                )
                return True

            except asyncio.CancelledError:
                current_item = self.storage.get_outbox_item(outbox_id)
                if current_item and current_item.get("status") == "in_progress":
                    if action_type != "create_issue" or current_item.get("created_issue_key"):
                        self.storage.update_outbox_status(outbox_id, "pending")
                raise

            except (JiraAPIError, Exception) as exc:
                current_item = self.storage.get_outbox_item(outbox_id)
                if current_item and current_item.get("status") == "completed":
                    return True

                is_unrecoverable = False
                error_msg = str(exc)
                if isinstance(exc, JiraAPIError):
                    if exc.status_code in (401, 403) and "scope does not match" in str(exc).lower():
                        is_unrecoverable = True
                        error_msg = f"Missing Jira OAuth scope ('write:issue:jira-software'): {exc}"
                    elif exc.status_code in (400, 404, 422) and action_type in (
                        "transition_issue",
                        "update_issue",
                        "rank_issue",
                    ):
                        is_unrecoverable = True
                    elif (
                        action_type == "create_issue"
                        and not (current_item and current_item.get("created_issue_key"))
                        and (
                            exc.status_code == 504
                            or isinstance(
                                exc.__cause__, (httpx.ReadTimeout, httpx.RemoteProtocolError)
                            )
                        )
                    ):
                        is_unrecoverable = True
                elif (
                    action_type == "create_issue"
                    and not (current_item and current_item.get("created_issue_key"))
                    and isinstance(exc, (httpx.ReadTimeout, httpx.RemoteProtocolError))
                ):
                    is_unrecoverable = True

                if is_unrecoverable:
                    self.storage.update_outbox_status(
                        outbox_id,
                        "failed",
                        error_message=error_msg,
                    )
                    if (
                        isinstance(exc, JiraAPIError)
                        and exc.status_code in (400, 422)
                        and action_type in ("transition_issue", "update_issue")
                        and not is_temp_issue_key(issue_key)
                    ):
                        try:
                            remote = await self.jira_client.get_issue(issue_key)
                        except Exception:
                            remote = None
                        if remote is not None:
                            self.storage.upsert_issue(remote)
                            await self._broadcast(
                                {
                                    "event": "issue_updated",
                                    "issue_key": remote.key,
                                    "board_id": payload.get("board_id"),
                                    "status_category": remote.status.category.value,
                                    "status_name": remote.status.name,
                                    "issue": remote.model_dump(),
                                    "error_message": error_msg,
                                }
                            )
                else:
                    self.storage.update_outbox_status(
                        outbox_id,
                        "pending",
                        error_message=error_msg,
                        increment_retry=True,
                    )
                logger.warning(
                    "Error syncing outbox item %d (%s on %s): %s",
                    outbox_id,
                    action_type,
                    issue_key,
                    exc,
                )
                return False

    async def _process_create(
        self,
        outbox_id: int,
        temp_key: str,
        payload: dict[str, Any],
        created_issue_key: str | None = None,
    ) -> None:
        issue_type = IssueType(payload["issue_type"]) if "issue_type" in payload else IssueType.TASK
        priority = Priority(payload["priority"]) if "priority" in payload else Priority.MEDIUM
        status_category = (
            StatusCategory(payload["status_category"])
            if "status_category" in payload
            else StatusCategory.TODO
        )

        rank_to_set = payload.get("rank") or payload.get("target_rank")
        rank_before_key = payload.get("rank_before_key")

        effective_created_key = created_issue_key or payload.get("created_issue_key")
        if effective_created_key:
            # Issue was already created in Jira on a prior attempt: never POST /issue again!
            real_issue = None
            try:
                real_issue = await self.jira_client.get_issue(effective_created_key)
            except Exception as fetch_exc:
                logger.warning(
                    "Failed fetching already-created issue %s for outbox %d: %s",
                    effective_created_key,
                    outbox_id,
                    fetch_exc,
                )
            if real_issue is None:
                real_issue = self.storage.get_issue(effective_created_key)
            if real_issue is None:
                if temp_key != effective_created_key:
                    self.storage.save_issue_alias(temp_key, effective_created_key)
                    self.storage.remap_outbox_issue_key(temp_key, effective_created_key)
                    if is_temp_issue_key(temp_key):
                        self.storage.delete_issue(temp_key)
                self.storage.update_outbox_status(
                    outbox_id,
                    "completed",
                    created_issue_key=effective_created_key,
                )
                return
        else:
            real_issue = await self.jira_client.create_issue(
                summary=payload.get("summary", "New Issue"),
                description=payload.get("description"),
                issue_type=issue_type,
                priority=priority,
                status_category=status_category,
                status_name=payload.get("status_name"),
                status_id=payload.get("status_id"),
                assignee_name=payload.get("assignee_name"),
                assignee_account_id=payload.get("assignee_account_id"),
                story_points=payload.get("story_points"),
                due_date=payload.get("due_date"),
                start_date=payload.get("start_date"),
                recreate_after=payload.get("recreate_after"),
                board_id=payload.get("board_id"),
                project_key=payload.get("project_key"),
                rank=rank_to_set,
                rank_before_key=rank_before_key,
            )
            # Persist created_issue_key immediately so any subsequent crash/retry never re-creates
            self.storage.update_outbox_status(
                outbox_id,
                "in_progress",
                created_issue_key=real_issue.key,
            )

        if rank_to_set and (not real_issue.rank or real_issue.rank > rank_to_set):
            real_issue = real_issue.model_copy(update={"rank": rank_to_set})

        # Persist durable alias and remap pending follow-up mutations before deleting temp key
        if temp_key != real_issue.key:
            self.storage.save_issue_alias(temp_key, real_issue.key)
            self.storage.remap_outbox_issue_key(temp_key, real_issue.key)

        self.storage.upsert_issue(real_issue)

        # Remove temporary issue from storage if key changed
        if is_temp_issue_key(temp_key) and temp_key != real_issue.key:
            self.storage.delete_issue(temp_key)

        self.storage.update_outbox_status(
            outbox_id,
            "completed",
            created_issue_key=real_issue.key,
        )

        board_id = payload.get("board_id")
        await self._broadcast(
            {
                "event": "issue_created",
                "issue_key": real_issue.key,
                "temp_key": temp_key,
                "board_id": board_id,
                "status_category": real_issue.status.category.value,
                "status_name": real_issue.status.name,
                "issue": real_issue.model_dump(),
            }
        )

    async def _process_transition(
        self,
        outbox_id: int,
        issue_key: str,
        payload: dict[str, Any],
        base_updated_at: str | None,
    ) -> None:
        board_id = payload.get("board_id")
        remote = await self.jira_client.get_issue(issue_key)
        if remote is None:
            self.storage.update_outbox_status(
                outbox_id, "failed", error_message=f"Issue {issue_key} not found on Jira"
            )
            return

        # Conflict check: remote updated_at is newer than base_updated_at
        if (
            base_updated_at
            and remote.updated_at
            and parse_iso_timestamp(remote.updated_at) > parse_iso_timestamp(base_updated_at)
        ):
            logger.info(
                "Conflict detected on %s: remote (%s) > base (%s). Remote wins.",
                issue_key,
                remote.updated_at,
                base_updated_at,
            )
            self.storage.update_outbox_status(
                outbox_id,
                "skipped_conflict",
                error_message=f"Conflict: remote updated_at ({remote.updated_at}) is newer",
            )
            self.storage.upsert_issue(remote)
            await self._broadcast(
                {
                    "event": "issue_updated",
                    "issue_key": remote.key,
                    "board_id": board_id,
                    "status_category": remote.status.category.value,
                    "status_name": remote.status.name,
                    "issue": remote.model_dump(),
                }
            )
            return

        target_category = (
            StatusCategory(payload["target_category"]) if payload.get("target_category") else None
        )
        target_status = payload.get("target_status")
        target_status_id = payload.get("target_status_id")
        transition_id = payload.get("transition_id")
        allow_category_fallback = bool(payload.get("allow_category_fallback", False))

        updated = await self.jira_client.transition_issue(
            issue_key,
            target_category=target_category,
            target_status=target_status,
            target_status_id=target_status_id,
            transition_id=transition_id,
            allow_category_fallback=allow_category_fallback,
        )

        self.storage.upsert_issue(updated)
        self.storage.update_outbox_status(outbox_id, "completed")

        await self._broadcast(
            {
                "event": "issue_transitioned",
                "issue_key": updated.key,
                "board_id": board_id,
                "status_category": updated.status.category.value,
                "status_name": updated.status.name,
                "issue": updated.model_dump(),
            }
        )

        await clone_recurring_issue_if_needed(
            previous_issue=remote,
            transitioned_issue=updated,
            jira_client=self.jira_client,
            storage=self.storage,
            board_id=board_id,
            broadcast_func=self._broadcast,
        )

    async def _process_update(
        self,
        outbox_id: int,
        issue_key: str,
        payload: dict[str, Any],
        base_updated_at: str | None,
    ) -> None:
        board_id = payload.get("board_id")
        remote = await self.jira_client.get_issue(issue_key)
        if remote is None:
            self.storage.update_outbox_status(
                outbox_id, "failed", error_message=f"Issue {issue_key} not found on Jira"
            )
            return

        # Conflict check: remote updated_at is newer than base_updated_at
        if (
            base_updated_at
            and remote.updated_at
            and parse_iso_timestamp(remote.updated_at) > parse_iso_timestamp(base_updated_at)
        ):
            logger.info(
                "Conflict detected on %s: remote (%s) > base (%s). Remote wins.",
                issue_key,
                remote.updated_at,
                base_updated_at,
            )
            self.storage.update_outbox_status(
                outbox_id,
                "skipped_conflict",
                error_message=f"Conflict: remote updated_at ({remote.updated_at}) is newer",
            )
            self.storage.upsert_issue(remote)
            await self._broadcast(
                {
                    "event": "issue_updated",
                    "issue_key": remote.key,
                    "board_id": board_id,
                    "status_category": remote.status.category.value,
                    "status_name": remote.status.name,
                    "issue": remote.model_dump(),
                }
            )
            return

        issue_type = IssueType(payload["issue_type"]) if "issue_type" in payload else None
        priority = Priority(payload["priority"]) if "priority" in payload else None
        status_category = (
            StatusCategory(payload["status_category"]) if "status_category" in payload else None
        )

        # Call Jira with ONLY specified dirty fields
        updated = await self.jira_client.update_issue(
            issue_key,
            summary=payload.get("summary"),
            description=payload.get("description"),
            issue_type=issue_type,
            priority=priority,
            status_category=status_category,
            status_name=payload.get("status_name"),
            status_id=payload.get("status_id"),
            transition_id=payload.get("transition_id"),
            assignee_name=payload.get("assignee_name"),
            assignee_account_id=payload.get("assignee_account_id"),
            story_points=payload.get("story_points"),
            due_date=payload.get("due_date"),
            start_date=payload.get("start_date"),
            recreate_after=payload.get("recreate_after"),
        )

        self.storage.upsert_issue(updated)
        self.storage.update_outbox_status(outbox_id, "completed")

        await self._broadcast(
            {
                "event": "issue_updated",
                "issue_key": updated.key,
                "board_id": board_id,
                "status_category": updated.status.category.value,
                "status_name": updated.status.name,
                "issue": updated.model_dump(),
            }
        )

        await clone_recurring_issue_if_needed(
            previous_issue=remote,
            transitioned_issue=updated,
            jira_client=self.jira_client,
            storage=self.storage,
            board_id=board_id,
            broadcast_func=self._broadcast,
        )

    async def _process_rank(
        self,
        outbox_id: int,
        issue_key: str,
        payload: dict[str, Any],
        base_updated_at: str | None = None,
    ) -> None:
        board_id = payload.get("board_id")
        rank_before_key = payload.get("rank_before_key")
        if rank_before_key and is_temp_issue_key(rank_before_key):
            resolved_before = self.storage.resolve_issue_key(rank_before_key)
            rank_before_key = None if is_temp_issue_key(resolved_before) else resolved_before
        rank_after_key = payload.get("rank_after_key")
        if rank_after_key and is_temp_issue_key(rank_after_key):
            resolved_after = self.storage.resolve_issue_key(rank_after_key)
            rank_after_key = None if is_temp_issue_key(resolved_after) else resolved_after
        ranked = await self.jira_client.rank_issue(
            issue_key=issue_key,
            rank_before_key=rank_before_key,
            rank_after_key=rank_after_key,
            target_rank=payload.get("rank") or payload.get("target_rank"),
        )
        self.storage.upsert_issue(ranked)
        self.storage.update_outbox_status(outbox_id, "completed")

        await self._broadcast(
            {
                "event": "issue_ranked",
                "issue_key": ranked.key,
                "board_id": board_id,
                "rank": ranked.rank,
                "issue": ranked.model_dump(),
            }
        )

    async def run_sync_loop(self, stop_event: asyncio.Event) -> None:
        """Continuously drain the outbox queue in the background."""
        logger.info("Starting JiraSyncWorker background loop...")
        backoff = 1.0
        while not stop_event.is_set():
            try:
                processed = await self.process_next_pending()
                if processed:
                    backoff = 1.0
                    # Yield control briefly to allow event loop cooperative scheduling
                    await asyncio.sleep(0.02)
                else:
                    # No pending items or last item failed
                    await asyncio.wait_for(stop_event.wait(), timeout=backoff)
                    backoff = min(backoff * 1.5, 30.0)
            except asyncio.TimeoutError:
                pass
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.error("Unexpected error in JiraSyncWorker loop: %s", exc)
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=backoff)
                except (asyncio.TimeoutError, asyncio.CancelledError):
                    break
