"""Pure domain models and aggregation logic for online task completion statistics."""

from __future__ import annotations

import calendar
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from pydantic import BaseModel

from jira_dashboard.domain.models import JiraIssue, JiraUser, parse_iso_timestamp

StatsPeriod = Literal["week", "month"]
UNASSIGNED_FILTER_VALUE = "unassigned"


class AssigneeStats(BaseModel):
    """Task completion breakdown for a single person (or Unassigned)."""

    account_id: str | None = None
    display_name: str
    avatar_url: str | None = None
    total_completed: int
    recurring_completed: int
    one_off_completed: int


class TaskAssigneeCount(BaseModel):
    """Completion count of a grouped task attributed to a single assignee."""

    account_id: str | None = None
    display_name: str
    avatar_url: str | None = None
    count: int


class TaskCountItem(BaseModel):
    """Grouped completion statistics for tasks sharing a normalized summary."""

    summary: str
    count: int
    is_recurring: bool
    recreate_after: str | None = None
    assignees: list[TaskAssigneeCount] = []
    last_completed_at: str | None = None
    sample_issue_key: str | None = None
    sample_issue_url: str | None = None


class TaskStatsResponse(BaseModel):
    """Online-only aggregated task completion statistics for a week or month."""

    period: StatsPeriod
    start_date: str
    end_date: str
    label: str
    assignee_id: str | None = None
    total_completed: int
    recurring_completed: int
    one_off_completed: int
    by_assignee: list[AssigneeStats] = []
    task_counts: list[TaskCountItem] = []
    available_assignees: list[JiraUser] = []


def compute_period_range(
    period: StatsPeriod, anchor_date: date | None = None
) -> tuple[date, date, str]:
    """Compute inclusive (start_date, end_date, human_label) for an ISO week or calendar month."""
    ref = anchor_date or datetime.now(timezone.utc).date()

    if period == "week":
        start = ref - timedelta(days=ref.weekday())
        end = start + timedelta(days=6)
        iso_week = ref.isocalendar().week
        if start.year == end.year and start.month == end.month:
            label = f"{start.strftime('%b')} {start.day} \u2013 {end.day}, {end.year} (W{iso_week})"
        elif start.year == end.year:
            label = (
                f"{start.strftime('%b')} {start.day} \u2013 "
                f"{end.strftime('%b')} {end.day}, {end.year} (W{iso_week})"
            )
        else:
            label = (
                f"{start.strftime('%b')} {start.day}, {start.year} \u2013 "
                f"{end.strftime('%b')} {end.day}, {end.year} (W{iso_week})"
            )
        return start, end, label

    if period == "month":
        last_day = calendar.monthrange(ref.year, ref.month)[1]
        start = date(ref.year, ref.month, 1)
        end = date(ref.year, ref.month, last_day)
        label = start.strftime("%B %Y")
        return start, end, label

    raise ValueError(f"Unsupported period: {period!r}. Expected 'week' or 'month'.")


def get_issue_completion_timestamp(issue: JiraIssue) -> str:
    """Return the canonical completion timestamp string for a Done issue."""
    if issue.resolved_at and issue.resolved_at.strip():
        return issue.resolved_at
    return issue.updated_at


def get_issue_completion_date(issue: JiraIssue) -> date | None:
    """Extract the UTC calendar date when an issue was completed."""
    ts = get_issue_completion_timestamp(issue)
    epoch = parse_iso_timestamp(ts)
    if epoch <= 0.0:
        return None
    return datetime.fromtimestamp(epoch, tz=timezone.utc).date()


def is_recurring_issue(issue: JiraIssue) -> bool:
    """Return True if the issue is configured with a recurrence interval."""
    return bool(issue.recreate_after and issue.recreate_after.strip())


def _normalize_summary(summary: str) -> str:
    """Normalize summary text for grouping recurring task completions."""
    return " ".join(summary.strip().split()).lower()


