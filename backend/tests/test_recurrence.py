"""Unit tests for pure domain recurrence parsing and date calculation logic (HOME-15717)."""

from __future__ import annotations

from datetime import date

import pytest

from jira_dashboard.domain.models import (
    IssueType,
    JiraIssue,
    JiraIssueLink,
    JiraLinkedIssue,
    JiraStatus,
    Priority,
    StatusCategory,
)
from jira_dashboard.domain.recurrence import (
    RecurrenceDates,
    RecurrenceSpec,
    add_recurrence_period,
    calculate_recurrence_dates,
    has_inward_clone_link,
    parse_jira_date,
    parse_recurrence_spec,
    should_clone_recurring_issue,
)


def _make_issue(
    *,
    key: str = "HOME-100",
    category: StatusCategory = StatusCategory.TODO,
    status_name: str = "Ready",
    recreate_after: str | None = "1w",
    start_date: str | None = None,
    due_date: str | None = None,
) -> JiraIssue:
    return JiraIssue(
        id="100",
        key=key,
        summary="Water the plants",
        issue_type=IssueType.TASK,
        priority=Priority.MEDIUM,
        status=JiraStatus(id="1", name=status_name, category=category),
        start_date=start_date,
        due_date=due_date,
        recreate_after=recreate_after,
        updated_at="2026-04-10T10:00:00Z",
    )


class TestParseRecurrenceSpec:
    """Tests for parsing customfield_10027 recurrence strings."""

    def test_none_and_blank_return_none(self) -> None:
        assert parse_recurrence_spec(None) is None
        assert parse_recurrence_spec("") is None
        assert parse_recurrence_spec("   \t\n  ") is None

    def test_single_units_non_force(self) -> None:
        assert parse_recurrence_spec("1d") == RecurrenceSpec(force=False, tokens=((1, "d"),))
        assert parse_recurrence_spec("2w") == RecurrenceSpec(force=False, tokens=((2, "w"),))
        assert parse_recurrence_spec("3m") == RecurrenceSpec(force=False, tokens=((3, "m"),))
        assert parse_recurrence_spec("1y") == RecurrenceSpec(force=False, tokens=((1, "y"),))

    def test_leading_exclamation_sets_force_mode(self) -> None:
        assert parse_recurrence_spec("!1w") == RecurrenceSpec(force=True, tokens=((1, "w"),))
        assert parse_recurrence_spec("  ! 2m 3d  ") == RecurrenceSpec(
            force=True, tokens=((2, "m"), (3, "d"))
        )

    def test_trailing_exclamation_is_not_leading_force(self) -> None:
        # Matches Groovy: recreateAfter.trim().startsWith('!')
        assert parse_recurrence_spec("2y!") == RecurrenceSpec(force=False, tokens=((2, "y"),))

    def test_compound_periods_and_case_insensitivity(self) -> None:
        assert parse_recurrence_spec("1y2m3w4d") == RecurrenceSpec(
            force=False,
            tokens=((1, "y"), (2, "m"), (3, "w"), (4, "d")),
        )
        assert parse_recurrence_spec("1M 2W 3D") == RecurrenceSpec(
            force=False,
            tokens=((1, "m"), (2, "w"), (3, "d")),
        )

    def test_invalid_strings_raise_value_error(self) -> None:
        for invalid in ("!", "invalid", "abc", "10", "5x", "every week"):
            with pytest.raises(ValueError):
                parse_recurrence_spec(invalid)


