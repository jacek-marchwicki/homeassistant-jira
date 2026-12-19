"""Jira API Client Abstraction & Fake Implementation.

Provides clean architecture boundaries isolating external Jira APIs behind
a protocol interface, with a full-fidelity in-memory fake client for testing
and local simulation.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any, Protocol

from jira_dashboard.domain import (
    BoardColumn,
    IssueType,
    JiraComment,
    JiraIssue,
    JiraIssueLink,
    JiraLinkedIssue,
    JiraStatus,
    JiraTransition,
    JiraUser,
    Priority,
    StatusCategory,
    compute_top_rank_and_before_key,
    get_issue_completion_date,
    infer_status_category,
    issue_sort_key,
)

logger = logging.getLogger(__name__)

# Canonical status definitions
STATUS_MAP: dict[StatusCategory, JiraStatus] = {
    StatusCategory.TODO: JiraStatus(id="1", name="To Do", category=StatusCategory.TODO),
    StatusCategory.IN_PROGRESS: JiraStatus(
        id="2", name="In Progress", category=StatusCategory.IN_PROGRESS
    ),
    StatusCategory.IN_REVIEW: JiraStatus(
        id="3", name="In Review", category=StatusCategory.IN_REVIEW
    ),
    StatusCategory.DONE: JiraStatus(id="4", name="Done", category=StatusCategory.DONE),
    StatusCategory.BLOCKED: JiraStatus(id="5", name="Blocked", category=StatusCategory.BLOCKED),
}

STATUS_BACKLOG = JiraStatus(id="0", name="Backlog", category=StatusCategory.TODO)

DEFAULT_COLUMNS: list[BoardColumn] = [
    BoardColumn(id="col-todo", name="To Do", category=StatusCategory.TODO, status_ids=["1"]),
    BoardColumn(
        id="col-inprogress",
        name="In Progress",
        category=StatusCategory.IN_PROGRESS,
        status_ids=["2"],
    ),
    BoardColumn(
        id="col-inreview",
        name="In Review",
        category=StatusCategory.IN_REVIEW,
        status_ids=["3"],
    ),
    BoardColumn(id="col-done", name="Done", category=StatusCategory.DONE, status_ids=["4"]),
]

DEFAULT_SEED_ISSUES: list[JiraIssue] = [
    JiraIssue(
        id="101",
        key="PROJ-101",
        summary="Configure Home Assistant Ingress dynamic proxy support",
        url="https://jira.example.com/browse/PROJ-101",
        issue_type=IssueType.TASK,
        priority=Priority.HIGH,
        status=STATUS_MAP[StatusCategory.TODO],
        assignee=JiraUser(
            account_id="usr-1",
            display_name="Jacek Marchwicki",
            avatar_url=None,
        ),
        story_points=5.0,
        recreate_after="1w",
        rank="0|i00001:",
        created_at="2026-10-01T09:00:00Z",
        updated_at="2026-10-04T22:30:00Z",
        issue_links=[
            JiraIssueLink(
                id="link-101-98",
                relationship="is cloned by",
                direction="inward",
                issue=JiraLinkedIssue(
                    id="98",
                    key="PROJ-98",
                    summary="Design system tokens with Home Assistant theme bridging",
                    status=STATUS_MAP[StatusCategory.IN_PROGRESS],
                    priority=Priority.HIGHEST,
                    issue_type=IssueType.STORY,
                    url="https://jira.example.com/browse/PROJ-98",
                ),
            ),
            JiraIssueLink(
                id="link-101-85",
                relationship="blocks",
                direction="outward",
                issue=JiraLinkedIssue(
                    id="85",
                    key="PROJ-85",
                    summary="Jira webhook ingestion & signature validation engine",
                    status=STATUS_MAP[StatusCategory.IN_REVIEW],
                    priority=Priority.MEDIUM,
                    issue_type=IssueType.TASK,
                    url="https://jira.example.com/browse/PROJ-85",
                ),
            ),
        ],
    ),
    JiraIssue(
        id="98",
        key="PROJ-98",
        summary="Design system tokens with Home Assistant theme bridging",
        url="https://jira.example.com/browse/PROJ-98",
        issue_type=IssueType.STORY,
        priority=Priority.HIGHEST,
        status=STATUS_MAP[StatusCategory.IN_PROGRESS],
        assignee=JiraUser(
            account_id="usr-2",
            display_name="Alex Lead",
            avatar_url=None,
        ),
        story_points=5.0,
        rank="0|i00002:",
        created_at="2026-10-01T09:30:00Z",
        updated_at="2026-10-04T22:40:00Z",
        issue_links=[
            JiraIssueLink(
                id="link-98-101",
                relationship="clones",
                direction="outward",
                issue=JiraLinkedIssue(
                    id="101",
                    key="PROJ-101",
                    summary="Configure Home Assistant Ingress dynamic proxy support",
                    status=STATUS_MAP[StatusCategory.TODO],
                    priority=Priority.HIGH,
                    issue_type=IssueType.TASK,
                    url="https://jira.example.com/browse/PROJ-101",
                ),
            ),
        ],
    ),
    JiraIssue(
        id="85",
        key="PROJ-85",
        summary="Jira webhook ingestion & signature validation engine",
        url="https://jira.example.com/browse/PROJ-85",
        issue_type=IssueType.TASK,
        priority=Priority.MEDIUM,
        status=STATUS_MAP[StatusCategory.IN_REVIEW],
        assignee=None,
        story_points=8.0,
        rank="0|i00003:",
        created_at="2026-10-01T10:00:00Z",
        updated_at="2026-10-04T22:45:00Z",
    ),
    JiraIssue(
        id="72",
        key="PROJ-72",
        summary="Project scaffold & business requirements definition",
        url="https://jira.example.com/browse/PROJ-72",
        issue_type=IssueType.STORY,
        priority=Priority.LOW,
        status=STATUS_MAP[StatusCategory.DONE],
        assignee=JiraUser(
            account_id="usr-1",
            display_name="Jacek Marchwicki",
            avatar_url=None,
        ),
        story_points=2.0,
        rank="0|i00004:",
        created_at="2026-10-01T08:00:00Z",
        updated_at="2026-10-04T22:50:00Z",
    ),
    JiraIssue(
        id="104",
        key="PROJ-104",
        summary="Setup WebSocket broadcast client for live browser pushes",
        url="https://jira.example.com/browse/PROJ-104",
        issue_type=IssueType.TASK,
        priority=Priority.MEDIUM,
        status=STATUS_BACKLOG,
        assignee=None,
        story_points=3.0,
        rank="0|i00005:",
        created_at="2026-10-02T11:00:00Z",
        updated_at="2026-10-04T22:35:00Z",
    ),
    JiraIssue(
        id="105",
        key="PROJ-105",
        summary="Support custom JQL query filters in Home Assistant sidebar",
        url="https://jira.example.com/browse/PROJ-105",
        issue_type=IssueType.EPIC,
        priority=Priority.LOW,
        status=STATUS_BACKLOG,
        assignee=JiraUser(
            account_id="usr-1",
            display_name="Jacek Marchwicki",
            avatar_url=None,
        ),
        story_points=3.0,
        recreate_after="2y!",
        rank="0|i00006:",
        created_at="2026-10-02T11:30:00Z",
        updated_at="2026-10-04T22:55:00Z",
    ),
]

DEFAULT_SEED_COMMENTS: dict[str, list[JiraComment]] = {
    "PROJ-101": [
        JiraComment(
            id="c-1",
            author=JiraUser(
                account_id="usr-1",
                display_name="Jacek Marchwicki",
                avatar_url=None,
            ),
            body="Verified Ingress headers and root_path behavior on Home Assistant 2026.10.",
            created="2026-10-04T22:35:00Z",
            updated=None,
        ),
        JiraComment(
            id="c-2",
            author=JiraUser(
                account_id="usr-2",
                display_name="Alex Lead",
                avatar_url=None,
            ),
            body="Ensure reverse proxy query parameters and WebSockets upgrade cleanly.",
            created="2026-10-04T22:45:00Z",
            updated=None,
        ),
    ]
}


class JiraClientProtocol(Protocol):
    """Protocol defining the operations supported by Jira API clients."""

    async def get_board_issues(self, board_id: str) -> list[JiraIssue]:
        """Fetch all issues for a given board."""
        ...

    async def get_board_columns(self, board_id: str) -> list[BoardColumn]:
        """Fetch workflow columns for a given board or project."""
        ...

    async def get_issue(self, issue_key: str) -> JiraIssue | None:
        """Fetch a single issue by key."""
        ...

    async def get_transitions(self, issue_key: str) -> list[JiraTransition]:
        """Fetch available workflow transitions for an issue."""
        ...

    async def transition_issue(
        self,
        issue_key: str,
        target_category: StatusCategory | None = None,
        target_status: str | None = None,
        target_status_id: str | None = None,
        transition_id: str | None = None,
        allow_category_fallback: bool = False,
    ) -> JiraIssue:
        """Transition an issue to a new status category, status name/ID, or transition ID."""
        ...

    async def update_issue(
        self,
        issue_key: str,
        summary: str | None = None,
        description: str | None = None,
        issue_type: IssueType | None = None,
        priority: Priority | None = None,
        status_category: StatusCategory | None = None,
        status_name: str | None = None,
        status_id: str | None = None,
        transition_id: str | None = None,
        assignee_name: str | None = None,
        assignee_account_id: str | None = None,
        story_points: float | None = None,
        due_date: str | None = None,
        start_date: str | None = None,
        recreate_after: str | None = None,
    ) -> JiraIssue:
        """Update fields on an existing issue."""
        ...

    async def create_issue(
        self,
        summary: str,
        description: str | None = None,
        issue_type: IssueType = IssueType.TASK,
        priority: Priority = Priority.MEDIUM,
        status_category: StatusCategory = StatusCategory.TODO,
        status_name: str | None = None,
        status_id: str | None = None,
        assignee_name: str | None = None,
        assignee_account_id: str | None = None,
        story_points: float | None = None,
        due_date: str | None = None,
        start_date: str | None = None,
        recreate_after: str | None = None,
        board_id: str | None = None,
        project_key: str | None = None,
        rank: str | None = None,
        rank_before_key: str | None = None,
    ) -> JiraIssue:
        """Create a new Jira issue."""
        ...

    async def get_comments(self, issue_key: str) -> list[JiraComment]:
        """Fetch comments for a given issue."""
        ...

    async def add_comment(
        self, issue_key: str, body: str, author_name: str | None = None
    ) -> JiraComment:
        """Add a comment to an issue."""
        ...

    async def update_comment(self, issue_key: str, comment_id: str, body: str) -> JiraComment:
        """Update a comment on an issue."""
        ...

    async def delete_comment(self, issue_key: str, comment_id: str) -> bool:
        """Delete a comment on an issue."""
        ...

    async def delete_issue(self, issue_key: str) -> bool:
        """Delete an issue from Jira."""
        ...

    async def rank_issue(
        self,
        issue_key: str,
        rank_before_key: str | None = None,
        rank_after_key: str | None = None,
        target_rank: str | None = None,
    ) -> JiraIssue:
        """Rank an issue relative to other issues or set its rank value."""
        ...

    async def link_issues(
        self,
        inward_issue_key: str,
        outward_issue_key: str,
        link_type: str = "Cloners",
    ) -> None:
        """Create a bidirectional issue link between two Jira issues.

        Follows Jira Cloud REST API v3 ``POST /rest/api/3/issueLink`` semantics:
        ``inwardIssue`` performs the outward verb (e.g. ``clones``) on
        ``outwardIssue`` (which receives the inward verb, e.g. ``is cloned by``).
        """
        ...

    async def process_webhook(self, payload: dict[str, Any]) -> JiraIssue | None:
        """Parse and apply an incoming Jira webhook payload."""
        ...

    async def register_webhook(
        self,
        url: str,
        events: list[str] | None = None,
        jql_filter: str | None = None,
    ) -> dict[str, Any]:
        """Register a dynamic webhook with Jira REST API."""
        ...

    async def get_webhooks(self) -> list[dict[str, Any]]:
        """List registered dynamic webhooks from Jira REST API."""
        ...

    async def delete_webhook(self, webhook_id: int | str) -> bool:
        """Delete a dynamic webhook from Jira REST API."""
        ...

    async def get_assignable_users(
        self, board_id: str | None = None, project_key: str | None = None
    ) -> list[JiraUser]:
        """Fetch assignable Jira users for a project or board."""
        ...

    async def get_completed_issues(
        self,
        board_id: str,
        start_date: str,
        end_date: str,
    ) -> list[JiraIssue]:
        """Fetch completed (Done) issues within an inclusive YYYY-MM-DD date range."""
        ...


class JiraAPIError(Exception):
    """Exception raised when Jira operations fail."""

    def __init__(self, message: str, status_code: int = 500) -> None:
        super().__init__(message)
        self.status_code = status_code


def _build_fake_historical_completed_issues(today: date | None = None) -> list[JiraIssue]:
    """Generate realistic completed recurring and one-off issues relative to today for fake mode."""
    ref = today or datetime.now(timezone.utc).date()
    jacek = JiraUser(account_id="usr-1", display_name="Jacek Marchwicki", avatar_url=None)
    alex = JiraUser(account_id="usr-2", display_name="Alex Lead", avatar_url=None)
    done_status = STATUS_MAP[StatusCategory.DONE]

    entries: list[tuple[int, str, JiraUser | None, str | None]] = [
        # Daily recurring: Empty dishwasher
        (0, "Empty dishwasher", jacek, "1d"),
        (1, "Empty dishwasher", alex, "1d"),
        (2, "Empty dishwasher", jacek, "1d"),
        (3, "Empty dishwasher", jacek, "1d"),
        (5, "Empty dishwasher", alex, "1d"),
        (8, "Empty dishwasher", jacek, "1d"),
        (12, "Empty dishwasher", alex, "1d"),
        (16, "Empty dishwasher", jacek, "1d"),
        (20, "Empty dishwasher", alex, "1d"),
        (35, "Empty dishwasher", jacek, "1d"),
        # 2-day recurring: Take out trash
        (0, "Take out trash", alex, "2d"),
        (3, "Take out trash", jacek, "2d"),
        (7, "Take out trash", alex, "2d"),
        (14, "Take out trash", jacek, "2d"),
        (33, "Take out trash", alex, "2d"),
        # Weekly recurring: Water plants
        (1, "Water plants", alex, "1w"),
        (8, "Water plants", alex, "1w"),
        (15, "Water plants", alex, "1w"),
        (36, "Water plants", alex, "1w"),
        # Weekly recurring: Vacuum living room
        (2, "Vacuum living room", jacek, "1w"),
        (9, "Vacuum living room", jacek, "1w"),
        (37, "Vacuum living room", jacek, "1w"),
        # One-off tasks
        (0, "Replace kitchen water filter", jacek, None),
        (4, "Fix hallway light switch", alex, None),
        (2, "Order coffee beans", None, None),
        (34, "Organize garage shelves", jacek, None),
    ]

    result: list[JiraIssue] = []
    for idx, (days_ago, summary, assignee, recreate_after) in enumerate(entries, start=1001):
        comp_day = ref - timedelta(days=days_ago)
        ts = f"{comp_day.isoformat()}T12:00:00Z"
        key = f"HIST-{idx}"
        result.append(
            JiraIssue(
                id=str(idx),
                key=key,
                summary=summary,
                url=f"https://jira.example.com/browse/{key}",
                issue_type=IssueType.TASK,
                priority=Priority.MEDIUM,
                status=done_status,
                assignee=assignee,
                recreate_after=recreate_after,
                created_at=ts,
                updated_at=ts,
                resolved_at=ts,
            )
        )
    return result


class FakeJiraClient:
    """High-fidelity test double simulating Jira Cloud REST APIs and webhooks.

    Maintains in-memory issues, validates state transitions, parses webhooks,
    and supports simulated failures to verify optimistic UI rollbacks.
    """

    def __init__(self, initial_issues: list[JiraIssue] | None = None) -> None:
        import os

        if initial_issues is not None:
            seed = initial_issues
        elif os.environ.get("JIRA_USE_FAKE") == "1":
            seed = DEFAULT_SEED_ISSUES
        else:
            seed = []

        self._issues = {issue.key: issue.model_copy(deep=True) for issue in seed}
        if "PROJ-72" in self._issues:
            self._issues["PROJ-72"] = self._issues["PROJ-72"].model_copy(
                update={"updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
            )
        self._historical_completed: list[JiraIssue] = (
            _build_fake_historical_completed_issues()
            if (initial_issues is None and os.environ.get("JIRA_USE_FAKE") == "1")
            else []
        )
        self._comments: dict[str, list[JiraComment]] = (
            {k: [c.model_copy(deep=True) for c in v] for k, v in DEFAULT_SEED_COMMENTS.items()}
            if os.environ.get("JIRA_USE_FAKE") == "1"
            else {}
        )
        self._webhooks: dict[str, dict[str, Any]] = {}
        self._webhook_seq: int = 0
        self.auto_dispatch_webhooks: bool = True
        self.simulate_failure: bool = False
        self.simulate_transition_failure: bool = False
        self.simulate_board_failure: bool = False
        self.simulate_rejection: bool = False
        self.failure_status_code: int = 500
        self.failure_message: str = "Simulated Jira API failure"

    def reset(self) -> None:
        """Reset in-memory issues and simulated failure flags to initial seed state."""
        import os

        seed = DEFAULT_SEED_ISSUES if os.environ.get("JIRA_USE_FAKE") == "1" else []
        self._issues = {issue.key: issue.model_copy(deep=True) for issue in seed}
        if "PROJ-72" in self._issues:
            self._issues["PROJ-72"] = self._issues["PROJ-72"].model_copy(
                update={"updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
            )
        self._historical_completed = (
            _build_fake_historical_completed_issues()
            if os.environ.get("JIRA_USE_FAKE") == "1"
            else []
        )
        self._comments = (
            {k: [c.model_copy(deep=True) for c in v] for k, v in DEFAULT_SEED_COMMENTS.items()}
            if os.environ.get("JIRA_USE_FAKE") == "1"
            else {}
        )
        self._webhooks.clear()
        self._webhook_seq = 0
        self.auto_dispatch_webhooks = True
        self.simulate_failure = False
        self.simulate_transition_failure = False
        self.simulate_board_failure = False
        self.simulate_rejection = False
        self.failure_status_code = 500
        self.failure_message = "Simulated Jira API failure"

    def set_simulate_failure(
        self,
        enable: bool,
        status_code: int = 500,
        message: str = "Simulated Jira API failure",
        target: str = "all",
    ) -> None:
        """Configure whether subsequent Jira operations should simulate failures."""
        self.simulate_failure = enable
        self.simulate_transition_failure = enable if target in {"all", "transition"} else False
        self.simulate_board_failure = enable if target in {"all", "board"} else False
        self.simulate_rejection = enable if target in {"reject", "transition_reject"} else False
        self.failure_status_code = status_code
        self.failure_message = message

    async def get_board_issues(self, board_id: str) -> list[JiraIssue]:
        """Return all in-memory issues."""
        if self.simulate_board_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        return list(self._issues.values())

    async def get_completed_issues(
        self,
        board_id: str,
        start_date: str,
        end_date: str,
    ) -> list[JiraIssue]:
        """Return completed (Done) issues within an inclusive YYYY-MM-DD date range."""
        if self.simulate_board_failure or self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)

        start = date.fromisoformat(start_date)
        end = date.fromisoformat(end_date)

        combined: dict[str, JiraIssue] = {}
        for issue in self._historical_completed:
            if issue.is_done():
                combined[issue.key] = issue
        for issue in self._issues.values():
            if issue.is_done():
                combined[issue.key] = issue

        matched: list[JiraIssue] = []
        for issue in combined.values():
            comp_date = get_issue_completion_date(issue)
            if comp_date is not None and start <= comp_date <= end:
                matched.append(issue)
        return matched

    async def get_board_columns(self, board_id: str) -> list[BoardColumn]:
        """Return default workflow columns."""
        if self.simulate_board_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        return list(DEFAULT_COLUMNS)

    async def get_issue(self, issue_key: str) -> JiraIssue | None:
        """Return issue by key or None."""
        if self.simulate_board_failure or self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        return self._issues.get(issue_key)

    async def get_transitions(self, issue_key: str) -> list[JiraTransition]:
        """Return available in-memory workflow transitions for an issue."""
        if self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        issue = self._issues.get(issue_key)
        if not issue:
            raise JiraAPIError(f"Issue {issue_key} not found", status_code=404)
        all_statuses = [STATUS_BACKLOG, *STATUS_MAP.values()]
        return [JiraTransition(id=f"tr-{s.id}", name=s.name, to_status=s) for s in all_statuses]

    async def transition_issue(
        self,
        issue_key: str,
        target_category: StatusCategory | None = None,
        target_status: str | None = None,
        target_status_id: str | None = None,
        transition_id: str | None = None,
        allow_category_fallback: bool = False,
    ) -> JiraIssue:
        """Transition issue to target category, status name/ID, or transition ID."""
        if self.simulate_transition_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)

        issue = self._issues.get(issue_key)
        if not issue:
            raise JiraAPIError(f"Issue {issue_key} not found", status_code=404)

        new_status: JiraStatus | None = None
        if transition_id:
            for s in [STATUS_BACKLOG, *STATUS_MAP.values()]:
                if f"tr-{s.id}" == transition_id or s.id == transition_id:
                    new_status = s
                    break

        if new_status is None and (target_status or target_status_id):
            matched_cat = target_category
            if not matched_cat and target_status:
                matched_cat = infer_status_category(target_status)
            elif not matched_cat and target_status_id:
                for s in [STATUS_BACKLOG, *STATUS_MAP.values()]:
                    if s.id == target_status_id:
                        matched_cat = s.category
                        break

            resolved_name = target_status
            if not resolved_name and target_status_id:
                for s in [STATUS_BACKLOG, *STATUS_MAP.values()]:
                    if s.id == target_status_id:
                        resolved_name = s.name
                        break
            new_status = JiraStatus(
                id=target_status_id or target_status or "status-1",
                name=resolved_name or target_status_id or "Unknown",
                category=matched_cat or StatusCategory.TODO,
            )
        elif new_status is None and target_category:
            new_status = STATUS_MAP.get(target_category)
            if not new_status:
                raise JiraAPIError(f"Invalid target category: {target_category}", status_code=400)
        elif new_status is None:
            raise JiraAPIError(
                "Either target_category, target_status, target_status_id, "
                "or transition_id must be provided",
                status_code=400,
            )

        # Update in-memory issue
        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        updated_issue = issue.model_copy(update={"status": new_status, "updated_at": now_iso})
        self._issues[issue_key] = updated_issue
        self._trigger_webhook_safely("jira:issue_updated", updated_issue)
        return updated_issue

    async def rank_issue(
        self,
        issue_key: str,
        rank_before_key: str | None = None,
        rank_after_key: str | None = None,
        target_rank: str | None = None,
    ) -> JiraIssue:
        """Rank an issue relative to other issues in in-memory store."""
        if self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)

        issue = self._issues.get(issue_key)
        if not issue:
            raise JiraAPIError(f"Issue {issue_key} not found", status_code=404)

        # Build list without active issue
        issue_list = [i for i in self._issues.values() if i.key != issue_key]

        if rank_before_key:
            idx = next((i for i, it in enumerate(issue_list) if it.key == rank_before_key), -1)
            if idx != -1:
                issue_list.insert(idx, issue)
            else:
                issue_list.append(issue)
        elif rank_after_key:
            idx = next((i for i, it in enumerate(issue_list) if it.key == rank_after_key), -1)
            if idx != -1:
                issue_list.insert(idx + 1, issue)
            else:
                issue_list.append(issue)
        else:
            issue_list.append(issue)

        pos = issue_list.index(issue)
        new_rank = target_rank or f"0|i{pos + 1:05d}:"
        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        updated_issue = issue.model_copy(
            update={
                "rank": new_rank,
                "updated_at": now_iso,
            }
        )
        issue_list[pos] = updated_issue

        reordered_issues = {}
        for idx, item in enumerate(issue_list):
            item_rank = (
                item.rank if (item.key == issue_key and target_rank) else f"0|i{idx + 1:05d}:"
            )
            reordered_issues[item.key] = item.model_copy(update={"rank": item_rank})

        self._issues = reordered_issues
        return self._issues[issue_key]

    async def update_issue(
        self,
        issue_key: str,
        summary: str | None = None,
        description: str | None = None,
        issue_type: IssueType | None = None,
        priority: Priority | None = None,
        status_category: StatusCategory | None = None,
        status_name: str | None = None,
        status_id: str | None = None,
        transition_id: str | None = None,
        assignee_name: str | None = None,
        assignee_account_id: str | None = None,
        story_points: float | None = None,
        due_date: str | None = None,
        start_date: str | None = None,
        recreate_after: str | None = None,
    ) -> JiraIssue:
        """Update issue fields in memory."""
        if self.simulate_transition_failure or self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)

        issue = self._issues.get(issue_key)
        if not issue:
            raise JiraAPIError(f"Issue {issue_key} not found", status_code=404)

        new_summary = summary if summary is not None else issue.summary
        new_description = description if description is not None else issue.description
        new_type = issue_type if issue_type is not None else issue.issue_type
        new_priority = priority if priority is not None else issue.priority

        new_status = issue.status
        if transition_id:
            for s in [STATUS_BACKLOG, *STATUS_MAP.values()]:
                if f"tr-{s.id}" == transition_id or s.id == transition_id:
                    new_status = s
                    break
        if new_status == issue.status and (status_name or status_category or status_id):
            matched_cat = status_category or issue.status.category
            matched_name = status_name or issue.status.name
            matched_id = status_id or issue.status.id
            if status_name and not status_category:
                matched_cat = infer_status_category(status_name, default=matched_cat)
            new_status = JiraStatus(id=matched_id, name=matched_name, category=matched_cat)

        new_assignee = issue.assignee
        if assignee_name is not None:
            if assignee_name.strip() == "":
                new_assignee = None
            else:
                new_assignee = JiraUser(
                    account_id=assignee_account_id
                    or (issue.assignee.account_id if issue.assignee else "usr-1"),
                    display_name=assignee_name.strip(),
                )
        elif assignee_account_id is not None and issue.assignee:
            new_assignee = JiraUser(
                account_id=assignee_account_id,
                display_name=issue.assignee.display_name,
                avatar_url=issue.assignee.avatar_url,
            )

        new_story_points = story_points if story_points is not None else issue.story_points
        new_due_date = due_date if due_date is not None else issue.due_date
        new_start_date = start_date if start_date is not None else issue.start_date
        new_recreate_after = recreate_after if recreate_after is not None else issue.recreate_after

        updated_issue = issue.model_copy(
            update={
                "summary": new_summary,
                "description": new_description,
                "issue_type": new_type,
                "priority": new_priority,
                "status": new_status,
                "assignee": new_assignee,
                "story_points": new_story_points,
                "due_date": new_due_date,
                "start_date": new_start_date,
                "recreate_after": new_recreate_after,
                "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
        )
        self._issues[issue_key] = updated_issue
        self._trigger_webhook_safely("jira:issue_updated", updated_issue)
        return updated_issue

    async def link_issues(
        self,
        inward_issue_key: str,
        outward_issue_key: str,
        link_type: str = "Cloners",
    ) -> None:
        """Create a bidirectional issue link between two in-memory issues.

        Follows Jira Cloud REST API v3 ``POST /rest/api/3/issueLink`` semantics:
        ``inward_issue_key`` (e.g. newly cloned task) receives an ``outward`` link
        (``clones``) pointing to ``outward_issue_key`` (original task), and
        ``outward_issue_key`` receives an ``inward`` link (``is cloned by``)
        pointing to ``inward_issue_key``.
        """
        if self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)

        inward_issue = self._issues.get(inward_issue_key)
        if inward_issue is None:
            raise JiraAPIError(f"Issue {inward_issue_key} not found", status_code=404)
        outward_issue = self._issues.get(outward_issue_key)
        if outward_issue is None:
            raise JiraAPIError(f"Issue {outward_issue_key} not found", status_code=404)

        lowered_type = (link_type or "Cloners").strip().lower()
        if "clon" in lowered_type:
            outward_rel = "clones"
            inward_rel = "is cloned by"
        elif "block" in lowered_type:
            outward_rel = "blocks"
            inward_rel = "is blocked by"
        else:
            outward_rel = "relates to"
            inward_rel = "relates to"

        outward_link = JiraIssueLink(
            id=f"link-{inward_issue.key}-{outward_issue.key}",
            relationship=outward_rel,
            direction="outward",
            issue=JiraLinkedIssue(
                id=outward_issue.id,
                key=outward_issue.key,
                summary=outward_issue.summary,
                status=outward_issue.status,
                priority=outward_issue.priority,
                issue_type=outward_issue.issue_type,
                url=outward_issue.url,
            ),
        )
        inward_link = JiraIssueLink(
            id=f"link-{outward_issue.key}-{inward_issue.key}",
            relationship=inward_rel,
            direction="inward",
            issue=JiraLinkedIssue(
                id=inward_issue.id,
                key=inward_issue.key,
                summary=inward_issue.summary,
                status=inward_issue.status,
                priority=inward_issue.priority,
                issue_type=inward_issue.issue_type,
                url=inward_issue.url,
            ),
        )

        inward_links = list(inward_issue.issue_links)
        if not any(
            lnk.issue.key == outward_issue.key
            and lnk.direction == "outward"
            and lnk.relationship.lower() == outward_rel.lower()
            for lnk in inward_links
        ):
            inward_links.append(outward_link)
            self._issues[inward_issue_key] = inward_issue.model_copy(
                update={"issue_links": inward_links}
            )

        outward_links = list(outward_issue.issue_links)
        if not any(
            lnk.issue.key == inward_issue.key
            and lnk.direction == "inward"
            and lnk.relationship.lower() == inward_rel.lower()
            for lnk in outward_links
        ):
            outward_links.append(inward_link)
            self._issues[outward_issue_key] = outward_issue.model_copy(
                update={"issue_links": outward_links}
            )

    async def create_issue(
        self,
        summary: str,
        description: str | None = None,
        issue_type: IssueType = IssueType.TASK,
        priority: Priority = Priority.MEDIUM,
        status_category: StatusCategory = StatusCategory.TODO,
        status_name: str | None = None,
        status_id: str | None = None,
        assignee_name: str | None = None,
        assignee_account_id: str | None = None,
        story_points: float | None = None,
        due_date: str | None = None,
        start_date: str | None = None,
        recreate_after: str | None = None,
        board_id: str | None = None,
        project_key: str | None = None,
        rank: str | None = None,
        rank_before_key: str | None = None,
    ) -> JiraIssue:
        """Create a new issue in memory."""
        if self.simulate_transition_failure or self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)

        # Determine project prefix
        proj_prefix = project_key
        if not proj_prefix and board_id and not board_id.isdigit():
            proj_prefix = board_id.split("-")[0].upper()
        if not proj_prefix:
            proj_prefix = "PROJ"
            for k in self._issues:
                parts = k.split("-")
                if len(parts) == 2:
                    proj_prefix = parts[0]
                    break

        # Generate next key
        max_id = 100
        for k in self._issues:
            parts = k.split("-")
            if len(parts) == 2 and parts[1].isdigit():
                max_id = max(max_id, int(parts[1]))
        next_num = max_id + 1
        new_key = f"{proj_prefix}-{next_num}"

        matched_cat = status_category
        matched_name = status_name or "To Do"
        if status_name and not status_category:
            clean = status_name.strip().lower()
            for c, s in STATUS_MAP.items():
                if s.name.lower() == clean:
                    matched_cat = c
                    break

        status_id_val = status_id or f"col-{matched_cat.value}"
        status = JiraStatus(id=status_id_val, name=matched_name, category=matched_cat)

        assignee = None
        if assignee_name and assignee_name.strip():
            assignee = JiraUser(
                account_id=assignee_account_id or "usr-1",
                display_name=assignee_name.strip(),
            )

        # Highest rank calculation
        rank_val = rank
        if not rank_val:
            rank_val, _ = compute_top_rank_and_before_key(list(self._issues.values()))

        new_issue = JiraIssue(
            id=str(next_num),
            key=new_key,
            summary=summary,
            description=description,
            url=f"https://jira.example.com/browse/{new_key}",
            issue_type=issue_type,
            priority=priority,
            status=status,
            assignee=assignee,
            story_points=story_points,
            due_date=due_date,
            start_date=start_date,
            recreate_after=recreate_after,
            rank=rank_val,
            created_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            updated_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        )
        self._issues[new_key] = new_issue
        self._issues = {
            k: v
            for k, v in sorted(
                self._issues.items(),
                key=lambda kv: issue_sort_key(kv[1]),
            )
        }
        self._trigger_webhook_safely("jira:issue_created", new_issue)
        return new_issue

    async def get_assignable_users(
        self, board_id: str | None = None, project_key: str | None = None
    ) -> list[JiraUser]:
        """Fetch assignable users from known issues and defaults."""
        import os

        users_map: dict[str, JiraUser] = {}
        for issue in self._issues.values():
            if issue.assignee:
                users_map[issue.assignee.account_id] = issue.assignee
        if not users_map and os.environ.get("JIRA_USE_FAKE") == "1":
            users_map["usr-1"] = JiraUser(account_id="usr-1", display_name="Jacek Marchwicki")
            users_map["usr-2"] = JiraUser(account_id="usr-2", display_name="Alex Lead")
        return list(users_map.values())

    async def process_webhook(self, payload: dict[str, Any]) -> JiraIssue | None:
        """Parse incoming Jira Cloud webhook and update internal state.

        Supported webhook events:
        - `jira:issue_updated`
        - `jira:issue_created`
        """
        webhook_event = payload.get("webhookEvent")
        if webhook_event == "jira:issue_deleted":
            issue_data = payload.get("issue")
            if isinstance(issue_data, dict):
                del_key = issue_data.get("key")
                if del_key:
                    self._issues.pop(del_key, None)
            return None

        if webhook_event not in {"jira:issue_updated", "jira:issue_created", None}:
            return None

        issue_data = payload.get("issue")
        if not issue_data or not isinstance(issue_data, dict):
            return None

        issue_key = issue_data.get("key")
        if not issue_key:
            return None

        fields = issue_data.get("fields", {})

        # Extract or default status category
        status_info = fields.get("status", {})
        status_name = status_info.get("name")
        status_id = status_info.get("id") or "status-1"
        status_cat_info = status_info.get("statusCategory", {})
        cat_key = (status_cat_info.get("key") or "").lower()
        lowered_name = (status_name or "").lower()

        # Map Jira Cloud statusCategory keys and names to domain StatusCategory
        category_mapping: dict[str, StatusCategory] = {
            "new": StatusCategory.TODO,
            "todo": StatusCategory.TODO,
            "to do": StatusCategory.TODO,
            "indeterminate": StatusCategory.IN_PROGRESS,
            "inprogress": StatusCategory.IN_PROGRESS,
            "in_progress": StatusCategory.IN_PROGRESS,
            "in review": StatusCategory.IN_REVIEW,
            "inreview": StatusCategory.IN_REVIEW,
            "done": StatusCategory.DONE,
            "complete": StatusCategory.DONE,
            "blocked": StatusCategory.BLOCKED,
        }
        category = category_mapping.get(cat_key)
        if not category:
            if "block" in lowered_name:
                category = StatusCategory.BLOCKED
            elif "review" in lowered_name:
                category = StatusCategory.IN_REVIEW
            elif "progress" in lowered_name:
                category = StatusCategory.IN_PROGRESS
            elif "done" in lowered_name:
                category = StatusCategory.DONE
            else:
                category = StatusCategory.TODO

        status = JiraStatus(
            id=str(status_id),
            name=status_name or STATUS_MAP[category].name,
            category=category,
        )

        # Extract due date, start date & updated at
        raw_due_date = fields.get("duedate") or fields.get("due_date")
        raw_start_date = (
            fields.get("customfield_10015") or fields.get("startDate") or fields.get("start_date")
        )
        raw_recreate_after = (
            fields.get("customfield_10027")
            or fields.get("recreate_after")
            or fields.get("recreateAfter")
        )
        raw_created_at = fields.get("created") or fields.get("created_at")
        raw_updated_at = fields.get("updated") or fields.get("updated_at")
        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        created_at = str(raw_created_at) if raw_created_at is not None else now_iso
        updated_at = str(raw_updated_at) if raw_updated_at is not None else now_iso

        # If issue already exists, update its status & summary
        existing = self._issues.get(issue_key)
        if existing:
            summary = fields.get("summary", existing.summary)
            due_date = str(raw_due_date) if raw_due_date is not None else existing.due_date
            start_date = str(raw_start_date) if raw_start_date is not None else existing.start_date
            recreate_after = (
                str(raw_recreate_after)
                if raw_recreate_after is not None
                else existing.recreate_after
            )
            updated = existing.model_copy(
                update={
                    "summary": summary,
                    "status": status,
                    "due_date": due_date,
                    "start_date": start_date,
                    "recreate_after": recreate_after,
                    "updated_at": updated_at,
                }
            )
            self._issues[issue_key] = updated
            return updated

        # Otherwise create new issue representation
        due_date = str(raw_due_date) if raw_due_date is not None else None
        start_date = str(raw_start_date) if raw_start_date is not None else None
        recreate_after = str(raw_recreate_after) if raw_recreate_after is not None else None
        new_issue = JiraIssue(
            id=str(issue_data.get("id", "999")),
            key=issue_key,
            summary=fields.get("summary", "Webhook Issue"),
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=status,
            assignee=None,
            story_points=None,
            due_date=due_date,
            start_date=start_date,
            recreate_after=recreate_after,
            created_at=created_at,
            updated_at=updated_at,
        )
        self._issues[issue_key] = new_issue
        return new_issue

    async def get_comments(self, issue_key: str) -> list[JiraComment]:
        """Fetch comments for a given issue."""
        if self.simulate_board_failure or self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        if issue_key not in self._issues:
            raise JiraAPIError(f"Issue {issue_key} not found", status_code=404)
        return [c.model_copy(deep=True) for c in self._comments.get(issue_key, [])]

    async def add_comment(
        self, issue_key: str, body: str, author_name: str | None = None
    ) -> JiraComment:
        """Add a comment to an issue in memory."""
        if self.simulate_transition_failure or self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        if issue_key not in self._issues:
            raise JiraAPIError(f"Issue {issue_key} not found", status_code=404)

        if not body.strip():
            raise JiraAPIError("Comment body cannot be empty", status_code=400)

        existing = self._comments.setdefault(issue_key, [])
        new_id = f"c-{len(existing) + 1}-{int(len(existing) * 17) + 1}"
        display = author_name.strip() if author_name and author_name.strip() else "Jacek Marchwicki"
        new_comment = JiraComment(
            id=new_id,
            author=JiraUser(
                account_id="usr-1",
                display_name=display,
                avatar_url=None,
            ),
            body=body.strip(),
            created="2026-10-05T00:00:00Z",
            updated=None,
        )
        existing.append(new_comment)
        return new_comment

    async def update_comment(self, issue_key: str, comment_id: str, body: str) -> JiraComment:
        """Update an existing comment."""
        if self.simulate_transition_failure or self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        if issue_key not in self._issues:
            raise JiraAPIError(f"Issue {issue_key} not found", status_code=404)

        if not body.strip():
            raise JiraAPIError("Comment body cannot be empty", status_code=400)

        comments = self._comments.get(issue_key, [])
        for idx, c in enumerate(comments):
            if c.id == comment_id:
                updated = c.model_copy(
                    update={"body": body.strip(), "updated": "2026-10-05T00:01:00Z"}
                )
                comments[idx] = updated
                return updated

        raise JiraAPIError(f"Comment {comment_id} not found on issue {issue_key}", status_code=404)

    async def delete_comment(self, issue_key: str, comment_id: str) -> bool:
        """Delete an existing comment."""
        if self.simulate_transition_failure or self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        if issue_key not in self._issues:
            raise JiraAPIError(f"Issue {issue_key} not found", status_code=404)

        comments = self._comments.get(issue_key, [])
        for idx, c in enumerate(comments):
            if c.id == comment_id:
                comments.pop(idx)
                return True

        raise JiraAPIError(f"Comment {comment_id} not found on issue {issue_key}", status_code=404)

    async def delete_issue(self, issue_key: str) -> bool:
        """Delete an existing issue from memory."""
        if self.simulate_transition_failure or self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        if issue_key not in self._issues:
            raise JiraAPIError(f"Issue {issue_key} not found", status_code=404)

        deleted = self._issues[issue_key]
        del self._issues[issue_key]
        self._comments.pop(issue_key, None)
        self._trigger_webhook_safely("jira:issue_deleted", deleted)
        return True

    def _trigger_webhook_safely(self, event: str, issue: JiraIssue) -> None:
        """Schedule webhook dispatch in running asyncio loop if webhooks are registered."""
        if not self.auto_dispatch_webhooks or not self._webhooks:
            return
        import asyncio

        try:
            loop = asyncio.get_running_loop()
            loop.create_task(self.dispatch_webhook(event, issue))
        except RuntimeError:
            pass

    async def dispatch_webhook(
        self,
        event: str,
        issue: JiraIssue,
        webhook_url: str | None = None,
    ) -> list[dict[str, Any]]:
        """Dispatch a Jira Cloud webhook payload to registered webhooks (or specific URL)."""
        import httpx

        payload = {
            "webhookEvent": event,
            "issue": {
                "id": str(issue.id or "999"),
                "key": issue.key,
                "fields": {
                    "summary": issue.summary,
                    "description": issue.description,
                    "status": {
                        "id": str(issue.status.id),
                        "name": issue.status.name,
                        "statusCategory": {
                            "id": 1,
                            "key": issue.status.category.value,
                            "name": issue.status.name,
                        },
                    },
                    "issuetype": {"id": "1", "name": issue.issue_type.value},
                    "priority": {"id": "1", "name": issue.priority.value},
                    "assignee": (
                        {
                            "accountId": issue.assignee.account_id,
                            "displayName": issue.assignee.display_name,
                        }
                        if issue.assignee
                        else None
                    ),
                    "customfield_10015": issue.start_date,
                    "customfield_10027": issue.recreate_after,
                    "duedate": issue.due_date,
                    "updated": issue.updated_at,
                    "created": issue.created_at,
                },
            },
        }

        targets = (
            [webhook_url]
            if webhook_url
            else [
                wh["url"]
                for wh in self._webhooks.values()
                if not wh.get("events") or event in wh.get("events", [])
            ]
        )
        results: list[dict[str, Any]] = []
        for target in targets:
            try:
                async with httpx.AsyncClient(timeout=5.0) as client:
                    resp = await client.post(
                        target,
                        json=payload,
                        headers={"Content-Type": "application/json"},
                    )
                    results.append({"url": target, "status_code": resp.status_code})
            except Exception as exc:
                logger.warning("FakeJiraClient failed delivering webhook to %s: %s", target, exc)
                results.append({"url": target, "error": str(exc)})
        return results

    async def register_webhook(
        self,
        url: str,
        events: list[str] | None = None,
        jql_filter: str | None = None,
    ) -> dict[str, Any]:
        """Register a dynamic webhook in FakeJiraClient."""
        if self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        self._webhook_seq += 1
        webhook_id = str(self._webhook_seq)
        webhook_data = {
            "id": webhook_id,
            "url": url,
            "events": events or ["jira:issue_created", "jira:issue_updated", "jira:issue_deleted"],
            "jqlFilter": jql_filter or "",
        }
        self._webhooks[webhook_id] = webhook_data
        return {"webhookRegistrationResult": [{"createdWebhookId": int(webhook_id)}]}

    async def get_webhooks(self) -> list[dict[str, Any]]:
        """List registered webhooks in FakeJiraClient."""
        if self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        return list(self._webhooks.values())

    async def delete_webhook(self, webhook_id: int | str) -> bool:
        """Delete a registered webhook in FakeJiraClient."""
        if self.simulate_failure:
            raise JiraAPIError(self.failure_message, status_code=self.failure_status_code)
        return self._webhooks.pop(str(webhook_id), None) is not None
