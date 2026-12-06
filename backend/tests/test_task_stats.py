"""Unit tests for online task completion statistics domain logic and API."""

from __future__ import annotations

from datetime import date

import pytest

from jira_dashboard.domain import (
    IssueType,
    JiraIssue,
    JiraStatus,
    JiraUser,
    Priority,
    StatusCategory,
    aggregate_task_stats,
    compute_period_range,
    get_issue_completion_date,
    is_recurring_issue,
)


def _make_issue(
    key: str,
    summary: str,
    *,
    status_category: StatusCategory = StatusCategory.DONE,
    assignee: JiraUser | None = None,
    recreate_after: str | None = None,
    resolved_at: str | None = None,
    updated_at: str = "2026-12-10T10:00:00Z",
) -> JiraIssue:
    return JiraIssue(
        id=key,
        key=key,
        summary=summary,
        url=f"https://jira.example.com/browse/{key}",
        issue_type=IssueType.TASK,
        priority=Priority.MEDIUM,
        status=JiraStatus(
            id="4" if status_category == StatusCategory.DONE else "1",
            name="Done" if status_category == StatusCategory.DONE else "To Do",
            category=status_category,
        ),
        assignee=assignee,
        recreate_after=recreate_after,
        resolved_at=resolved_at,
        updated_at=updated_at,
    )


class TestComputePeriodRange:
    """Verify ISO week and calendar month range calculations."""

    def test_week_mid_week_same_month(self) -> None:
        start, end, label = compute_period_range("week", date(2026, 12, 9))
        assert start == date(2026, 12, 7)
        assert end == date(2026, 12, 13)
        assert "Dec 7" in label
        assert "13, 2026" in label
        assert "W50" in label

    def test_week_monday_and_sunday_boundaries_cross_month(self) -> None:
        start_mon, end_mon, label_mon = compute_period_range("week", date(2026, 11, 30))
        start_sun, end_sun, label_sun = compute_period_range("week", date(2026, 12, 6))
        assert start_mon == date(2026, 11, 30)
        assert end_mon == date(2026, 12, 6)
        assert (start_mon, end_mon, label_mon) == (start_sun, end_sun, label_sun)
        assert "Nov 30" in label_mon
        assert "Dec 6, 2026" in label_mon
        assert "W49" in label_mon

    def test_week_cross_year_boundary(self) -> None:
        start, end, label = compute_period_range("week", date(2025, 12, 31))
        assert start == date(2025, 12, 29)
        assert end == date(2026, 1, 4)
        assert "Dec 29, 2025" in label
        assert "Jan 4, 2026" in label
        assert "W1" in label

    def test_month_standard_31_days(self) -> None:
        start, end, label = compute_period_range("month", date(2026, 12, 15))
        assert start == date(2026, 12, 1)
        assert end == date(2026, 12, 31)
        assert label == "December 2026"

    def test_month_leap_year_february(self) -> None:
        start, end, label = compute_period_range("month", date(2024, 2, 10))
        assert start == date(2024, 2, 1)
        assert end == date(2024, 2, 29)
        assert label == "February 2024"

    def test_month_non_leap_year_february(self) -> None:
        start, end, label = compute_period_range("month", date(2026, 2, 10))
        assert start == date(2026, 2, 1)
        assert end == date(2026, 2, 28)
        assert label == "February 2026"

    def test_month_30_days(self) -> None:
        start, end, label = compute_period_range("month", date(2026, 4, 30))
        assert start == date(2026, 4, 1)
        assert end == date(2026, 4, 30)
        assert label == "April 2026"

    def test_invalid_period_raises_value_error(self) -> None:
        with pytest.raises(ValueError, match="Unsupported period"):
            compute_period_range("year", date(2026, 12, 1))  # type: ignore[arg-type]