class TestAddRecurrencePeriod:
    """Tests for calendar-aware recurrence date arithmetic."""

    def test_days_and_weeks(self) -> None:
        base = date(2026, 4, 10)
        assert add_recurrence_period(base, parse_recurrence_spec("1d")) == date(2026, 4, 11)
        assert add_recurrence_period(base, parse_recurrence_spec("10d")) == date(2026, 4, 20)
        assert add_recurrence_period(base, parse_recurrence_spec("2w")) == date(2026, 4, 24)

    def test_months_standard_and_year_rollover(self) -> None:
        assert add_recurrence_period(date(2026, 4, 10), parse_recurrence_spec("1m")) == date(
            2026, 5, 10
        )
        assert add_recurrence_period(date(2026, 11, 15), parse_recurrence_spec("3m")) == date(
            2027, 2, 15
        )
        assert add_recurrence_period(date(2026, 1, 15), parse_recurrence_spec("12m")) == date(
            2027, 1, 15
        )

    def test_month_end_clamping_non_leap_and_leap_year(self) -> None:
        # Jan 31 + 1m -> Feb 28 (non-leap) or Feb 29 (leap)
        assert add_recurrence_period(date(2026, 1, 31), parse_recurrence_spec("1m")) == date(
            2026, 2, 28
        )
        assert add_recurrence_period(date(2024, 1, 31), parse_recurrence_spec("1m")) == date(
            2024, 2, 29
        )
        # Mar 31 + 1m -> Apr 30
        assert add_recurrence_period(date(2026, 3, 31), parse_recurrence_spec("1m")) == date(
            2026, 4, 30
        )

    def test_years_and_leap_day_clamping(self) -> None:
        assert add_recurrence_period(date(2026, 6, 15), parse_recurrence_spec("2y")) == date(
            2028, 6, 15
        )
        # Feb 29 + 1y -> Feb 28
        assert add_recurrence_period(date(2024, 2, 29), parse_recurrence_spec("1y")) == date(
            2025, 2, 28
        )
        # Feb 29 + 4y -> Feb 29 (next leap year)
        assert add_recurrence_period(date(2024, 2, 29), parse_recurrence_spec("4y")) == date(
            2028, 2, 29
        )

    def test_compound_sequential_application(self) -> None:
        # 2026-01-31 + 1m -> 2026-02-28; + 2w -> 2026-03-14; + 3d -> 2026-03-17
        spec = parse_recurrence_spec("1m2w3d")
        assert spec is not None
        assert add_recurrence_period(date(2026, 1, 31), spec) == date(2026, 3, 17)


class TestParseJiraDate:
    """Tests for Jira YYYY-MM-DD date parsing."""

    def test_valid_dates(self) -> None:
        assert parse_jira_date("2026-04-10") == date(2026, 4, 10)
        assert parse_jira_date(" 2026-04-10 ") == date(2026, 4, 10)
        assert parse_jira_date("2026-04-10T12:30:00Z") == date(2026, 4, 10)

    def test_invalid_or_empty_dates(self) -> None:
        assert parse_jira_date(None) is None
        assert parse_jira_date("") is None
        assert parse_jira_date("   ") is None
        assert parse_jira_date("not-a-date") is None


class TestCalculateRecurrenceDates:
    """Tests for end-to-end date recalculation matching Groovy ScriptRunner behavior."""

    def test_non_force_uses_today_for_non_null_dates(self) -> None:
        today = date(2026, 4, 10)
        result = calculate_recurrence_dates(
            recreate_after="1w",
            start_date="2026-03-01",
            due_date="2026-03-05",
            today=today,
        )
        assert result == RecurrenceDates(start_date="2026-04-17", due_date="2026-04-17")

    def test_force_uses_original_dates(self) -> None:
        today = date(2026, 4, 10)
        result = calculate_recurrence_dates(
            recreate_after="!1m",
            start_date="2026-03-01",
            due_date="2026-03-05",
            today=today,
        )
        assert result == RecurrenceDates(start_date="2026-04-01", due_date="2026-04-05")

    def test_only_start_date_set(self) -> None:
        today = date(2026, 4, 10)
        result = calculate_recurrence_dates(
            recreate_after="2d",
            start_date="2026-04-01",
            due_date=None,
            today=today,
        )
        assert result == RecurrenceDates(start_date="2026-04-12", due_date=None)

    def test_only_due_date_set(self) -> None:
        today = date(2026, 4, 10)
        result = calculate_recurrence_dates(
            recreate_after="!2w",
            start_date=None,
            due_date="2026-04-01",
            today=today,
        )
        assert result == RecurrenceDates(start_date=None, due_date="2026-04-15")

    def test_neither_date_set_returns_empty_dates_object(self) -> None:
        today = date(2026, 4, 10)
        result = calculate_recurrence_dates(
            recreate_after="1w",
            start_date=None,
            due_date=None,
            today=today,
        )
        assert result == RecurrenceDates(start_date=None, due_date=None)

    def test_none_or_blank_recreate_after_returns_none(self) -> None:
        assert calculate_recurrence_dates(None, "2026-04-01", "2026-04-05") is None
        assert calculate_recurrence_dates("   ", "2026-04-01", "2026-04-05") is None

    def test_invalid_recreate_after_logs_warning_and_returns_none(
        self, caplog: pytest.LogCaptureFixture
    ) -> None:
        with caplog.at_level("WARNING"):
            result = calculate_recurrence_dates(
                recreate_after="not-a-period",
                start_date="2026-04-01",
                due_date="2026-04-05",
                today=date(2026, 4, 10),
            )
        assert result is None
        assert any("not-a-period" in rec.message for rec in caplog.records)


