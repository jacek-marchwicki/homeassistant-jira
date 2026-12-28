"""Model Context Protocol (MCP) Server for Home Assistant and Home Tasks Dashboard.

Exposes standard JSON-RPC 2.0 endpoints for Gemini, Claude, and other MCP clients:
- Streamable HTTP: POST /mcp
- SSE Transport: GET /sse and POST /messages?session_id=...
"""

from __future__ import annotations

import asyncio
import base64
import inspect
import json
import logging
import struct
import time
import uuid
from collections.abc import Callable
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

from jira_dashboard import __version__
from jira_dashboard.adapters import (
    JiraClientProtocol,
    StorageProtocol,
    clone_recurring_issue_if_needed,
)
from jira_dashboard.domain import (
    IssueType,
    JiraIssue,
    JiraUser,
    Priority,
    StatusCategory,
    compute_top_rank_and_before_key,
    is_temp_issue_key,
    issue_sort_key,
)

logger = logging.getLogger(__name__)

MCP_PROTOCOL_VERSION = "2024-11-05"
SERVER_NAME = "home-tasks-manager"
SERVER_TITLE = "Home Tasks Manager"
SERVER_DESCRIPTION = "Home Tasks Manager MCP server for Home Assistant and Google Cloud."
SERVER_VERSION = __version__

MCP_APP_EXTENSION_ID = "io.modelcontextprotocol/ui"
MCP_APP_MIME_TYPE = "text/html;profile=mcp-app"
MCP_APP_TASK_CARD_URI = "ui://home-tasks/task-card"
MCP_APP_TASK_CARD_CSP: dict[str, Any] = {
    "connectDomains": [],
    "resourceDomains": [],
}
MCP_APP_TASK_CARD_UI_META: dict[str, Any] = {
    "csp": MCP_APP_TASK_CARD_CSP,
    "prefersBorder": True,
    "availableDisplayModes": ["inline", "fullscreen"],
}
MCP_TASK_CARD_TOOL_NAMES = frozenset(
    {
        "home_tasks_create_task",
        "home_tasks_edit_task",
        "home_tasks_assign_task",
        "home_tasks_transition_task",
        "home_tasks_add_comment",
        "home_tasks_get_task",
    }
)

_ASSETS_DIR = Path(__file__).resolve().parent / "assets"
CANDIDATE_MCP_TASK_CARD_PATHS: list[Path] = [
    Path(__file__).resolve().parent.parent.parent.parent.parent
    / "frontend"
    / "dist"
    / "mcp-apps"
    / "task-card.html",
    Path.cwd() / "frontend" / "dist" / "mcp-apps" / "task-card.html",
    Path("/app/frontend/dist/mcp-apps/task-card.html"),
]

_FALLBACK_TASK_CARD_HTML = """<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Home Tasks Manager</title></head>
<body><div id="root">Home Tasks Manager MCP App bundle not built yet.</div></body>
</html>"""


@lru_cache(maxsize=1)
def get_task_card_html() -> str:
    """Load the compiled single-file MCP App HTML bundle for the task card view."""
    for candidate in CANDIDATE_MCP_TASK_CARD_PATHS:
        if candidate.is_file():
            return candidate.read_text(encoding="utf-8")
    return _FALLBACK_TASK_CARD_HTML


def is_public_mcp_request(method: str | None, params: Any = None) -> bool:
    """Return True for discovery/static-UI MCP requests allowed prior to OAuth."""
    if method in (
        "initialize",
        "ping",
        "tools/list",
        "notifications/initialized",
        "resources/list",
        "resources/templates/list",
    ):
        return True
    if method == "resources/read" and isinstance(params, dict):
        uri = str(params.get("uri") or "").strip()
        return uri.startswith("ui://home-tasks/")
    return False


TOOL_ALIASES: dict[str, str] = {
    "jira_get_board": "home_tasks_get_board",
    "jira_list_users": "home_tasks_list_users",
    "jira_create_issue": "home_tasks_create_task",
    "home_tasks_create_issue": "home_tasks_create_task",
    "jira_edit_issue": "home_tasks_edit_task",
    "home_tasks_edit_issue": "home_tasks_edit_task",
    "jira_assign_issue": "home_tasks_assign_task",
    "home_tasks_assign_issue": "home_tasks_assign_task",
    "jira_list_issues": "home_tasks_list_tasks",
    "home_tasks_list_issues": "home_tasks_list_tasks",
    "jira_get_issue": "home_tasks_get_task",
    "home_tasks_get_issue": "home_tasks_get_task",
    "jira_transition_issue": "home_tasks_transition_task",
    "home_tasks_transition_issue": "home_tasks_transition_task",
    "jira_add_comment": "home_tasks_add_comment",
}


def normalize_tool_name(name: str) -> str:
    """Normalize legacy or alias tool names to canonical Home Tasks MCP tool names."""
    return TOOL_ALIASES.get(name, name)


@lru_cache(maxsize=1)
def get_icon_png_bytes() -> bytes:
    """Load the packaged 192x192 Home Tasks Manager PNG icon bytes."""
    return (_ASSETS_DIR / "home-tasks-manager.png").read_bytes()


@lru_cache(maxsize=1)
def get_icon_svg_bytes() -> bytes:
    """Load the packaged Home Tasks Manager SVG icon bytes."""
    return (_ASSETS_DIR / "home-tasks-manager.svg").read_bytes()


@lru_cache(maxsize=1)
def get_icon_ico_bytes() -> bytes:
    """Build a valid ICO container wrapping the 192x192 PNG icon."""
    png_data = get_icon_png_bytes()
    header = struct.pack("<HHH", 0, 1, 1)
    entry = struct.pack("<BBBBHHII", 192, 192, 0, 0, 1, 32, len(png_data), 22)
    return header + entry + png_data