class TestCompletionHelpers:
    """Verify completion date extraction and recurring detection."""

    def test_prefers_resolved_at_over_updated_at(self) -> None:
        issue = _make_issue(
            "HOME-1",
            "Task",
            resolved_at="2026-12-05T14:30:00+0200",
            updated_at="2026-12-12T08:00:00Z",
        )
        assert get_issue_completion_date(issue) == date(2026, 12, 5)

    def test_falls_back_to_updated_at_when_resolved_at_missing(self) -> None:
        issue = _make_issue(
            "HOME-2",
            "Task",
            resolved_at=None,
            updated_at="2026-12-11T09:15:00Z",
        )
        assert get_issue_completion_date(issue) == date(2026, 12, 11)

    def test_is_recurring_issue(self) -> None:
        assert is_recurring_issue(_make_issue("H-1", "A", recreate_after="1d")) is True
        assert is_recurring_issue(_make_issue("H-2", "B", recreate_after="2w!")) is True
        assert is_recurring_issue(_make_issue("H-3", "C", recreate_after="   ")) is False
        assert is_recurring_issue(_make_issue("H-4", "D", recreate_after=None)) is False


class TestAggregateTaskStats:
    """Verify task completion aggregation across people, periods, and recurring tasks."""

    def test_aggregates_recurring_one_off_and_per_person_counts(self) -> None:
        jacek = JiraUser(account_id="usr-1", display_name="Jacek Marchwicki")
        alex = JiraUser(account_id="usr-2", display_name="Alex Lead")
        zero_user = JiraUser(account_id="usr-3", display_name="Zoe Zero")

        issues = [
            # Recurring task completed 3 times across two people (with varied casing/whitespace)
            _make_issue(
                "H-1",
                "Empty dishwasher",
                assignee=jacek,
                recreate_after="1d",
                resolved_at="2026-12-08T09:00:00Z",
            ),
            _make_issue(
                "H-2",
                "  empty   dishwasher ",
                assignee=jacek,
                recreate_after="1d",
                resolved_at="2026-12-09T09:00:00Z",
            ),
            _make_issue(
                "H-3",
                "Empty dishwasher",
                assignee=alex,
                recreate_after="1d",
                resolved_at="2026-12-10T09:00:00Z",
            ),
            # Another recurring task completed once by Alex
            _make_issue(
                "H-4",
                "Water plants",
                assignee=alex,
                recreate_after="1w",
                resolved_at="2026-12-11T10:00:00Z",
            ),
            # One-off task by Jacek
            _make_issue(
                "H-5",
                "Fix hallway light",
                assignee=jacek,
                recreate_after=None,
                resolved_at="2026-12-12T12:00:00Z",
            ),
            # Unassigned one-off task
            _make_issue(
                "H-6",
                "Order coffee beans",
                assignee=None,
                recreate_after=None,
                resolved_at="2026-12-12T15:00:00Z",
            ),
            # Out of range (should be excluded)
            _make_issue(
                "H-7",
                "Empty dishwasher",
                assignee=jacek,
                recreate_after="1d",
                resolved_at="2026-11-30T10:00:00Z",
            ),
            # Not done (should be excluded)
            _make_issue(
                "H-8",
                "Active task",
                status_category=StatusCategory.IN_PROGRESS,
                assignee=jacek,
                recreate_after="1d",
                updated_at="2026-12-10T10:00:00Z",
            ),
        ]

        stats = aggregate_task_stats(
            issues=issues,
            period="month",
            start_date=date(2026, 12, 1),
            end_date=date(2026, 12, 31),
            label="December 2026",
            available_assignees=[jacek, alex, zero_user],
        )

        assert stats.period == "month"
        assert stats.start_date == "2026-12-01"
        assert stats.end_date == "2026-12-31"
        assert stats.label == "December 2026"
        assert stats.assignee_id is None
        assert stats.total_completed == 6
        assert stats.recurring_completed == 4
        assert stats.one_off_completed == 2

        # Per-person breakdown sorted by total_completed desc
        assert len(stats.by_assignee) == 3
        assert stats.by_assignee[0].account_id == "usr-1"
        assert stats.by_assignee[0].total_completed == 3
        assert stats.by_assignee[0].recurring_completed == 2
        assert stats.by_assignee[0].one_off_completed == 1

        assert stats.by_assignee[1].account_id == "usr-2"
        assert stats.by_assignee[1].total_completed == 2
        assert stats.by_assignee[1].recurring_completed == 2
        assert stats.by_assignee[1].one_off_completed == 0

        assert stats.by_assignee[2].account_id is None
        assert stats.by_assignee[2].display_name == "Unassigned"
        assert stats.by_assignee[2].total_completed == 1

        # Task counts sorted by count desc, recurring first on ties, then summary asc
        assert [t.summary for t in stats.task_counts] == [
            "Empty dishwasher",
            "Water plants",
            "Fix hallway light",
            "Order coffee beans",
        ]
        dishwasher = stats.task_counts[0]
        assert dishwasher.count == 3
        assert dishwasher.is_recurring is True
        assert dishwasher.recreate_after == "1d"
        assert dishwasher.sample_issue_key == "H-3"
        assert [(a.display_name, a.count) for a in dishwasher.assignees] == [
            ("Jacek Marchwicki", 2),
            ("Alex Lead", 1),
        ]

        # Available assignees includes Zoe Zero even with 0 completed tasks
        assert [u.account_id for u in stats.available_assignees] == ["usr-2", "usr-1", "usr-3"]

    def test_filters_by_specific_assignee_and_preserves_available_assignees(self) -> None:
        jacek = JiraUser(account_id="usr-1", display_name="Jacek Marchwicki")
        alex = JiraUser(account_id="usr-2", display_name="Alex Lead")
        issues = [
            _make_issue(
                "H-1",
                "Empty dishwasher",
                assignee=jacek,
                recreate_after="1d",
                resolved_at="2026-12-08T09:00:00Z",
            ),
            _make_issue(
                "H-2",
                "Water plants",
                assignee=alex,
                recreate_after="1w",
                resolved_at="2026-12-09T09:00:00Z",
            ),
        ]

        stats = aggregate_task_stats(
            issues=issues,
            period="week",
            start_date=date(2026, 12, 7),
            end_date=date(2026, 12, 13),
            label="Dec 7 – 13, 2026 (W50)",
            assignee_id="usr-2",
            available_assignees=[jacek, alex],
        )

        assert stats.assignee_id == "usr-2"
        assert stats.total_completed == 1
        assert stats.recurring_completed == 1
        assert stats.one_off_completed == 0
        assert len(stats.by_assignee) == 1
        assert stats.by_assignee[0].account_id == "usr-2"
        assert len(stats.task_counts) == 1
        assert stats.task_counts[0].summary == "Water plants"
        assert len(stats.available_assignees) == 2

    def test_filters_by_unassigned(self) -> None:
        jacek = JiraUser(account_id="usr-1", display_name="Jacek Marchwicki")
        issues = [
            _make_issue(
                "H-1",
                "Empty dishwasher",
                assignee=jacek,
                recreate_after="1d",
                resolved_at="2026-12-08T09:00:00Z",
            ),
            _make_issue(
                "H-2",
                "Unassigned chore",
                assignee=None,
                recreate_after="1w",
                resolved_at="2026-12-09T09:00:00Z",
            ),
        ]

        stats = aggregate_task_stats(
            issues=issues,
            period="week",
            start_date=date(2026, 12, 7),
            end_date=date(2026, 12, 13),
            label="Dec 7 – 13, 2026 (W50)",
            assignee_id="unassigned",
            available_assignees=[jacek],
        )

        assert stats.assignee_id == "unassigned"
        assert stats.total_completed == 1
        assert stats.recurring_completed == 1
        assert len(stats.task_counts) == 1
        assert stats.task_counts[0].summary == "Unassigned chore"
        assert stats.by_assignee[0].display_name == "Unassigned"
        assert stats.by_assignee[0].account_id is None

    def test_handles_empty_results(self) -> None:
        jacek = JiraUser(account_id="usr-1", display_name="Jacek Marchwicki")
        stats = aggregate_task_stats(
            issues=[],
            period="week",
            start_date=date(2026, 12, 7),
            end_date=date(2026, 12, 13),
            label="Dec 7 – 13, 2026 (W50)",
            assignee_id="usr-1",
            available_assignees=[jacek],
        )
        assert stats.total_completed == 0
        assert stats.recurring_completed == 0
        assert stats.one_off_completed == 0
        assert stats.by_assignee == []
        assert stats.task_counts == []
        assert len(stats.available_assignees) == 1


