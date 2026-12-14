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
    JiraIssueLink,
    JiraLinkedIssue,
    StatusCategory,
    calculate_recurrence_dates,
    compute_top_rank_and_before_key,
    has_inward_clone_link,
    is_temp_issue_key,
    should_clone_recurring_issue,
)

logger = logging.getLogger(__name__)


def _to_linked_issue(issue: JiraIssue) -> JiraLinkedIssue:
    """Build a minimal ``JiraLinkedIssue`` projection from a ``JiraIssue``."""
    return JiraLinkedIssue(
        id=issue.id,
        key=issue.key,
        summary=issue.summary,
        status=issue.status,
        priority=issue.priority,
        issue_type=issue.issue_type,
        url=issue.url,
    )


def _attach_issue_link(
    issue: JiraIssue,
    *,
    target: JiraIssue,
    relationship: str,
    direction: str,
) -> JiraIssue:
    """Attach a deduplicated ``JiraIssueLink`` to an issue, preserving existing links."""
    existing_links = list(issue.issue_links)
    if any(
        lnk.issue.key == target.key
        and lnk.direction == direction
        and lnk.relationship.lower() == relationship.lower()
        for lnk in existing_links
    ):
        return issue
    new_link = JiraIssueLink(
        id=f"link-{issue.key}-{target.key}",
        relationship=relationship,
        direction=direction,
        issue=_to_linked_issue(target),
    )
    return issue.model_copy(update={"issue_links": [*existing_links, new_link]})


def _extract_project_key(issue_key: str) -> str | None:
    """Extract Jira project key prefix from a real issue key (e.g. 'HOME-123' -> 'HOME')."""
    if not issue_key or "-" not in issue_key:
        return None
    if is_temp_issue_key(issue_key):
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

    # Check both in-memory issue and freshly persisted storage copy for existing inward clone link
    stored_source = storage.get_issue(source_issue.key)
    if has_inward_clone_link(source_issue) or has_inward_clone_link(stored_source):
        logger.info(
            "Recurring task %s already has an inward clone link; skipping duplicate clone",
            source_issue.key,
        )
        return None

    # Atomically claim durable clone-once lock for this source issue key
    if not storage.claim_recurrence_clone(source_issue.key):
        logger.info(
            "Recurring task %s was already claimed/cloned; skipping duplicate clone",
            source_issue.key,
        )
        return None

    jira_created = False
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
        jira_created = True
        try:
            storage.record_recurrence_clone(source_issue.key, cloned.key)
        except Exception as rec_exc:
            logger.warning(
                "Failed to record recurrence clone mapping %s -> %s: %s",
                source_issue.key,
                cloned.key,
                rec_exc,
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

        updated_source: JiraIssue | None = None
        try:
            await jira_client.link_issues(
                inward_issue_key=cloned.key,
                outward_issue_key=source_issue.key,
                link_type="Cloners",
            )
            cloned = _attach_issue_link(
                cloned,
                target=source_issue,
                relationship="clones",
                direction="outward",
            )
            updated_source = _attach_issue_link(
                source_issue,
                target=cloned,
                relationship="is cloned by",
                direction="inward",
            )
        except Exception as link_exc:
            logger.warning(
                "Failed to link recreated recurring task %s -> %s (Cloners): %s",
                cloned.key,
                source_issue.key,
                link_exc,
            )

        storage.upsert_issue(cloned)
        if updated_source is not None:
            storage.upsert_issue(updated_source)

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

            if updated_source is not None:
                source_dict = updated_source.model_dump(mode="json")
                source_event: dict[str, Any] = {
                    "event": "issue_updated",
                    "issue_key": updated_source.key,
                    "status_category": updated_source.status.category.value,
                    "status_name": updated_source.status.name,
                    "issue": source_dict,
                }
                if board_id:
                    source_event["board_id"] = board_id
                if base_url:
                    host = base_url.rstrip("/")
                    source_dashboard_url = f"{host}/task/{updated_source.key}"
                    source_dict["dashboard_url"] = source_dashboard_url
                    source_dict["task_url"] = source_dashboard_url
                    source_event["dashboard_url"] = source_dashboard_url
                await broadcast_func(source_event)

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
        if not jira_created:
            try:
                storage.release_recurrence_clone(source_issue.key)
            except Exception as rel_exc:
                logger.warning(
                    "Failed to release recurrence clone claim for %s: %s",
                    source_issue.key,
                    rel_exc,
                )
        logger.error(
            "Failed to clone recurring issue %s after Done transition: %s",
            source_issue.key,
            exc,
            exc_info=True,
        )
        return None