@lru_cache(maxsize=1)
def _get_inline_server_icons() -> tuple[dict[str, Any], ...]:
    """Build base64 data-URI icons valid under any transport or host scheme."""
    png_b64 = base64.b64encode(get_icon_png_bytes()).decode("ascii")
    svg_b64 = base64.b64encode(get_icon_svg_bytes()).decode("ascii")
    return (
        {
            "src": f"data:image/png;base64,{png_b64}",
            "mimeType": "image/png",
            "sizes": ["192x192"],
        },
        {
            "src": f"data:image/svg+xml;base64,{svg_b64}",
            "mimeType": "image/svg+xml",
            "sizes": ["any"],
        },
    )


def get_server_icons(base_url: str = "") -> list[dict[str, Any]]:
    """Return MCP Icon objects for Home Tasks Manager.

    Includes public HTTPS icon URLs first when served over HTTPS, followed by
    inline base64 data-URI icons so clients never receive insecure http:// URLs.
    """
    icons: list[dict[str, Any]] = []
    clean_base = base_url.strip().rstrip("/")
    if clean_base.startswith("https://"):
        icons.extend(
            [
                {
                    "src": f"{clean_base}/pwa-192x192.png",
                    "mimeType": "image/png",
                    "sizes": ["192x192"],
                },
                {
                    "src": f"{clean_base}/favicon.svg",
                    "mimeType": "image/svg+xml",
                    "sizes": ["any"],
                },
            ]
        )
    icons.extend(dict(item) for item in _get_inline_server_icons())
    return icons


AVAILABLE_TOOLS: list[dict[str, Any]] = [
    {
        "name": "home_tasks_get_board",
        "description": (
            "Retrieve tasks from the board formatted as on the People board, grouped by "
            "person/assignee. Defaults to showing active tasks (start_date <= today) and "
            "hiding epics and child account tasks. Returns start_date, due_date, end_date, "
            "recreate_after, and dashboard task URLs."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "username": {
                    "type": "string",
                    "description": (
                        "Filter tasks for a specific user (by name, account ID, or 'unassigned')"
                    ),
                },
                "active_only": {
                    "type": "boolean",
                    "default": True,
                    "description": (
                        "Hide future tasks where start_date is after today (default: true)"
                    ),
                },
                "hide_epics": {
                    "type": "boolean",
                    "default": True,
                    "description": "Hide Epic issue types (default: true)",
                },
                "show_child_tasks": {
                    "type": "boolean",
                    "default": False,
                    "description": "Show tasks assigned to child accounts (default: false)",
                },
                "search": {
                    "type": "string",
                    "description": "Optional substring to filter tasks by summary or key",
                },
                "include_all_done": {
                    "type": "boolean",
                    "default": False,
                    "description": (
                        "Include Done tasks completed more than 24 hours ago (default: false)"
                    ),
                },
            },
        },
        "annotations": {
            "readOnlyHint": True,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
    },
    {
        "name": "home_tasks_list_users",
        "description": (
            "List all known and assignable users on the task board, with their display names, "
            "account IDs, and account types (parent/child)."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "search": {
                    "type": "string",
                    "description": "Optional substring to filter users by display name",
                },
            },
        },
        "annotations": {
            "readOnlyHint": True,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
    },
    {
        "name": "home_tasks_create_task",
        "description": (
            "Create a new task on the board with full GUI options and defaults. "
            "Defaults: task_type='Task', priority='Medium', status='Ready'. "
            "Returns the created task with direct dashboard task URLs "
            "('url', 'dashboard_url', 'task_url')."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "summary": {
                    "type": "string",
                    "description": "Summary or title of the task (required)",
                },
                "description": {
                    "type": "string",
                    "description": "Detailed description or markdown content",
                },
                "task_type": {
                    "type": "string",
                    "enum": ["Task", "Story", "Bug", "Epic", "Subtask"],
                    "default": "Task",
                    "description": "Task type (defaults to Task)",
                },
                "issue_type": {
                    "type": "string",
                    "enum": ["Task", "Story", "Bug", "Epic", "Subtask"],
                    "description": "Alias for task_type",
                },
                "priority": {
                    "type": "string",
                    "enum": ["Lowest", "Low", "Medium", "High", "Highest"],
                    "default": "Medium",
                    "description": "Priority level (defaults to Medium)",
                },
                "assignee": {
                    "type": "string",
                    "description": "Assignee username, display name, or account ID",
                },
                "status": {
                    "type": "string",
                    "default": "Ready",
                    "description": "Initial status name (defaults to 'Ready')",
                },
                "start_date": {
                    "type": "string",
                    "description": "Start date in YYYY-MM-DD format",
                },
                "due_date": {
                    "type": "string",
                    "description": "Due / end date in YYYY-MM-DD format",
                },
                "end_date": {
                    "type": "string",
                    "description": "Alias for due_date (YYYY-MM-DD)",
                },
                "recreate_after": {
                    "type": "string",
                    "description": (
                        "Recurring schedule interval (e.g. '1d', '1w', '2w', '1m', '1y')"
                    ),
                },
            },
            "required": ["summary"],
        },
        "annotations": {
            "readOnlyHint": False,
            "destructiveHint": False,
            "idempotentHint": False,
            "openWorldHint": False,
        },
        "_meta": {"ui": {"resourceUri": MCP_APP_TASK_CARD_URI}},
    },
    {
        "name": "home_tasks_edit_task",
        "description": (
            "Edit an existing task on the board. Supports modifying summary, description, "
            "task_type, priority, status, assignee, start_date, due_date, recreate_after, "
            "and story_points."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "task_key": {
                    "type": "string",
                    "description": "Task key to edit (e.g. HOME-101)",
                },
                "issue_key": {
                    "type": "string",
                    "description": "Alias for task_key",
                },
                "summary": {
                    "type": "string",
                    "description": "New summary or title of the task",
                },
                "description": {
                    "type": "string",
                    "description": "New detailed markdown description",
                },
                "task_type": {
                    "type": "string",
                    "enum": ["Task", "Story", "Bug", "Epic", "Subtask"],
                    "description": "New task type",
                },
                "issue_type": {
                    "type": "string",
                    "enum": ["Task", "Story", "Bug", "Epic", "Subtask"],
                    "description": "Alias for task_type",
                },
                "priority": {
                    "type": "string",
                    "enum": ["Lowest", "Low", "Medium", "High", "Highest"],
                    "description": "New priority level",
                },
                "status": {
                    "type": "string",
                    "description": (
                        "Target status name (e.g. 'To Do', 'In Progress', 'Done') or "
                        "category ('todo', 'in_progress', 'done')"
                    ),
                },
                "assignee": {
                    "type": "string",
                    "description": (
                        "Username, display name, or account ID of new assignee. "
                        "Pass empty string or 'unassigned' to unassign."
                    ),
                },
                "start_date": {
                    "type": "string",
                    "description": "Start date in YYYY-MM-DD format (pass empty string to clear)",
                },
                "due_date": {
                    "type": "string",
                    "description": (
                        "Due / end date in YYYY-MM-DD format (pass empty string to clear)"
                    ),
                },
                "end_date": {
                    "type": "string",
                    "description": "Alias for due_date (YYYY-MM-DD)",
                },
                "recreate_after": {
                    "type": "string",
                    "description": (
                        "Recurring schedule interval (e.g. '1d', '1w', '2w', '1m', '1y', "
                        "or empty string to clear)"
                    ),
                },
                "story_points": {
                    "type": "number",
                    "description": "Story points estimate",
                },
            },
        },
        "annotations": {
            "readOnlyHint": False,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
        "_meta": {"ui": {"resourceUri": MCP_APP_TASK_CARD_URI}},
    },
    {
        "name": "home_tasks_assign_task",
        "description": (
            "Assign or reassign a task to a user by username/display name or account ID, "
            "or unassign it by passing an empty string or 'unassigned'."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "task_key": {
                    "type": "string",
                    "description": "Task key (e.g. HOME-101)",
                },
                "issue_key": {
                    "type": "string",
                    "description": "Alias for task_key",
                },
                "assignee": {
                    "type": "string",
                    "description": (
                        "Username, display name, or account ID of the new assignee. "
                        "Pass empty string or 'unassigned' to unassign."
                    ),
                },
            },
            "required": ["assignee"],
        },
        "annotations": {
            "readOnlyHint": False,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
        "_meta": {"ui": {"resourceUri": MCP_APP_TASK_CARD_URI}},
    },
    {
        "name": "home_tasks_list_tasks",
        "description": "List all tasks on the board with optional category filtering.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "category": {
                    "type": "string",
                    "enum": ["todo", "in_progress", "done"],
                    "description": "Filter tasks by status category",
                },
                "search": {
                    "type": "string",
                    "description": "Optional substring to filter task summaries",
                },
            },
        },
        "annotations": {
            "readOnlyHint": True,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
    },
    {
        "name": "home_tasks_get_task",
        "description": "Retrieve full details and comments for a task by key (e.g. HOME-101).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "task_key": {
                    "type": "string",
                    "description": "Task key (e.g. HOME-101)",
                },
                "issue_key": {
                    "type": "string",
                    "description": "Alias for task_key",
                },
            },
        },
        "annotations": {
            "readOnlyHint": True,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
        "_meta": {"ui": {"resourceUri": MCP_APP_TASK_CARD_URI}},
    },
    {
        "name": "home_tasks_transition_task",
        "description": "Transition a task to a target category (todo, in_progress, done).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "task_key": {
                    "type": "string",
                    "description": "Task key (e.g. HOME-101)",
                },
                "issue_key": {
                    "type": "string",
                    "description": "Alias for task_key",
                },
                "target_category": {
                    "type": "string",
                    "enum": ["todo", "in_progress", "done"],
                    "description": "Target status category",
                },
            },
            "required": ["target_category"],
        },
        "annotations": {
            "readOnlyHint": False,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
        "_meta": {"ui": {"resourceUri": MCP_APP_TASK_CARD_URI}},
    },
    {
        "name": "home_tasks_add_comment",
        "description": "Add a text comment to an existing task.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "task_key": {
                    "type": "string",
                    "description": "Task key (e.g. HOME-101)",
                },
                "issue_key": {
                    "type": "string",
                    "description": "Alias for task_key",
                },
                "body": {
                    "type": "string",
                    "description": "Text body of the comment",
                },
            },
            "required": ["body"],
        },
        "annotations": {
            "readOnlyHint": False,
            "destructiveHint": False,
            "idempotentHint": False,
            "openWorldHint": False,
        },
        "_meta": {"ui": {"resourceUri": MCP_APP_TASK_CARD_URI}},
    },
]