class TestStatsApiEndpoint:
    """Integration tests for the online-only GET /api/stats FastAPI endpoint."""

    def test_get_stats_default_month_returns_fake_recurring_and_one_off_data(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("JIRA_USE_FAKE", "1")
        from fastapi.testclient import TestClient

        from jira_dashboard.presentation import main as main_mod

        client = TestClient(main_mod.app)
        client.post("/api/test/reset")

        res = client.get("/api/stats")
        assert res.status_code == 200
        data = res.json()
        assert data["period"] == "month"
        assert data["total_completed"] > 0
        assert data["recurring_completed"] > 0
        assert data["total_completed"] == data["recurring_completed"] + data["one_off_completed"]
        assert len(data["by_assignee"]) >= 2
        assert len(data["task_counts"]) >= 2
        assert len(data["available_assignees"]) >= 2
        # Recurring tasks like "Empty dishwasher" appear with count >= 1 and is_recurring=True
        recurring_items = [t for t in data["task_counts"] if t["is_recurring"]]
        assert len(recurring_items) >= 1
        assert any(t["summary"] == "Empty dishwasher" for t in recurring_items)

    def test_get_stats_week_and_assignee_filter(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("JIRA_USE_FAKE", "1")
        from fastapi.testclient import TestClient

        from jira_dashboard.presentation import main as main_mod

        client = TestClient(main_mod.app)
        client.post("/api/test/reset")

        res = client.get("/api/stats", params={"period": "week", "assignee_id": "usr-1"})
        assert res.status_code == 200
        data = res.json()
        assert data["period"] == "week"
        assert data["assignee_id"] == "usr-1"
        for person in data["by_assignee"]:
            assert person["account_id"] == "usr-1"
        # Available assignees still lists all team members for dropdown switching
        assert len(data["available_assignees"]) >= 2

    def test_get_stats_invalid_date_returns_400(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("JIRA_USE_FAKE", "1")
        from fastapi.testclient import TestClient

        from jira_dashboard.presentation import main as main_mod

        client = TestClient(main_mod.app)
        res = client.get("/api/stats", params={"date": "not-a-date"})
        assert res.status_code == 400
        assert "YYYY-MM-DD" in res.json()["detail"]

        res_short = client.get("/api/stats", params={"date": "2026-12"})
        assert res_short.status_code == 400

    def test_get_stats_invalid_period_returns_422(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("JIRA_USE_FAKE", "1")
        from fastapi.testclient import TestClient

        from jira_dashboard.presentation import main as main_mod

        client = TestClient(main_mod.app)
        res = client.get("/api/stats", params={"period": "quarter"})
        assert res.status_code == 422

    def test_get_stats_returns_503_when_jira_unreachable_online_only(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("JIRA_USE_FAKE", "1")
        from fastapi.testclient import TestClient

        from jira_dashboard.presentation import main as main_mod

        client = TestClient(main_mod.app)
        client.post("/api/test/reset")
        client.post(
            "/api/test/simulate-error",
            json={
                "enable": True,
                "status_code": 503,
                "message": "Jira unreachable",
                "target": "all",
            },
        )
        try:
            res = client.get("/api/stats", params={"period": "month"})
            assert res.status_code == 503
            assert "Jira unreachable" in res.json()["detail"]
        finally:
            client.post(
                "/api/test/simulate-error",
                json={"enable": False, "target": "all"},
            )

    def test_get_stats_enforces_authentication_when_gcp_oauth_enabled(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("JIRA_USE_FAKE", "1")
        monkeypatch.setenv("AUTH_MODE", "gcp_oauth")
        monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client-id")
        monkeypatch.setenv("ALLOWED_USERS", "user@example.com")
        from fastapi.testclient import TestClient

        from jira_dashboard.presentation import main as main_mod

        client = TestClient(main_mod.app)
        res = client.get("/api/stats")
        assert res.status_code == 401