class TestShouldCloneRecurringIssue:
    """Tests for transition eligibility checks."""

    def test_todo_to_done_with_recreate_after_returns_true(self) -> None:
        prev = _make_issue(category=StatusCategory.TODO, recreate_after="1w")
        curr = _make_issue(category=StatusCategory.DONE, status_name="Done", recreate_after="1w")
        assert should_clone_recurring_issue(prev, curr) is True

    def test_in_progress_to_done_with_recreate_after_returns_true(self) -> None:
        prev = _make_issue(category=StatusCategory.IN_PROGRESS, recreate_after="1d")
        curr = _make_issue(category=StatusCategory.DONE, status_name="Done", recreate_after="1d")
        assert should_clone_recurring_issue(prev, curr) is True

    def test_done_to_done_returns_false_to_avoid_duplicate_clones(self) -> None:
        prev = _make_issue(category=StatusCategory.DONE, status_name="Done", recreate_after="1w")
        curr = _make_issue(category=StatusCategory.DONE, status_name="Done", recreate_after="1w")
        assert should_clone_recurring_issue(prev, curr) is False

    def test_non_done_target_returns_false(self) -> None:
        prev = _make_issue(category=StatusCategory.TODO, recreate_after="1w")
        curr = _make_issue(
            category=StatusCategory.IN_PROGRESS, status_name="In Progress", recreate_after="1w"
        )
        assert should_clone_recurring_issue(prev, curr) is False

    def test_missing_or_blank_recreate_after_returns_false(self) -> None:
        prev = _make_issue(category=StatusCategory.TODO, recreate_after=None)
        curr = _make_issue(category=StatusCategory.DONE, status_name="Done", recreate_after=None)
        assert should_clone_recurring_issue(prev, curr) is False

        curr_blank = _make_issue(
            category=StatusCategory.DONE, status_name="Done", recreate_after="   "
        )
        assert should_clone_recurring_issue(prev, curr_blank) is False

    def test_unknown_previous_issue_allows_clone_when_now_done(self) -> None:
        curr = _make_issue(category=StatusCategory.DONE, status_name="Done", recreate_after="1w")
        assert should_clone_recurring_issue(None, curr) is True

    def test_already_has_inward_clone_link_returns_false(self) -> None:
        inward_clone_link = JiraIssueLink(
            id="link-1",
            relationship="is cloned by",
            direction="inward",
            issue=JiraLinkedIssue(id="101", key="HOME-101", summary="Cloned copy"),
        )
        prev = _make_issue(category=StatusCategory.TODO, recreate_after="1w")
        curr = _make_issue(
            category=StatusCategory.DONE, status_name="Done", recreate_after="1w"
        ).model_copy(update={"issue_links": [inward_clone_link]})
        assert has_inward_clone_link(curr) is True
        assert should_clone_recurring_issue(prev, curr) is False

        # Even if only previous_issue carries the inward clone link
        prev_with_link = prev.model_copy(update={"issue_links": [inward_clone_link]})
        curr_no_link = _make_issue(
            category=StatusCategory.DONE, status_name="Done", recreate_after="1w"
        )
        assert should_clone_recurring_issue(prev_with_link, curr_no_link) is False

    def test_outward_clones_link_still_allows_cloning_new_occurrence(self) -> None:
        # A newly cloned task has an OUTWARD "clones" link pointing to its predecessor;
        # when THIS task is later completed, it MUST still clone into the next occurrence!
        outward_link = JiraIssueLink(
            id="link-2",
            relationship="clones",
            direction="outward",
            issue=JiraLinkedIssue(id="99", key="HOME-99", summary="Previous occurrence"),
        )
        prev = _make_issue(category=StatusCategory.TODO, recreate_after="1w").model_copy(
            update={"issue_links": [outward_link]}
        )
        curr = _make_issue(
            category=StatusCategory.DONE, status_name="Done", recreate_after="1w"
        ).model_copy(update={"issue_links": [outward_link]})
        assert has_inward_clone_link(curr) is False
        assert should_clone_recurring_issue(prev, curr) is True