class MCPServerHandler:
    """Handles JSON-RPC 2.0 processing for the Model Context Protocol."""

    def __init__(
        self,
        jira_client: JiraClientProtocol,
        storage: StorageProtocol,
        base_url: str = "",
        broadcast_func: Any = None,
        on_issue_created: Any = None,
        get_cached_issues: Callable[[], list[JiraIssue] | None] | None = None,
    ) -> None:
        self.jira_client = jira_client
        self.storage = storage
        self.base_url = base_url
        self.broadcast_func = broadcast_func
        self.on_issue_created = on_issue_created
        self.get_cached_issues = get_cached_issues
        self.sessions: dict[str, asyncio.Queue[str]] = {}

    def _get_issues(self) -> list[JiraIssue]:
        """Return issues from warm in-memory board cache when available, else storage."""
        if self.get_cached_issues is not None:
            cached = self.get_cached_issues()
            if cached is not None:
                return list(cached)
        return self.storage.get_issues()

    def _create_queue(self) -> asyncio.Queue[str]:
        try:
            return asyncio.Queue()
        except RuntimeError:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            return asyncio.Queue()

    def create_session(self) -> str:
        """Create a new SSE session ID and message queue."""
        session_id = str(uuid.uuid4())
        self.sessions[session_id] = self._create_queue()
        return session_id

    def get_or_create_session(self, session_id: str) -> asyncio.Queue[str]:
        """Retrieve existing session queue or create a new one."""
        if session_id not in self.sessions:
            self.sessions[session_id] = self._create_queue()
        return self.sessions[session_id]

    def remove_session(self, session_id: str) -> None:
        """Clean up an SSE session."""
        self.sessions.pop(session_id, None)

    def format_issue(self, issue: JiraIssue, base_url: str = "") -> dict[str, Any]:
        """Format a JiraIssue into standard MCP dictionary with Dashboard task URL."""
        host = (base_url or self.base_url or "http://localhost:8000").rstrip("/")
        dashboard_url = f"{host}/task/{issue.key}"
        return {
            "key": issue.key,
            "summary": issue.summary,
            "description": issue.description or "",
            "url": dashboard_url,
            "task_url": dashboard_url,
            "dashboard_url": dashboard_url,
            "dashboard_task_url": dashboard_url,
            "status": {
                "name": issue.status.name,
                "category": issue.status.category.value,
            },
            "status_name": issue.status.name,
            "status_category": issue.status.category.value,
            "priority": (
                issue.priority.value
                if hasattr(issue.priority, "value")
                else str(issue.priority).lower()
            ),
            "issue_type": (
                issue.issue_type.value
                if hasattr(issue.issue_type, "value")
                else str(issue.issue_type).lower()
            ),
            "assignee": issue.assignee.display_name if issue.assignee else "Unassigned",
            "assignee_account_id": issue.assignee.account_id if issue.assignee else None,
            "start_date": issue.start_date,
            "due_date": issue.due_date,
            "end_date": issue.due_date,
            "recreate_after": issue.recreate_after,
            "rank": issue.rank,
            "issue_links": [
                {
                    "id": link.id,
                    "relationship": link.relationship,
                    "direction": link.direction,
                    "issue": {
                        "key": link.issue.key,
                        "summary": link.issue.summary,
                        "status": (
                            {
                                "name": link.issue.status.name,
                                "category": link.issue.status.category.value,
                            }
                            if link.issue.status
                            else None
                        ),
                        "url": f"{host}/task/{link.issue.key}",
                    },
                }
                for link in issue.issue_links
            ],
        }

    async def get_known_users(
        self,
        stored_issues: list[JiraIssue] | None = None,
    ) -> list[dict[str, Any]]:
        """Retrieve all known and assignable users with account types (parent/child)."""
        issues = stored_issues if stored_issues is not None else self._get_issues()
        proj: str | None = None
        for issue in issues:
            if "-" in issue.key and not is_temp_issue_key(issue.key):
                proj = issue.key.split("-")[0]
                break

        client_users: list[JiraUser] = []
        try:
            client_users = await self.jira_client.get_assignable_users(project_key=proj)
        except Exception as exc:
            logger.debug("Failed fetching client users: %s", exc)

        users_map: dict[str, JiraUser] = {}
        if client_users:
            for u in client_users:
                if u.account_id:
                    users_map[u.account_id] = u
            for issue in issues:
                if not issue.is_done() and issue.assignee and issue.assignee.account_id:
                    users_map.setdefault(issue.assignee.account_id, issue.assignee)
        else:
            for issue in issues:
                if not issue.is_done() and issue.assignee and issue.assignee.account_id:
                    users_map[issue.assignee.account_id] = issue.assignee
            if not users_map:
                for issue in issues:
                    if issue.assignee and issue.assignee.account_id:
                        users_map[issue.assignee.account_id] = issue.assignee

        account_types = self.storage.get_account_types()
        result: list[dict[str, Any]] = []
        for u in users_map.values():
            key = u.display_name.strip().lower()
            acc_type = account_types.get(key, "parent")
            result.append(
                {
                    "display_name": u.display_name,
                    "account_id": u.account_id,
                    "account_type": acc_type,
                }
            )
        # Sort alphabetically by display name
        result.sort(key=lambda x: x["display_name"].lower())
        return result

    async def execute_tool(
        self, name: str, arguments: dict[str, Any], base_url: str = ""
    ) -> dict[str, Any]:
        """Execute a registered Home Tasks MCP tool and return result."""
        effective_base = base_url or self.base_url

        normalized_name = normalize_tool_name(name)

        if normalized_name == "home_tasks_list_users":
            users = await self.get_known_users()
            search = str(arguments.get("search", "")).strip().lower()
            if search:
                users = [u for u in users if search in u["display_name"].lower()]
            return {"users": users}

        if normalized_name == "home_tasks_get_board":
            issues = self.storage.get_issues() or await self.jira_client.get_board_issues(
                "engineering-1"
            )
            today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
            now_ts = time.time()
            account_types = self.storage.get_account_types()

            # Filter options
            active_only = arguments.get("active_only", True)
            hide_epics = arguments.get("hide_epics", True)
            show_child_tasks = arguments.get("show_child_tasks", False)
            include_all_done = arguments.get("include_all_done", False)
            user_filter = str(arguments.get("username") or arguments.get("user") or "").strip()
            search = str(arguments.get("search", "")).strip().lower()

            filtered: list[JiraIssue] = []
            for issue in issues:
                # 1. Epics filter
                if hide_epics:
                    itype = (
                        issue.issue_type.value
                        if hasattr(issue.issue_type, "value")
                        else str(issue.issue_type)
                    ).lower()
                    if itype == "epic":
                        continue

                # 2. Active filter (start_date <= today)
                if active_only and issue.start_date:
                    if str(issue.start_date).strip() > today:
                        continue

                # 3. Child account filter
                if not show_child_tasks and issue.assignee:
                    child_key = issue.assignee.display_name.strip().lower()
                    is_child = account_types.get(child_key) == "child"
                    if is_child and (not user_filter or user_filter.lower() not in child_key):
                        continue

                # 4. Done within 24h filter (unless include_all_done=True)
                if not include_all_done and issue.is_done():
                    if (now_ts - issue.updated_at_epoch()) > 86400:
                        continue

                # 5. User filter
                if user_filter:
                    u_clean = user_filter.lower()
                    if u_clean in ("unassigned", "none"):
                        if issue.assignee is not None:
                            continue
                    else:
                        if not issue.assignee:
                            continue
                        name_match = u_clean in issue.assignee.display_name.lower()
                        id_match = u_clean == issue.assignee.account_id.lower()
                        if not (name_match or id_match):
                            continue

                # 6. Text search filter
                if search:
                    matches_summary = search in (issue.summary or "").lower()
                    matches_key = search in (issue.key or "").lower()
                    matches_desc = search in (issue.description or "").lower()
                    if not (matches_summary or matches_key or matches_desc):
                        continue

                filtered.append(issue)

            # Sort filtered issues by board rank & updated order
            filtered.sort(key=issue_sort_key)

            # Group issues by person matching the People board columns
            known_users = await self.get_known_users(stored_issues=issues)
            people_groups: dict[str, dict[str, Any]] = {}
            for u in known_users:
                people_groups[u["account_id"]] = {
                    "display_name": u["display_name"],
                    "account_id": u["account_id"],
                    "account_type": u["account_type"],
                    "task_count": 0,
                    "tasks": [],
                }
            unassigned_group: dict[str, Any] = {
                "display_name": "Unassigned",
                "account_id": None,
                "account_type": "parent",
                "task_count": 0,
                "tasks": [],
            }

            for issue in filtered:
                formatted = self.format_issue(issue, effective_base)
                if issue.assignee and issue.assignee.account_id in people_groups:
                    people_groups[issue.assignee.account_id]["tasks"].append(formatted)
                    people_groups[issue.assignee.account_id]["task_count"] += 1
                elif issue.assignee:
                    # Dynamically add person if not in known users
                    acc_type = account_types.get(
                        issue.assignee.display_name.strip().lower(), "parent"
                    )
                    people_groups[issue.assignee.account_id] = {
                        "display_name": issue.assignee.display_name,
                        "account_id": issue.assignee.account_id,
                        "account_type": acc_type,
                        "task_count": 1,
                        "tasks": [formatted],
                    }
                else:
                    unassigned_group["tasks"].append(formatted)
                    unassigned_group["task_count"] += 1

            # Include only people who have tasks, or who match the specific user filter
            visible_people = [
                p
                for p in people_groups.values()
                if p["task_count"] > 0
                or (user_filter and user_filter.lower() in p["display_name"].lower())
            ]
            if unassigned_group["task_count"] > 0 or (
                user_filter and user_filter.lower() in ("unassigned", "none")
            ):
                visible_people.append(unassigned_group)

            formatted_tasks = [self.format_issue(i, effective_base) for i in filtered]
            return {
                "board_name": "Home Tasks Manager",
                "filters_applied": {
                    "active_only": active_only,
                    "hide_epics": hide_epics,
                    "show_child_tasks": show_child_tasks,
                    "user_filter": user_filter or None,
                    "search": search or None,
                },
                "total_tasks": len(formatted_tasks),
                "people": visible_people,
                "tasks": formatted_tasks,
                "issues": formatted_tasks,
            }

        if normalized_name == "home_tasks_list_tasks":
            issues = self.storage.get_issues() or await self.jira_client.get_board_issues(
                "engineering-1"
            )
            category = arguments.get("category")
            search = arguments.get("search", "").lower().strip()
            filtered = issues
            if category:
                filtered = [i for i in filtered if i.status.category.value == category]
            if search:
                filtered = [i for i in filtered if search in i.summary.lower()]
            formatted_issues = [self.format_issue(i, effective_base) for i in filtered]
            return {"issues": formatted_issues, "tasks": formatted_issues}

        if normalized_name == "home_tasks_get_task":
            task_key = str(
                arguments.get("task_key")
                or arguments.get("issue_key")
                or arguments.get("key")
                or ""
            ).strip()
            if not task_key:
                raise ValueError("task_key is required")
            task_key = self.storage.resolve_issue_key(task_key)
            issue = self.storage.get_issue(task_key) or await self.jira_client.get_issue(task_key)
            if not issue:
                raise ValueError(f"Task {task_key} not found")
            return self.format_issue(issue, effective_base)

        if normalized_name == "home_tasks_create_task":
            summary = arguments.get("summary", "")
            description = arguments.get("description", "")
            issue_type_str = (
                str(arguments.get("task_type") or arguments.get("issue_type", "task"))
                .lower()
                .strip()
            )
            priority_str = str(arguments.get("priority", "medium")).lower().strip()
            status_arg = arguments.get("status")
            status_name = (
                str(status_arg).strip()
                if status_arg is not None and str(status_arg).strip()
                else "Ready"
            )
            start_date = arguments.get("start_date")
            due_date = arguments.get("due_date") or arguments.get("end_date")
            recreate_after = arguments.get("recreate_after")
            assignee_arg = arguments.get("assignee")

            existing_issues = self._get_issues()

            assignee_name: str | None = None
            assignee_account_id: str | None = None
            if assignee_arg:
                known = await self.get_known_users(stored_issues=existing_issues)
                clean = str(assignee_arg).strip().lower()
                matched_user = next(
                    (
                        u
                        for u in known
                        if u["account_id"].lower() == clean
                        or u["display_name"].lower() == clean
                        or clean in u["display_name"].lower()
                    ),
                    None,
                )
                if matched_user:
                    assignee_name = matched_user["display_name"]
                    assignee_account_id = matched_user["account_id"]
                else:
                    assignee_name = str(assignee_arg).strip()

            if not existing_issues:
                try:
                    existing_issues = await self.jira_client.get_board_issues("1")
                except Exception:
                    existing_issues = []

            top_rank, rank_before_key = compute_top_rank_and_before_key(existing_issues)

            created = await self.jira_client.create_issue(
                summary=summary,
                description=description,
                issue_type=IssueType(issue_type_str),
                priority=Priority(priority_str),
                status_name=status_name,
                assignee_name=assignee_name,
                assignee_account_id=assignee_account_id,
                start_date=start_date,
                due_date=due_date,
                recreate_after=recreate_after,
                rank=top_rank,
                rank_before_key=rank_before_key,
            )

            # If Jira created the issue in a default status (e.g. To Do),
            # transition to requested status
            if created.status.name.lower() != status_name.lower():
                clean_status = status_name.strip().lower()
                clean_cat = clean_status.replace(" ", "").replace("_", "")
                target_cat = None
                try:
                    target_cat = StatusCategory(clean_cat)
                except ValueError:
                    pass
                try:
                    transitioned = await self.jira_client.transition_issue(
                        created.key,
                        target_category=target_cat,
                        target_status=status_name,
                    )
                    if transitioned:
                        created = transitioned
                except Exception as exc:
                    logger.warning(
                        "Issue %s created in status '%s', but transition to '%s' failed: %s",
                        created.key,
                        created.status.name,
                        status_name,
                        exc,
                    )

            self.storage.upsert_issue(created)

            if self.on_issue_created:
                res = self.on_issue_created(created)
                if asyncio.iscoroutine(res):
                    await res

            host = (effective_base or "http://localhost:8000").rstrip("/")
            dashboard_url = f"{host}/task/{created.key}"

            if self.broadcast_func:
                issue_dict = created.model_dump(mode="json")
                issue_dict["dashboard_url"] = dashboard_url
                issue_dict["task_url"] = dashboard_url
                await self.broadcast_func(
                    {
                        "event": "issue_created",
                        "issue_key": created.key,
                        "status_category": (
                            created.status.category.value
                            if hasattr(created.status.category, "value")
                            else str(created.status.category)
                        ),
                        "status_name": created.status.name,
                        "dashboard_url": dashboard_url,
                        "issue": issue_dict,
                    }
                )

            return self.format_issue(created, effective_base)

        if normalized_name == "home_tasks_edit_task":
            task_key = str(
                arguments.get("task_key")
                or arguments.get("issue_key")
                or arguments.get("key")
                or ""
            ).strip()
            if not task_key:
                raise ValueError("task_key is required")
            task_key = self.storage.resolve_issue_key(task_key)

            issue = self.storage.get_issue(task_key) or await self.jira_client.get_issue(task_key)
            if not issue:
                raise ValueError(f"Task {task_key} not found")

            summary = arguments.get("summary")
            description = arguments.get("description")
            type_str = arguments.get("task_type") or arguments.get("issue_type")
            issue_type = IssueType(str(type_str).lower().strip()) if type_str else None
            prio_str = arguments.get("priority")
            priority = Priority(str(prio_str).lower().strip()) if prio_str else None

            start_date = arguments.get("start_date")
            due_date = (
                arguments.get("due_date") if "due_date" in arguments else arguments.get("end_date")
            )
            recreate_after = arguments.get("recreate_after")
            story_points = arguments.get("story_points")
            if story_points is not None:
                story_points = float(story_points)

            assignee_arg = arguments.get("assignee")
            assignee_name: str | None = None
            assignee_account_id: str | None = None
            if assignee_arg is not None:
                clean_assignee = str(assignee_arg).strip()
                if clean_assignee.lower() in ("", "unassigned", "none"):
                    assignee_name = ""
                    assignee_account_id = None
                else:
                    known = await self.get_known_users()
                    matched_user = next(
                        (
                            u
                            for u in known
                            if u["account_id"].lower() == clean_assignee.lower()
                            or u["display_name"].lower() == clean_assignee.lower()
                            or clean_assignee.lower() in u["display_name"].lower()
                        ),
                        None,
                    )
                    if matched_user:
                        assignee_name = matched_user["display_name"]
                        assignee_account_id = matched_user["account_id"]
                    else:
                        assignee_name = clean_assignee

            status_arg = (
                arguments.get("status")
                or arguments.get("status_name")
                or arguments.get("target_category")
            )
            status_name: str | None = None
            status_category: StatusCategory | None = None
            if status_arg:
                clean_status = str(status_arg).strip().lower()
                try:
                    status_category = StatusCategory(clean_status)
                except ValueError:
                    status_name = str(status_arg).strip()

            updated = await self.jira_client.update_issue(
                issue_key=task_key,
                summary=summary,
                description=description,
                issue_type=issue_type,
                priority=priority,
                status_category=status_category,
                status_name=status_name,
                assignee_name=assignee_name,
                assignee_account_id=assignee_account_id,
                story_points=story_points,
                due_date=due_date,
                start_date=start_date,
                recreate_after=recreate_after,
            )
            self.storage.upsert_issue(updated)
            if self.broadcast_func:
                issue_dict = updated.model_dump(mode="json")
                host = (effective_base or "http://localhost:8000").rstrip("/")
                issue_dict["dashboard_url"] = f"{host}/task/{updated.key}"
                await self.broadcast_func(
                    {
                        "event": "issue_updated",
                        "issue_key": updated.key,
                        "status_category": updated.status.category.value,
                        "status_name": updated.status.name,
                        "issue": issue_dict,
                    }
                )
            recreated = await clone_recurring_issue_if_needed(
                previous_issue=issue,
                transitioned_issue=updated,
                jira_client=self.jira_client,
                storage=self.storage,
                broadcast_func=self.broadcast_func,
                on_issue_created=self.on_issue_created,
                base_url=effective_base or "http://localhost:8000",
            )
            latest_source = self.storage.get_issue(updated.key) or updated
            result = self.format_issue(latest_source, effective_base)
            if recreated is not None:
                result["recreated_task"] = self.format_issue(recreated, effective_base)
            return result

        if normalized_name == "home_tasks_assign_task":
            task_key = str(
                arguments.get("task_key")
                or arguments.get("issue_key")
                or arguments.get("key")
                or ""
            ).strip()
            if not task_key:
                raise ValueError("task_key is required")
            task_key = self.storage.resolve_issue_key(task_key)
            assignee_arg = str(arguments.get("assignee", "")).strip()

            issue = self.storage.get_issue(task_key) or await self.jira_client.get_issue(task_key)
            if not issue:
                raise ValueError(f"Task {task_key} not found")

            if assignee_arg.lower() in ("", "unassigned", "none"):
                assignee_name = ""
                assignee_account_id = None
            else:
                known = await self.get_known_users()
                clean = assignee_arg.lower()
                matched_user = next(
                    (
                        u
                        for u in known
                        if u["account_id"].lower() == clean
                        or u["display_name"].lower() == clean
                        or clean in u["display_name"].lower()
                    ),
                    None,
                )
                if matched_user:
                    assignee_name = matched_user["display_name"]
                    assignee_account_id = matched_user["account_id"]
                else:
                    assignee_name = assignee_arg
                    assignee_account_id = None

            updated = await self.jira_client.update_issue(
                issue_key=task_key,
                assignee_name=assignee_name,
                assignee_account_id=assignee_account_id,
            )
            self.storage.upsert_issue(updated)
            if self.broadcast_func:
                issue_dict = updated.model_dump(mode="json")
                host = (effective_base or "http://localhost:8000").rstrip("/")
                issue_dict["dashboard_url"] = f"{host}/task/{updated.key}"
                await self.broadcast_func(
                    {
                        "event": "issue_updated",
                        "issue_key": updated.key,
                        "status_category": updated.status.category.value,
                        "status_name": updated.status.name,
                        "issue": issue_dict,
                    }
                )
            return self.format_issue(updated, effective_base)

        if normalized_name == "home_tasks_transition_task":
            task_key = str(
                arguments.get("task_key")
                or arguments.get("issue_key")
                or arguments.get("key")
                or ""
            ).strip()
            if not task_key:
                raise ValueError("task_key is required")
            task_key = self.storage.resolve_issue_key(task_key)
            target_category = arguments.get("target_category", "done")
            cat_enum = StatusCategory(target_category)
            previous_issue = self.storage.get_issue(task_key)
            if previous_issue is None:
                try:
                    previous_issue = await self.jira_client.get_issue(task_key)
                except Exception:
                    previous_issue = None
            transitioned = await self.jira_client.transition_issue(task_key, cat_enum)
            self.storage.upsert_issue(transitioned)
            if self.broadcast_func:
                issue_dict = transitioned.model_dump(mode="json")
                host = (effective_base or "http://localhost:8000").rstrip("/")
                issue_dict["dashboard_url"] = f"{host}/task/{transitioned.key}"
                await self.broadcast_func(
                    {
                        "event": "issue_transitioned",
                        "issue_key": transitioned.key,
                        "status_category": transitioned.status.category.value,
                        "status_name": transitioned.status.name,
                        "issue": issue_dict,
                    }
                )
            recreated = await clone_recurring_issue_if_needed(
                previous_issue=previous_issue,
                transitioned_issue=transitioned,
                jira_client=self.jira_client,
                storage=self.storage,
                broadcast_func=self.broadcast_func,
                on_issue_created=self.on_issue_created,
                base_url=effective_base or "http://localhost:8000",
            )
            latest_source = self.storage.get_issue(transitioned.key) or transitioned
            result = self.format_issue(latest_source, effective_base)
            if recreated is not None:
                result["recreated_task"] = self.format_issue(recreated, effective_base)
            return result

        if normalized_name == "home_tasks_add_comment":
            task_key = str(
                arguments.get("task_key")
                or arguments.get("issue_key")
                or arguments.get("key")
                or ""
            ).strip()
            if not task_key:
                raise ValueError("task_key is required")
            task_key = self.storage.resolve_issue_key(task_key)
            body = arguments.get("body", "")
            comment = await self.jira_client.add_comment(task_key, body)
            issue = await self.jira_client.get_issue(task_key)
            if issue:
                self.storage.upsert_issue(issue)
            result = comment.model_dump(mode="json")
            host = (effective_base or "http://localhost:8000").rstrip("/")
            result["issue_url"] = f"{host}/task/{task_key}"
            result["task_url"] = f"{host}/task/{task_key}"
            return result

        raise ValueError(f"Unknown tool: {name}")

    async def _get_available_statuses(self) -> list[dict[str, str]]:
        """Collect workflow statuses from board metadata and cached issues."""
        statuses: list[dict[str, str]] = []
        seen: set[str] = set()

        def _add_status(status_id: str, name: str, category: str) -> None:
            clean_name = name.strip()
            if not clean_name:
                return
            lowered = clean_name.lower()
            if lowered in seen:
                return
            seen.add(lowered)
            statuses.append(
                {
                    "id": status_id or lowered.replace(" ", "-"),
                    "name": clean_name,
                    "category": category or "todo",
                }
            )

        try:
            meta = self.storage.get_board_metadata()
            if isinstance(meta, dict):
                for col in meta.get("columns") or []:
                    col_name = getattr(col, "name", None)
                    col_cat = getattr(col, "category", None)
                    col_id = getattr(col, "id", "")
                    if isinstance(col_name, str):
                        cat_val = col_cat.value if hasattr(col_cat, "value") else str(col_cat)
                        _add_status(str(col_id), col_name, cat_val)
        except Exception:
            pass

        for issue in self._get_issues():
            if issue.status:
                cat_val = (
                    issue.status.category.value
                    if hasattr(issue.status.category, "value")
                    else str(issue.status.category)
                )
                _add_status(issue.status.id, issue.status.name, cat_val)

        if not statuses:
            _add_status("todo", "Ready", "todo")
            _add_status("inprogress", "In Progress", "inprogress")
            _add_status("done", "Done", "done")
        return statuses

    async def _get_comments_safe(self, task_key: str) -> list[dict[str, Any]]:
        """Fetch comments for a task if supported by the Jira client."""
        get_comments_fn = getattr(self.jira_client, "get_comments", None)
        if not callable(get_comments_fn):
            return []
        try:
            raw = get_comments_fn(task_key)
            if inspect.isawaitable(raw):
                raw = await raw
            if not isinstance(raw, list):
                return []
            formatted: list[dict[str, Any]] = []
            for item in raw:
                if hasattr(item, "model_dump"):
                    formatted.append(item.model_dump(mode="json"))
                elif isinstance(item, dict):
                    formatted.append(item)
            return formatted
        except Exception as exc:
            logger.debug("Skipping comments enrichment for %s: %s", task_key, exc)
            return []

    async def _build_task_structured_content(
        self,
        normalized_tool_name: str,
        tool_args: dict[str, Any],
        tool_output: dict[str, Any],
        base_url: str,
    ) -> dict[str, Any] | None:
        """Build structuredContent with task, users, statuses, and comments for UI views."""
        if normalized_tool_name not in MCP_TASK_CARD_TOOL_NAMES:
            return None

        if normalized_tool_name == "home_tasks_add_comment":
            raw_key = str(
                tool_args.get("task_key")
                or tool_args.get("issue_key")
                or tool_args.get("key")
                or ""
            ).strip()
            task_key = self.storage.resolve_issue_key(raw_key) if raw_key else ""
            issue = self.storage.get_issue(task_key) if task_key else None
            if issue is None and task_key:
                try:
                    get_issue_fn = getattr(self.jira_client, "get_issue", None)
                    if callable(get_issue_fn):
                        maybe_issue = get_issue_fn(task_key)
                        if inspect.isawaitable(maybe_issue):
                            maybe_issue = await maybe_issue
                        if isinstance(maybe_issue, JiraIssue):
                            issue = maybe_issue
                except Exception:
                    issue = None
            structured = self.format_issue(issue, base_url) if issue else {"key": task_key}
            structured["last_comment"] = tool_output
        else:
            task_key = str(tool_output.get("key") or "")
            structured = dict(tool_output)

        structured["available_users"] = await self.get_known_users()
        structured["available_statuses"] = await self._get_available_statuses()
        structured["comments"] = await self._get_comments_safe(task_key) if task_key else []
        return structured

    async def handle_jsonrpc(
        self, request_data: dict[str, Any], base_url: str = ""
    ) -> dict[str, Any] | None:
        """Process an incoming JSON-RPC 2.0 payload according to MCP specification."""
        effective_base = base_url or self.base_url
        msg_id = request_data.get("id")
        method = request_data.get("method")
        params = request_data.get("params") or {}

        # Notification handling (no response required)
        if method == "notifications/initialized":
            return None

        # Standard methods
        if method == "initialize":
            client_version = params.get("protocolVersion") or MCP_PROTOCOL_VERSION
            server_info: dict[str, Any] = {
                "name": SERVER_NAME,
                "title": SERVER_TITLE,
                "version": SERVER_VERSION,
                "description": SERVER_DESCRIPTION,
                "icons": get_server_icons(effective_base),
            }
            clean_base = effective_base.strip().rstrip("/")
            if clean_base.startswith(("https://", "http://")):
                server_info["websiteUrl"] = clean_base

            capabilities: dict[str, Any] = {
                "tools": {"listChanged": False},
                "resources": {"listChanged": False},
            }
            client_caps = params.get("capabilities")
            if isinstance(client_caps, dict):
                client_exts = client_caps.get("extensions")
                if isinstance(client_exts, dict) and MCP_APP_EXTENSION_ID in client_exts:
                    capabilities["extensions"] = {
                        MCP_APP_EXTENSION_ID: {
                            "mimeTypes": [MCP_APP_MIME_TYPE],
                        }
                    }

            return {
                "jsonrpc": "2.0",
                "id": msg_id,
                "result": {
                    "protocolVersion": client_version,
                    "capabilities": capabilities,
                    "serverInfo": server_info,
                    "instructions": SERVER_DESCRIPTION,
                },
            }

        if method == "ping":
            return {"jsonrpc": "2.0", "id": msg_id, "result": {}}

        if method == "tools/list":
            return {
                "jsonrpc": "2.0",
                "id": msg_id,
                "result": {"tools": AVAILABLE_TOOLS},
            }

        if method == "resources/list":
            return {
                "jsonrpc": "2.0",
                "id": msg_id,
                "result": {
                    "resources": [
                        {
                            "uri": MCP_APP_TASK_CARD_URI,
                            "name": "Home Tasks Task Card",
                            "description": (
                                "Interactive Home Tasks Manager task preview and inline editor."
                            ),
                            "mimeType": MCP_APP_MIME_TYPE,
                            "_meta": {"ui": MCP_APP_TASK_CARD_UI_META},
                        }
                    ]
                },
            }

        if method == "resources/templates/list":
            return {
                "jsonrpc": "2.0",
                "id": msg_id,
                "result": {"resourceTemplates": []},
            }

        if method == "resources/read":
            uri = str(params.get("uri") or "").strip()
            if uri == MCP_APP_TASK_CARD_URI:
                return {
                    "jsonrpc": "2.0",
                    "id": msg_id,
                    "result": {
                        "contents": [
                            {
                                "uri": MCP_APP_TASK_CARD_URI,
                                "mimeType": MCP_APP_MIME_TYPE,
                                "text": get_task_card_html(),
                                "_meta": {"ui": MCP_APP_TASK_CARD_UI_META},
                            }
                        ]
                    },
                }
            return {
                "jsonrpc": "2.0",
                "id": msg_id,
                "error": {
                    "code": -32002,
                    "message": f"Resource not found: {uri}",
                },
            }

        if method == "tools/call":
            tool_name = params.get("name", "")
            tool_args = params.get("arguments") or {}
            try:
                tool_output = await self.execute_tool(tool_name, tool_args, base_url=effective_base)
                normalized_name = normalize_tool_name(tool_name)
                result_payload: dict[str, Any] = {
                    "content": [
                        {
                            "type": "text",
                            "text": json.dumps(tool_output, indent=2),
                        }
                    ],
                    "isError": False,
                }
                structured = await self._build_task_structured_content(
                    normalized_name, tool_args, tool_output, effective_base
                )
                if structured is not None:
                    result_payload["structuredContent"] = structured
                return {
                    "jsonrpc": "2.0",
                    "id": msg_id,
                    "result": result_payload,
                }
            except Exception as exc:
                logger.error("Error executing MCP tool %s: %s", tool_name, exc, exc_info=True)
                return {
                    "jsonrpc": "2.0",
                    "id": msg_id,
                    "result": {
                        "content": [
                            {
                                "type": "text",
                                "text": f"Error: {exc}",
                            }
                        ],
                        "isError": True,
                    },
                }

        # Unknown method error
        return {
            "jsonrpc": "2.0",
            "id": msg_id,
            "error": {
                "code": -32601,
                "message": f"Method not found: {method}",
            },
        }
