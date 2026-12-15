"""Pure domain logic for recurring task schedule parsing and date calculation.

Replaces the legacy Jira ScriptRunner Groovy recurrence handler with deterministic,
calendar-aware Python date arithmetic matching ``customfield_10027`` semantics:

- Leading ``!`` (``recreate_after.strip().startswith("!")``) enables ``force`` mode,
  anchoring the next occurrence to the task's original ``start_date`` / ``due_date``
  instead of today's date.
- One or more ``(\\d+)([dwym])`` tokens are applied sequentially in order:
  ``d`` (days), ``w`` (weeks), ``m`` (calendar months with end-of-month clamping),
  and ``y`` (calendar years with leap-day clamping).
"""

from __future__ import annotations

import calendar
import logging
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

from jira_dashboard.domain.models import JiraIssue

logger = logging.getLogger(__name__)

RECURRENCE_TOKEN_RE = re.compile(r"(\d+)([dwym])", re.IGNORECASE)
_ISO_DATE_PREFIX_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})")


@dataclass(frozen=True)
class RecurrenceSpec:
    """Parsed representation of a ``recreate_after`` recurrence specification."""

    force: bool
    tokens: tuple[tuple[int, str], ...]


@dataclass(frozen=True)
class RecurrenceDates:
    """Calculated next-occurrence dates in ``YYYY-MM-DD`` format."""

    start_date: str | None
    due_date: str | None


def parse_recurrence_spec(recreate_after: str | None) -> RecurrenceSpec | None:
    """Parse a ``recreate_after`` interval string into a ``RecurrenceSpec``.

    Returns ``None`` when ``recreate_after`` is ``None`` or blank/whitespace.
    Raises ``ValueError`` when a non-empty value contains no valid ``(\\d+)([dwym])`` tokens.
    """
    if recreate_after is None:
        return None
    stripped = recreate_after.strip()
    if not stripped:
        return None

    force = stripped.startswith("!")
    tokens = tuple(
        (int(match.group(1)), match.group(2).lower())
        for match in RECURRENCE_TOKEN_RE.finditer(stripped)
    )
    if not tokens:
        raise ValueError(
            f"Invalid recurrence specification {recreate_after!r}: "
            "expected one or more <number><d|w|m|y> tokens"
        )
    return RecurrenceSpec(force=force, tokens=tokens)


def _add_months(base: date, months: int) -> date:
    """Add calendar months to ``base``, clamping the day to the target month's length."""
    total_months = (base.month - 1) + months
    year = base.year + total_months // 12
    month = (total_months % 12) + 1
    max_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(base.day, max_day))


def _add_years(base: date, years: int) -> date:
    """Add calendar years to ``base``, clamping Feb 29 to Feb 28 in non-leap years."""
    year = base.year + years
    max_day = calendar.monthrange(year, base.month)[1]
    return date(year, base.month, min(base.day, max_day))


def add_recurrence_period(base_date: date, spec: RecurrenceSpec) -> date:
    """Apply all tokens in ``spec`` sequentially to ``base_date``."""
    current = base_date
    for count, unit in spec.tokens:
        if unit == "d":
            current = current + timedelta(days=count)
        elif unit == "w":
            current = current + timedelta(weeks=count)
        elif unit == "m":
            current = _add_months(current, count)
        elif unit == "y":
            current = _add_years(current, count)
    return current


def parse_jira_date(date_str: str | None) -> date | None:
    """Parse a Jira ``YYYY-MM-DD`` (or ISO timestamp prefix) date string into ``date``."""
    if not date_str or not isinstance(date_str, str):
        return None
    cleaned = date_str.strip()
    if not cleaned:
        return None
    match = _ISO_DATE_PREFIX_RE.match(cleaned)
    if not match:
        logger.warning("Ignoring unparseable Jira date value: %r", date_str)
        return None
    try:
        return date.fromisoformat(match.group(1))
    except ValueError:
        logger.warning("Ignoring invalid Jira calendar date value: %r", date_str)
        return None


def calculate_recurrence_dates(
    recreate_after: str | None,
    start_date: str | None = None,
    due_date: str | None = None,
    today: date | None = None,
) -> RecurrenceDates | None:
    """Calculate next-occurrence ``start_date`` and ``due_date`` for a recurring task.

    Returns ``None`` if ``recreate_after`` is empty/``None`` or contains no valid
    duration tokens (logging a warning rather than raising).
    """
    try:
        spec = parse_recurrence_spec(recreate_after)
    except ValueError as exc:
        logger.warning("Skipping recurrence calculation: %s", exc)
        return None

    if spec is None:
        return None

    reference_today = today if today is not None else datetime.now(timezone.utc).date()
    parsed_start = parse_jira_date(start_date)
    parsed_due = parse_jira_date(due_date)

    new_start: str | None = None
    if parsed_start is not None:
        base_start = parsed_start if spec.force else reference_today
        new_start = add_recurrence_period(base_start, spec).isoformat()

    new_due: str | None = None
    if parsed_due is not None:
        base_due = parsed_due if spec.force else reference_today
        new_due = add_recurrence_period(base_due, spec).isoformat()

    return RecurrenceDates(start_date=new_start, due_date=new_due)


def has_inward_clone_link(issue: JiraIssue | None) -> bool:
    """Return True iff ``issue`` already has an inward 'is cloned by' link."""
    if not isinstance(issue, JiraIssue) or not issue.issue_links:
        return False
    for link in issue.issue_links:
        rel = (link.relationship or "").strip().lower()
        direction = (link.direction or "").strip().lower()
        if direction == "inward" and ("cloned by" in rel or "clon" in rel):
            return True
        if "is cloned by" in rel:
            return True
    return False


def should_clone_recurring_issue(
    previous_issue: JiraIssue | None,
    transitioned_issue: JiraIssue,
) -> bool:
    """Return True iff ``transitioned_issue`` just transitioned into Done and repeats.

    Guards against duplicate cloning when an issue was already in a Done status
    or already carries an inward clone link.
    """
    if not transitioned_issue.is_done():
        return False
    if previous_issue is not None and previous_issue.is_done():
        return False
    if has_inward_clone_link(transitioned_issue) or has_inward_clone_link(previous_issue):
        return False
    recreate_after = transitioned_issue.recreate_after
    return bool(recreate_after and recreate_after.strip())