def aggregate_task_stats(
    issues: list[JiraIssue],
    period: StatsPeriod,
    start_date: date,
    end_date: date,
    label: str,
    assignee_id: str | None = None,
    available_assignees: list[JiraUser] | None = None,
) -> TaskStatsResponse:
    """Aggregate completed Jira issues into period, person, and grouped task counts."""
    normalized_filter: str | None = None
    if assignee_id is not None:
        cleaned = assignee_id.strip()
        if cleaned and cleaned.lower() != "all":
            normalized_filter = cleaned

    # Keep available assignees populated even if a person has 0 tasks in the filtered window
    assignee_pool: dict[str, JiraUser] = {}
    for user in available_assignees or []:
        if user.account_id:
            assignee_pool[user.account_id] = user

    in_range_done: list[JiraIssue] = []
    for issue in issues:
        if not issue.is_done():
            continue
        comp_date = get_issue_completion_date(issue)
        if comp_date is None or not (start_date <= comp_date <= end_date):
            continue
        if issue.assignee and issue.assignee.account_id:
            assignee_pool.setdefault(issue.assignee.account_id, issue.assignee)
        in_range_done.append(issue)

    # Apply optional person filter
    filtered_issues: list[JiraIssue] = []
    for issue in in_range_done:
        if normalized_filter is None:
            filtered_issues.append(issue)
        elif normalized_filter.lower() == UNASSIGNED_FILTER_VALUE:
            if issue.assignee is None:
                filtered_issues.append(issue)
        else:
            if issue.assignee is not None and issue.assignee.account_id == normalized_filter:
                filtered_issues.append(issue)

    total_completed = len(filtered_issues)
    recurring_completed = 0
    one_off_completed = 0

    # Per-person aggregation
    person_buckets: dict[str, dict[str, object]] = {}
    # Grouped task aggregation by normalized summary
    task_groups: dict[str, dict[str, object]] = {}

    for issue in filtered_issues:
        recurring = is_recurring_issue(issue)
        if recurring:
            recurring_completed += 1
        else:
            one_off_completed += 1

        # Person bucket key (prefer canonical display_name/avatar from assignee_pool)
        if issue.assignee and issue.assignee.account_id:
            p_key = issue.assignee.account_id
            p_account_id: str | None = issue.assignee.account_id
            canonical = assignee_pool.get(p_account_id)
            p_name = canonical.display_name if canonical else issue.assignee.display_name
            p_avatar = (
                canonical.avatar_url
                if canonical and canonical.avatar_url
                else issue.assignee.avatar_url
            )
        elif issue.assignee:
            p_key = f"name:{issue.assignee.display_name.strip().lower()}"
            p_account_id = None
            p_name = issue.assignee.display_name
            p_avatar = issue.assignee.avatar_url
        else:
            p_key = UNASSIGNED_FILTER_VALUE
            p_account_id = None
            p_name = "Unassigned"
            p_avatar = None

        if p_key not in person_buckets:
            person_buckets[p_key] = {
                "account_id": p_account_id,
                "display_name": p_name,
                "avatar_url": p_avatar,
                "total": 0,
                "recurring": 0,
                "one_off": 0,
            }
        pb = person_buckets[p_key]
        pb["total"] = int(pb["total"]) + 1  # type: ignore[arg-type]
        if recurring:
            pb["recurring"] = int(pb["recurring"]) + 1  # type: ignore[arg-type]
        else:
            pb["one_off"] = int(pb["one_off"]) + 1  # type: ignore[arg-type]

        # Task group bucket
        clean_summary = " ".join(issue.summary.strip().split()) or issue.key
        g_key = _normalize_summary(clean_summary)
        comp_ts = get_issue_completion_timestamp(issue)
        comp_epoch = parse_iso_timestamp(comp_ts)

        if g_key not in task_groups:
            cleaned_interval = (
                issue.recreate_after.strip() if recurring and issue.recreate_after else None
            )
            task_groups[g_key] = {
                "summary": clean_summary,
                "count": 0,
                "is_recurring": recurring,
                "recreate_after": cleaned_interval,
                "assignees": {},
                "last_epoch": comp_epoch,
                "last_completed_at": comp_ts,
                "sample_issue_key": issue.key,
                "sample_issue_url": issue.url,
            }
        tg = task_groups[g_key]
        tg["count"] = int(tg["count"]) + 1  # type: ignore[arg-type]
        if recurring:
            tg["is_recurring"] = True
            if issue.recreate_after and issue.recreate_after.strip():
                tg["recreate_after"] = issue.recreate_after.strip()
        if comp_epoch >= float(tg["last_epoch"]):  # type: ignore[arg-type]
            tg["last_epoch"] = comp_epoch
            tg["last_completed_at"] = comp_ts
            tg["sample_issue_key"] = issue.key
            tg["sample_issue_url"] = issue.url
            # Keep clean display summary from latest occurrence
            if clean_summary:
                tg["summary"] = clean_summary

        group_assignees: dict[str, dict[str, object]] = tg["assignees"]  # type: ignore[assignment]
        if p_key not in group_assignees:
            group_assignees[p_key] = {
                "account_id": p_account_id,
                "display_name": p_name,
                "avatar_url": p_avatar,
                "count": 0,
            }
        group_assignees[p_key]["count"] = int(group_assignees[p_key]["count"]) + 1  # type: ignore[arg-type]

    by_assignee = [
        AssigneeStats(
            account_id=pb["account_id"],  # type: ignore[arg-type]
            display_name=str(pb["display_name"]),
            avatar_url=pb["avatar_url"],  # type: ignore[arg-type]
            total_completed=int(pb["total"]),  # type: ignore[arg-type]
            recurring_completed=int(pb["recurring"]),  # type: ignore[arg-type]
            one_off_completed=int(pb["one_off"]),  # type: ignore[arg-type]
        )
        for pb in person_buckets.values()
    ]
    by_assignee.sort(key=lambda item: (-item.total_completed, item.display_name.lower()))

    task_counts: list[TaskCountItem] = []
    for tg in task_groups.values():
        raw_assignees: dict[str, dict[str, object]] = tg["assignees"]  # type: ignore[assignment]
        assignee_list = [
            TaskAssigneeCount(
                account_id=a["account_id"],  # type: ignore[arg-type]
                display_name=str(a["display_name"]),
                avatar_url=a["avatar_url"],  # type: ignore[arg-type]
                count=int(a["count"]),  # type: ignore[arg-type]
            )
            for a in raw_assignees.values()
        ]
        assignee_list.sort(key=lambda a: (-a.count, a.display_name.lower()))

        task_counts.append(
            TaskCountItem(
                summary=str(tg["summary"]),
                count=int(tg["count"]),  # type: ignore[arg-type]
                is_recurring=bool(tg["is_recurring"]),
                recreate_after=tg["recreate_after"],  # type: ignore[arg-type]
                assignees=assignee_list,
                last_completed_at=str(tg["last_completed_at"]) if tg["last_completed_at"] else None,
                sample_issue_key=str(tg["sample_issue_key"]) if tg["sample_issue_key"] else None,
                sample_issue_url=str(tg["sample_issue_url"]) if tg["sample_issue_url"] else None,
            )
        )
    task_counts.sort(key=lambda item: (-item.count, not item.is_recurring, item.summary.lower()))

    sorted_available = sorted(
        assignee_pool.values(),
        key=lambda u: u.display_name.lower(),
    )

    return TaskStatsResponse(
        period=period,
        start_date=start_date.isoformat(),
        end_date=end_date.isoformat(),
        label=label,
        assignee_id=normalized_filter,
        total_completed=total_completed,
        recurring_completed=recurring_completed,
        one_off_completed=one_off_completed,
        by_assignee=by_assignee,
        task_counts=task_counts,
        available_assignees=sorted_available,
    )
