"""Shared recurring-task cloning service invoked on user-initiated Done transitions.

Used by both the background sync worker (UI HTTP transitions/updates) and the MCP
server handler (``home_tasks_transition_task`` / ``home_tasks_edit_task``).
Explicitly NEVER invoked by ``JiraWebhookProcessor`` or background polling.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import date
from typing import Any

from jira_dashboard.adapters.jira_client import JiraClientProtocol
from jira_dashboard.adapters.storage_protocol import StorageProtocol
from jira_dashboard.domain import (
    JiraIssue,
    StatusCategory,
    calculate_recurrence_dates,
    compute_top_rank_and_before_key,
    should_clone_recurring_issue,
)

logger = logging.getLogger(__name__)


def _extract_project_key(issue_key: str) -> str | None:
    """Extract Jira project key prefix from a real issue key (e.g. 'HOME-123' -> 'HOME')."""
    if not issue_key or "-" not in issue_key:
        return None
    if issue_key.startswith("TEMP-") or "-TEMP-" in issue_key:
        return None
    return issue_key.split("-", 1)[0].upper()


def _resolve_initial_todo_status_name(
    *,
    storage: StorageProtocol,
    board_id: str | None,
    project_key: str | None,
    previous_issue: JiraIssue | None,
    existing_issues: list[JiraIssue],
) -> str | None:
    """Resolve the active non-Backlog TODO status name (e.g. 'Ready' or 'To Do')."""
    for candidate_board_id in (board_id, project_key):
        if not candidate_board_id:
            continue
        try:
            meta = storage.get_board_meta(candidate_board_id)
        except Exception:
            meta = None
        if meta and meta.get("columns"):
            for col in meta["columns"]:
                if col.category == StatusCategory.TODO and col.name.strip().lower() != "backlog":
                    return col.name

    if (
        previous_issue is not None
        and previous_issue.status.category == StatusCategory.TODO
        and previous_issue.status.name.strip().lower() != "backlog"
    ):
        return previous_issue.status.name

    for issue in existing_issues:
        if (
            issue.status.category == StatusCategory.TODO
            and issue.status.name.strip().lower() != "backlog"
        ):
            return issue.status.name

    return None


async def clone_recurring_issue_if_needed(
    *,
    previous_issue: JiraIssue | None,
    transitioned_issue: JiraIssue,
    jira_client: JiraClientProtocol,
    storage: StorageProtocol,
    board_id: str | None = None,
    broadcast_func: Callable[[dict[str, Any]], Awaitable[None]] | None = None,
    on_issue_created: Callable[[JiraIssue], Any] | None = None,
    base_url: str = "",
    today: date | None = None,
) -> JiraIssue | None:
    """Clone a recurring task preserving its original priority and ranking it at the top on Done.

    Returns the newly created ``JiraIssue`` if a clone was created, or ``None`` if
    the transition does not qualify for recurrence or if creation failed (errors are
    logged and never break the originating Done transition).
    """
    if not should_clone_recurring_issue(previous_issue, transitioned_issue):
        return None

    next_dates = calculate_recurrence_dates(
        recreate_after=transitioned_issue.recreate_after,
        start_date=transitioned_issue.start_date,
        due_date=transitioned_issue.due_date,
        today=today,
    )
    if next_dates is None:
        return None

    source_issue = transitioned_issue
    project_key = _extract_project_key(source_issue.key)

    try:
        existing_issues = storage.get_issues()
        if not existing_issues:
            try:
                existing_issues = await jira_client.get_board_issues(board_id or project_key or "1")
            except Exception:
                existing_issues = []

        top_rank, rank_before_key = compute_top_rank_and_before_key(existing_issues)
        initial_status_name = _resolve_initial_todo_status_name(
            storage=storage,
            board_id=board_id,
            project_key=project_key,
            previous_issue=previous_issue,
            existing_issues=existing_issues,
        )

        cloned = await jira_client.create_issue(
            summary=source_issue.summary,
            description=source_issue.description,
            issue_type=source_issue.issue_type,
            priority=source_issue.priority,
            status_category=StatusCategory.TODO,
            status_name=initial_status_name,
            assignee_name=source_issue.assignee.display_name if source_issue.assignee else None,
            assignee_account_id=(
                source_issue.assignee.account_id if source_issue.assignee else None
            ),
            story_points=source_issue.story_points,
            due_date=next_dates.due_date,
            start_date=next_dates.start_date,
            recreate_after=source_issue.recreate_after,
            board_id=board_id,
            project_key=project_key,
            rank=top_rank,
            rank_before_key=rank_before_key,
        )

        if top_rank and (not cloned.rank or cloned.rank > top_rank):
            if rank_before_key:
                try:
                    cloned = await jira_client.rank_issue(
                        cloned.key,
                        rank_before_key=rank_before_key,
                        target_rank=top_rank,
                    )
                except Exception as rank_exc:
                    logger.debug(
                        "Post-clone ranking for %s skipped/failed: %s",
                        cloned.key,
                        rank_exc,
                    )
            if not cloned.rank or cloned.rank > top_rank:
                cloned = cloned.model_copy(update={"rank": top_rank})

        storage.upsert_issue(cloned)

        if on_issue_created is not None:
            cb_res = on_issue_created(cloned)
            if asyncio.iscoroutine(cb_res):
                await cb_res

        if broadcast_func is not None:
            issue_dict = cloned.model_dump(mode="json")
            event_payload: dict[str, Any] = {
                "event": "issue_created",
                "issue_key": cloned.key,
                "status_category": cloned.status.category.value,
                "status_name": cloned.status.name,
                "issue": issue_dict,
            }
            if board_id:
                event_payload["board_id"] = board_id
            if base_url:
                host = base_url.rstrip("/")
                dashboard_url = f"{host}/task/{cloned.key}"
                issue_dict["dashboard_url"] = dashboard_url
                issue_dict["task_url"] = dashboard_url
                event_payload["dashboard_url"] = dashboard_url
            await broadcast_func(event_payload)

        logger.info(
            "Recreated recurring task %s -> %s (priority=%s, start=%s, due=%s, rank=%s)",
            source_issue.key,
            cloned.key,
            cloned.priority.value,
            cloned.start_date,
            cloned.due_date,
            cloned.rank,
        )
        return cloned
    except Exception as exc:
        logger.error(
            "Failed to clone recurring issue %s after Done transition: %s",
            source_issue.key,
            exc,
            exc_info=True,
        )
        return None
