"""Unit tests for fallback polling loop."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock

from jira_dashboard.domain import StatusCategory
from jira_dashboard.presentation import main
from jira_dashboard.presentation.main import fallback_polling_loop, poll_board_issues


def test_poll_board_issues_detects_delta_and_broadcasts(monkeypatch) -> None:
    """Verify poll_board_issues broadcasts delta updates when issue state changes."""

    async def _test() -> None:
        # Seed initial state in _cached_issue_state
        main._cached_issue_state.clear()
        main._cached_issue_state["PROJ-101"] = "todo:Configure Ingress:2026-10-04T00:00:00Z"

        # Mock broadcast_mutation_event
        mock_broadcast = AsyncMock()
        monkeypatch.setattr(main, "broadcast_mutation_event", mock_broadcast)

        # Transition PROJ-101 in fake client to Done
        await main.jira_client.transition_issue("PROJ-101", StatusCategory.DONE)

        # Execute direct poll
        await poll_board_issues("engineering-1")

        # Verify broadcast was called with updated issue
        assert mock_broadcast.called
        kwargs = mock_broadcast.call_args[1]
        args = mock_broadcast.call_args[0]
        event_type = kwargs.get("event_type") or (args[0] if len(args) > 0 else None)
        message = kwargs.get("message") or (args[1] if len(args) > 1 else None)
        assert event_type == "issue_transitioned"
        assert message["event"] == "issue_transitioned"
        assert message["issue_key"] == "PROJ-101"
        assert message["status_category"] == "done"

    asyncio.run(_test())


def test_fallback_polling_loop_lifecycle() -> None:
    """Verify fallback_polling_loop runs and halts cleanly on stop_event."""

    async def _test() -> None:
        stop_event = asyncio.Event()

        task = asyncio.create_task(
            fallback_polling_loop(poll_interval=10, board_id="engineering-1", stop_event=stop_event)
        )
        await asyncio.sleep(0.01)
        stop_event.set()
        await task
        assert stop_event.is_set()

    asyncio.run(_test())


def test_poll_board_issues_detects_assignee_rename_and_updates_storage(monkeypatch) -> None:
    """Verify polling detects assignee display name change and refreshes storage."""
    from unittest.mock import MagicMock

    from jira_dashboard.domain.models import IssueType, JiraIssue, JiraStatus, JiraUser, Priority

    async def _test() -> None:
        issue_old = JiraIssue(
            id="201",
            key="HOME-201",
            summary="Clean kitchen",
            issue_type=IssueType.TASK,
            priority=Priority.MEDIUM,
            status=JiraStatus(id="10", name="To Do", category=StatusCategory.TODO),
            assignee=JiraUser(account_id="acc-1", display_name="Old Name"),
            updated_at="2026-10-05T10:00:00Z",
        )
        issue_renamed = issue_old.model_copy(
            update={"assignee": JiraUser(account_id="acc-1", display_name="New Name")}
        )

        main._cached_issue_state.clear()
        mock_broadcast = AsyncMock()
        mock_replace = MagicMock()
        monkeypatch.setattr(main, "broadcast_mutation_event", mock_broadcast)
        monkeypatch.setattr(main.storage, "replace_all_issues", mock_replace)

        # First poll seeds state with old name
        monkeypatch.setattr(
            main.jira_client, "get_board_issues", AsyncMock(return_value=[issue_old])
        )
        await poll_board_issues("HOME")
        assert not mock_broadcast.called

        # Second poll returns same updated_at, but assignee display_name changed
        monkeypatch.setattr(
            main.jira_client, "get_board_issues", AsyncMock(return_value=[issue_renamed])
        )
        await poll_board_issues("HOME")

        assert mock_broadcast.called
        assert mock_replace.call_count >= 2
        assert mock_replace.call_args[0][0][0].assignee.display_name == "New Name"

    asyncio.run(_test())
