"""FastAPI Presentation layer for Home Assistant Jira Dashboard.

Provides REST endpoints, WebSocket broadcasting for real-time state synchronization,
Jira webhook ingestion, optional static asset serving for Ingress/standalone deployment,
dynamic Ingress root_path handling, and fallback background polling.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import time
import uuid
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import date as date_cls
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal
from urllib.parse import parse_qs, quote, urlencode, urlparse

import httpx
from fastapi import (
    FastAPI,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException

from jira_dashboard import __version__
from jira_dashboard.adapters import (
    DEFAULT_COLUMNS,
    BlobStorageProtocol,
    EventBusProtocol,
    FakeJiraClient,
    GeminiImageClient,
    HomeAssistantCloudhookManager,
    JiraAPIError,
    JiraSyncWorker,
    JiraWebhookProcessor,
    StorageProtocol,
    compute_background_content_hash,
    create_blob_storage,
    create_event_bus,
    create_gemini_client,
    create_jira_client,
    create_storage,
    register_jira_webhook_if_needed,
)
from jira_dashboard.adapters.jira_client import STATUS_MAP
from jira_dashboard.config import JiraDashboardSettings
from jira_dashboard.domain import (
    BoardColumn,
    IssueType,
    JiraComment,
    JiraIssue,
    JiraStatus,
    JiraTransition,
    JiraUser,
    Priority,
    StatsPeriod,
    StatusCategory,
    TaskStatsResponse,
    aggregate_task_stats,
    compute_period_range,
    compute_top_rank_and_before_key,
    infer_status_category,
    is_temp_issue_key,
    issue_sort_key,
    rank_before,
)
from jira_dashboard.presentation import auth as auth_module
from jira_dashboard.presentation.auth import (
    DEFAULT_SESSION_MAX_AGE,
    SESSION_COOKIE_NAME,
    AuthMode,
    AuthProvider,
    GoogleAuthUser,
    create_session_token,
    verify_session_token,
)
from jira_dashboard.presentation.event_router import AsyncioEventRouter
from jira_dashboard.presentation.mcp import (
    SERVER_DESCRIPTION,
    SERVER_NAME,
    SERVER_TITLE,
    SERVER_VERSION,
    MCPServerHandler,
    get_icon_ico_bytes,
    get_icon_png_bytes,
    get_icon_svg_bytes,
    get_server_icons,
    is_public_mcp_request,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(levelname)s:     %(message)s",
)
logging.getLogger("jira_dashboard").setLevel(logging.INFO)
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Configuration & Client Initialization
# ---------------------------------------------------------------------------

settings = JiraDashboardSettings.load()
jira_client = create_jira_client(settings)
gemini_client: GeminiImageClient | None = create_gemini_client(settings)
storage: StorageProtocol = create_storage(settings)
storage.init_db()
blob_storage: BlobStorageProtocol = create_blob_storage(settings)
event_bus: EventBusProtocol = create_event_bus(settings)
event_router = AsyncioEventRouter(storage=storage, event_bus=event_bus)

# Seed SQLite cache from FakeJiraClient only during testing/simulation mode
if (
    os.environ.get("JIRA_USE_FAKE") == "1"
    and not storage.get_issues()
    and isinstance(jira_client, FakeJiraClient)
):
    storage.save_issues(list(jira_client._issues.values()))
    storage.save_board_meta(
        board_id=settings.jira_board_id,
        board_name="Engineering Sprint Board",
        sprint_name="Active Sprint 42",
        jira_url=settings.jira_url or "https://jira.example.com",
        columns=list(DEFAULT_COLUMNS),
    )


# ---------------------------------------------------------------------------
# Dynamic Home Assistant Ingress ASGI Middleware
# ---------------------------------------------------------------------------


class DynamicIngressMiddleware:
    """ASGI Middleware to dynamically update scope['root_path'] based on X-Ingress-Path header.

    Home Assistant Ingress sends 'X-Ingress-Path: /api/hassio_ingress/<token>'.
    Updating root_path allows FastAPI routing, redirects, and OpenAPI docs
    to function seamlessly behind dynamic Ingress proxies.
    """

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] in ("http", "websocket"):
            headers = dict(scope.get("headers", []))
            ingress_path = headers.get(b"x-ingress-path")
            if ingress_path:
                scope["root_path"] = ingress_path.decode("utf-8").rstrip("/")
        await self.app(scope, receive, send)


# ---------------------------------------------------------------------------
# WebSocket Hub / Connection Manager
# ---------------------------------------------------------------------------


class WebSocketHub:
    """Manages active WebSocket connections."""

    def __init__(self) -> None:
        self.active_connections: list[WebSocket] = []

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)


ws_hub = WebSocketHub()


async def broadcast_mutation_event(
    event_type: str,
    message: dict[str, Any],
    board_id: str | None = None,
) -> None:
    """Record outbox event in storage, publish WAKE_UP via EventBus, and dispatch to WS router."""
    b_id = board_id or message.get("board_id") or settings.jira_board_id
    try:
        new_seq = await event_router.record_and_publish_event(
            board_id=b_id,
            event_type=event_type,
            payload=message,
        )
        logger.info(
            "Broadcast mutation event '%s' sent on board '%s' (seq: %d)",
            event_type,
            b_id,
            new_seq,
        )
    except Exception as exc:
        logger.warning("Could not record outbox event for %s: %s", event_type, exc)


def _issue_state_signature(issue: JiraIssue) -> str:
    """Build a comparable state fingerprint including status, summary, assignee, and timestamp."""
    assignee_sig = (
        f"{issue.assignee.account_id}:{issue.assignee.display_name}" if issue.assignee else ""
    )
    return f"{issue.status.category.value}:{issue.summary}:{assignee_sig}:{issue.updated_at}"


async def _sync_broadcast(event_data: dict[str, Any]) -> None:
    global _cached_board_response
    if _cached_board_response is not None:
        temp_key = event_data.get("temp_key")
        real_issue_dict = event_data.get("issue")
        if temp_key and real_issue_dict:
            real_issue = JiraIssue.model_validate(real_issue_dict)
            _cached_issue_state.pop(temp_key, None)
            _cached_issue_state[real_issue.key] = _issue_state_signature(real_issue)
            replaced = False
            next_issues: list[JiraIssue] = []
            for item in _cached_board_response.issues:
                if item.key == temp_key:
                    next_issues.append(real_issue)
                    replaced = True
                elif item.key != real_issue.key:
                    next_issues.append(item)
            if not replaced:
                next_issues.insert(0, real_issue)
            _cached_board_response.issues = next_issues
            _cached_board_response.issues.sort(key=issue_sort_key)
            real_key = real_issue.key
            temp_hash = storage.get_issue_last_background_hash(temp_key)
            if temp_hash:
                rec = storage.get_background_image(temp_hash)
                if rec:
                    storage.save_background_image(
                        content_hash=temp_hash,
                        file_path=rec.get("file_path", ""),
                        byte_size=rec.get("byte_size", 0),
                        issue_key=real_key,
                    )
        elif event_data.get("event") == "issue_created" and real_issue_dict:
            real_issue = JiraIssue.model_validate(real_issue_dict)
            _cached_issue_state[real_issue.key] = _issue_state_signature(real_issue)
            _cached_board_response.issues = [real_issue] + [
                x for x in _cached_board_response.issues if x.key != real_issue.key
            ]
            _cached_board_response.issues.sort(key=issue_sort_key)
        elif (
            event_data.get("event") in ("issue_updated", "issue_transitioned", "issue_ranked")
            and real_issue_dict
        ):
            real_issue = JiraIssue.model_validate(real_issue_dict)
            _cached_issue_state[real_issue.key] = _issue_state_signature(real_issue)
            idx = next(
                (i for i, x in enumerate(_cached_board_response.issues) if x.key == real_issue.key),
                None,
            )
            if idx is not None:
                _cached_board_response.issues[idx] = real_issue
            else:
                _cached_board_response.issues.insert(0, real_issue)
            _cached_board_response.issues.sort(key=issue_sort_key)
    await broadcast_mutation_event(
        event_type=event_data.get("event", "sync_delta"),
        message=event_data,
        board_id=event_data.get("board_id"),
    )


sync_worker = JiraSyncWorker(storage, jira_client, ws_broadcast_func=_sync_broadcast)


# ---------------------------------------------------------------------------
# Fallback Polling Background Task
# ---------------------------------------------------------------------------

_cached_issue_state: dict[str, str] = {}


def _update_board_cache_from_webhook(
    issue: JiraIssue | None, deleted_key: str | None = None
) -> None:
    global _cached_board_response
    if deleted_key:
        _cached_issue_state.pop(deleted_key, None)
        if _cached_board_response is not None:
            _cached_board_response.issues = [
                x for x in _cached_board_response.issues if x.key != deleted_key
            ]
        return

    if issue:
        _cached_issue_state[issue.key] = _issue_state_signature(issue)
        if _cached_board_response is not None:
            idx = next(
                (i for i, x in enumerate(_cached_board_response.issues) if x.key == issue.key),
                None,
            )
            if idx is not None:
                _cached_board_response.issues[idx] = issue
            else:
                _cached_board_response.issues.insert(0, issue)


webhook_processor = JiraWebhookProcessor(
    jira_client=jira_client,
    storage=storage,
    broadcast_func=broadcast_mutation_event,
    board_cache_updater=_update_board_cache_from_webhook,
)

is_ha_mode = bool(
    os.environ.get("SUPERVISOR_TOKEN")
    or settings.ha_supervisor_token
    or Path("/data/options.json").is_file()
)


async def _on_cloudhook_resolved(cloudhook_url: str) -> None:
    if settings.auto_register_webhook:
        await register_jira_webhook_if_needed(
            jira_client=jira_client,
            webhook_url=cloudhook_url,
            secret=settings.webhook_secret,
        )


ha_cloudhook_mgr = HomeAssistantCloudhookManager(
    ws_url=settings.ha_ws_url,
    supervisor_token=settings.ha_supervisor_token or os.environ.get("SUPERVISOR_TOKEN"),
    webhook_id=settings.ha_webhook_id,
    # Home Assistant Cloudhooks use cryptographically secure bearer URLs managed by Nabu Casa
    # and strip query parameters; direct endpoint /api/webhooks/jira uses settings.webhook_secret.
    webhook_secret=None,
    on_payload=webhook_processor.process_payload,
    on_cloudhook_resolved=_on_cloudhook_resolved,
)


def _merge_preserved_temp_issues(jira_issues: list[JiraIssue]) -> list[JiraIssue]:
    """Merge unsynced local temp issues preserved by storage.replace_all_issues()."""
    jira_keys = {i.key for i in jira_issues}
    try:
        stored_issues = storage.get_issues()
    except Exception:
        return list(jira_issues)
    preserved = [
        item for item in stored_issues if is_temp_issue_key(item.key) and item.key not in jira_keys
    ]
    if not preserved:
        return list(jira_issues)
    merged = list(jira_issues) + preserved
    merged.sort(key=issue_sort_key)
    return merged


async def poll_board_issues(board_id: str, *, force: bool = False) -> None:
    """Fetch board issues and broadcast any detected deltas.

    When ``force`` is False and another instance (or recent refresh) already synced
    this board within 90% of ``settings.polling_interval_seconds``, skips calling Jira
    and refreshes local in-memory state from persisted storage instead.
    """
    global _cached_board_response, _board_cache_timestamp
    if not force and settings.polling_interval_seconds > 0:
        stored_meta = await asyncio.to_thread(storage.get_board_meta, board_id)
        last_synced_at = stored_meta.get("last_synced_at") if stored_meta else None
        if last_synced_at is not None and (time.time() - float(last_synced_at)) < (
            settings.polling_interval_seconds * 0.9
        ):
            logger.debug(
                "Skipping Jira poll for board '%s'; last_synced_at is fresh (%.1fs ago)",
                board_id,
                time.time() - float(last_synced_at),
            )
            stored_issues = await asyncio.to_thread(storage.get_issues)
            if _cached_board_response is not None and stored_issues:
                stored_issues.sort(key=issue_sort_key)
                _cached_board_response.issues = stored_issues
                _board_cache_timestamp = max(_board_cache_timestamp, float(last_synced_at))
            return

    issues = await jira_client.get_board_issues(board_id)
    await asyncio.to_thread(storage.replace_all_issues, issues)
    merged_issues = await asyncio.to_thread(_merge_preserved_temp_issues, issues)
    existing_meta = await asyncio.to_thread(storage.get_board_meta, board_id)
    if existing_meta is not None:
        await asyncio.to_thread(
            storage.save_board_meta,
            board_id=board_id,
            board_name=existing_meta.get("board_name") or f"{board_id.upper()} Board",
            sprint_name=existing_meta.get("sprint_name"),
            jira_url=existing_meta.get("jira_url")
            or settings.jira_url
            or "https://jira.example.com",
            columns=existing_meta.get("columns") or list(DEFAULT_COLUMNS),
        )
    else:
        await asyncio.to_thread(
            storage.save_board_meta,
            board_id=board_id,
            board_name=f"{board_id.upper()} Board",
            sprint_name="Active Issues",
            jira_url=settings.jira_url or "https://jira.example.com",
            columns=list(DEFAULT_COLUMNS),
        )
    if _cached_board_response is not None:
        _cached_board_response.issues = merged_issues
        _board_cache_timestamp = time.time()
    was_seeded = bool(_cached_issue_state)
    for issue in issues:
        state_signature = _issue_state_signature(issue)
        prev_signature = _cached_issue_state.get(issue.key)
        if prev_signature is None:
            if was_seeded:
                logger.info("Polling detected newly created issue %s", issue.key)
                await broadcast_mutation_event(
                    event_type="issue_created",
                    message={
                        "event": "issue_created",
                        "issue_key": issue.key,
                        "board_id": board_id,
                        "status_category": issue.status.category.value,
                        "status_name": issue.status.name,
                        "issue": issue.model_dump(),
                    },
                    board_id=board_id,
                )
        elif prev_signature != state_signature:
            logger.info("Polling detected update on issue %s", issue.key)
            await broadcast_mutation_event(
                event_type="issue_transitioned",
                message={
                    "event": "issue_transitioned",
                    "issue_key": issue.key,
                    "status_category": issue.status.category.value,
                    "status_name": issue.status.name,
                    "issue": issue.model_dump(),
                },
            )
        _cached_issue_state[issue.key] = state_signature


async def fallback_polling_loop(
    poll_interval: int, board_id: str, stop_event: asyncio.Event
) -> None:
    """Periodically poll Jira for board issues if webhook delivery is not directly accessible."""
    logger.info(
        "Starting background polling loop (interval=%ds, board=%s)", poll_interval, board_id
    )
    while not stop_event.is_set():
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=float(poll_interval))
            break
        except asyncio.TimeoutError:
            pass

        try:
            await poll_board_issues(board_id)
        except Exception as exc:
            logger.warning("Error during periodic Jira polling: %s", exc)


# ---------------------------------------------------------------------------
# Request & Response Models
# ---------------------------------------------------------------------------


class TransitionRequest(BaseModel):
    """Payload to transition an issue to a new status category, status name/ID, or transition ID."""

    target_category: StatusCategory | None = None
    target_status: str | None = None
    target_status_id: str | None = None
    transition_id: str | None = None
    allow_category_fallback: bool = False


class RankIssueRequest(BaseModel):
    """Payload to rank an issue relative to other issues or set its rank."""

    rank_before_key: str | None = None
    rank_after_key: str | None = None
    rank: str | None = None
    target_rank: str | None = None


class IssueUpdateRequest(BaseModel):
    """Payload to update an existing issue."""

    summary: str | None = None
    description: str | None = None
    issue_type: IssueType | None = None
    priority: Priority | None = None
    status_id: str | None = None
    status_category: StatusCategory | None = None
    status_name: str | None = None
    transition_id: str | None = None
    assignee_name: str | None = None
    assignee_account_id: str | None = None
    story_points: float | None = None
    due_date: str | None = None
    start_date: str | None = None
    recreate_after: str | None = None
    rank: str | None = None
    target_rank: str | None = None


class IssueCreateRequest(BaseModel):
    """Payload to create a new issue."""

    summary: str
    description: str | None = None
    issue_type: IssueType = IssueType.TASK
    priority: Priority = Priority.MEDIUM
    status_id: str | None = None
    status_category: StatusCategory = StatusCategory.TODO
    status_name: str | None = None
    assignee_name: str | None = None
    assignee_account_id: str | None = None
    story_points: float | None = None
    due_date: str | None = None
    start_date: str | None = None
    recreate_after: str | None = None
    board_id: str | None = None
    project_key: str | None = None
    rank: str | None = None
    target_rank: str | None = None
    rank_before_key: str | None = None
    client_mutation_id: str | None = None
    temp_key: str | None = None


class GeminiUsageStats(BaseModel):
    """Daily image generation statistics for Gemini."""

    enabled: bool = False
    daily_count: int = 0
    daily_limit: int = 50
    model: str | None = None


class BoardResponse(BaseModel):
    """Response containing board metadata, workflow columns, and issues."""

    board_id: str
    board_name: str
    sprint_name: str | None = None
    jira_url: str | None = None
    columns: list[BoardColumn] = []
    issues: list[JiraIssue]
    gemini_configured: bool = False
    gemini_stats: GeminiUsageStats | None = None


def get_gemini_stats() -> GeminiUsageStats:
    """Retrieve current Gemini enablement status and daily usage quota."""
    is_gemini_available = bool(
        gemini_client is not None
        and (
            bool(settings.gemini_api_key and settings.gemini_api_key.strip())
            or os.environ.get("JIRA_USE_FAKE") == "1"
            or os.environ.get("TESTING") == "1"
        )
    )
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    daily_count = storage.get_daily_generation_count(today_str)
    return GeminiUsageStats(
        enabled=is_gemini_available,
        daily_count=daily_count,
        daily_limit=settings.gemini_daily_limit,
        model=settings.gemini_model if is_gemini_available else None,
    )


_cached_board_response: BoardResponse | None = None
_board_cache_timestamp: float = 0.0
_board_cache_lock = asyncio.Lock()
_INITIAL_BOARD_CACHE_TTL_SECONDS: float = float(settings.effective_board_cache_ttl_seconds)
BOARD_CACHE_TTL_SECONDS: float = _INITIAL_BOARD_CACHE_TTL_SECONDS


def _get_board_cache_ttl_seconds() -> float:
    """Return active board cache TTL, respecting runtime settings or module override."""
    if BOARD_CACHE_TTL_SECONDS != _INITIAL_BOARD_CACHE_TTL_SECONDS:
        return float(BOARD_CACHE_TTL_SECONDS)
    return float(settings.effective_board_cache_ttl_seconds)


async def fetch_and_cache_board(force: bool = False) -> BoardResponse:
    """Fetch board metadata and active issues from Jira, updating in-memory cache."""
    global _cached_board_response, _board_cache_timestamp

    cache_ttl = _get_board_cache_ttl_seconds()
    now = time.time()
    if (
        not force
        and _cached_board_response is not None
        and (now - _board_cache_timestamp) < cache_ttl
    ):
        return _cached_board_response

    async with _board_cache_lock:
        cache_ttl = _get_board_cache_ttl_seconds()
        now = time.time()
        if (
            not force
            and _cached_board_response is not None
            and (now - _board_cache_timestamp) < cache_ttl
        ):
            return _cached_board_response

        board_id = settings.jira_board_id

        # On cold container startup (_cached_board_response is None), reuse fresh
        # persisted cache from storage when last_synced_at < cache_ttl.
        if not force and _cached_board_response is None and cache_ttl > 0:
            stored_meta = await asyncio.to_thread(storage.get_board_meta, board_id)
            last_synced_at = stored_meta.get("last_synced_at") if stored_meta else None
            if (
                stored_meta is not None
                and last_synced_at is not None
                and (now - float(last_synced_at)) < cache_ttl
            ):
                stored_issues = await asyncio.to_thread(storage.get_issues)
                if stored_issues:
                    stored_issues.sort(key=issue_sort_key)
                    for issue in stored_issues:
                        _cached_issue_state[issue.key] = _issue_state_signature(issue)

                    jira_base_url = (
                        (
                            stored_meta.get("jira_url")
                            or settings.jira_url
                            or "https://jira.example.com"
                        )
                        .strip()
                        .rstrip("/")
                    )
                    if jira_base_url.endswith("/browse"):
                        jira_base_url = jira_base_url[:-7].rstrip("/")

                    is_gemini_available = bool(
                        gemini_client is not None
                        and (
                            bool(settings.gemini_api_key and settings.gemini_api_key.strip())
                            or os.environ.get("JIRA_USE_FAKE") == "1"
                            or os.environ.get("TESTING") == "1"
                        )
                    )

                    hydrated = BoardResponse(
                        board_id=board_id,
                        board_name=stored_meta.get("board_name") or f"{board_id.upper()} Board",
                        sprint_name=stored_meta.get("sprint_name") or "",
                        jira_url=jira_base_url,
                        columns=stored_meta.get("columns") or list(DEFAULT_COLUMNS),
                        issues=stored_issues,
                        gemini_configured=is_gemini_available,
                        gemini_stats=get_gemini_stats(),
                    )
                    _cached_board_response = hydrated
                    _board_cache_timestamp = float(last_synced_at)
                    logger.info(
                        "Hydrated board '%s' (%d issues) from fresh persisted cache (%.1fs old)",
                        board_id,
                        len(stored_issues),
                        now - float(last_synced_at),
                    )
                    return hydrated

        issues: list[JiraIssue] = []
        columns: list[BoardColumn] = []
        try:
            issues, columns = await asyncio.gather(
                jira_client.get_board_issues(board_id),
                jira_client.get_board_columns(board_id),
            )
            await asyncio.to_thread(storage.replace_all_issues, issues)
            issues = await asyncio.to_thread(_merge_preserved_temp_issues, issues)
            is_fake_test = os.environ.get("JIRA_USE_FAKE") == "1"
            if is_fake_test:
                b_name = "Engineering Sprint Board"
                s_name = "Active Sprint 42"
            else:
                b_name = (
                    f"{board_id.upper()} Board"
                    if board_id and board_id != "engineering-1"
                    else "Jira Dashboard"
                )
                s_name = "Active Issues" if board_id and board_id != "engineering-1" else ""
            await asyncio.to_thread(
                storage.save_board_meta,
                board_id=board_id,
                board_name=b_name,
                sprint_name=s_name,
                jira_url=settings.jira_url or "https://jira.example.com",
                columns=columns,
            )
        except Exception as exc:
            logger.warning("Could not fetch board from Jira (%s), falling back to SQLite", exc)
            stored_issues = storage.get_issues()
            stored_meta = storage.get_board_meta(board_id)
            if stored_issues or stored_meta:
                issues = stored_issues
                columns = stored_meta["columns"] if stored_meta else list(DEFAULT_COLUMNS)
            else:
                if isinstance(exc, JiraAPIError):
                    raise exc
                raise JiraAPIError(str(exc)) from exc

        # Seed cache for polling loop
        for issue in issues:
            _cached_issue_state[issue.key] = _issue_state_signature(issue)

        is_fake_test = os.environ.get("JIRA_USE_FAKE") == "1"
        if is_fake_test:
            board_name = "Engineering Sprint Board"
            sprint_name = "Active Sprint 42"
        else:
            board_name = (
                f"{board_id.upper()} Board"
                if board_id and board_id != "engineering-1"
                else "Jira Dashboard"
            )
            sprint_name = "Active Issues" if board_id and board_id != "engineering-1" else ""

        jira_base_url = (settings.jira_url or "https://jira.example.com").strip().rstrip("/")
        if jira_base_url.endswith("/browse"):
            jira_base_url = jira_base_url[:-7].rstrip("/")

        is_gemini_available = bool(
            gemini_client is not None
            and (
                bool(settings.gemini_api_key and settings.gemini_api_key.strip())
                or os.environ.get("JIRA_USE_FAKE") == "1"
                or os.environ.get("TESTING") == "1"
            )
        )

        cached = BoardResponse(
            board_id=board_id,
            board_name=board_name,
            sprint_name=sprint_name,
            jira_url=jira_base_url,
            columns=columns,
            issues=issues,
            gemini_configured=is_gemini_available,
            gemini_stats=get_gemini_stats(),
        )
        _cached_board_response = cached
        _board_cache_timestamp = time.time()
        return cached


class CommentCreateRequest(BaseModel):
    """Payload to create a new comment on an issue."""

    body: str
    author_name: str | None = None


class CommentUpdateRequest(BaseModel):
    """Payload to update an existing comment on an issue."""

    body: str


class AccountTypeRequest(BaseModel):
    """Request body for setting an account as 'parent' or 'child'."""

    display_name: str
    account_type: Literal["parent", "child"]


class AccountTypesResponse(BaseModel):
    """Shared account types keyed by lower-cased display name (missing = parent)."""

    account_types: dict[str, str]


class SimulateErrorRequest(BaseModel):
    """Configuration to simulate Jira API errors for testing."""

    enable: bool
    status_code: int = 500
    message: str = "Simulated Jira API failure"
    target: str = "transition"


class TestResetRequest(BaseModel):
    """Configuration for resetting integration test state."""

    initial_issues: list[dict[str, Any]] | None = None
    seed_default: bool = True


class WebhookDispatchRequest(BaseModel):
    """Payload to trigger a simulated Jira webhook from FakeJiraClient."""

    event: str = "jira:issue_updated"
    issue_key: str
    fields: dict[str, Any] | None = None


# ---------------------------------------------------------------------------
# FastAPI App Lifecycle & Creation
# ---------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Application lifespan context managing background polling, sync worker, and cache warming."""
    stop_event = asyncio.Event()
    polling_task: asyncio.Task[None] | None = None
    sync_worker_task = asyncio.create_task(sync_worker.run_sync_loop(stop_event))

    # Pre-warm board cache asynchronously on startup (reuses fresh persisted cache if < TTL)
    cache_warm_task = asyncio.create_task(fetch_and_cache_board(force=False))

    # Clean up expired cached background images on startup
    try:
        unlinked_files = storage.prune_expired_background_images(
            retention_seconds=settings.gemini_cache_retention_seconds
        )
        for f in unlinked_files:
            Path(f).unlink(missing_ok=True)
    except Exception as exc:
        logger.warning("Failed to prune background image cache: %s", exc)

    # Clean up expired temporary issue key aliases on startup (7-day retention)
    try:
        storage.prune_expired_issue_aliases(retention_seconds=7 * 86400)
    except Exception as exc:
        logger.warning("Failed to prune expired issue aliases: %s", exc)

    ha_cloudhook_task: asyncio.Task[None] | None = None
    if is_ha_mode and (settings.ha_supervisor_token or os.environ.get("SUPERVISOR_TOKEN")):
        ha_cloudhook_task = asyncio.create_task(ha_cloudhook_mgr.run(stop_event))
    elif settings.auto_register_webhook:
        public_url = settings.jira_webhook_public_url
        if not public_url and settings.dashboard_url:
            public_url = f"{settings.dashboard_url.rstrip('/')}/api/webhooks/jira"
        if public_url:
            asyncio.create_task(
                register_jira_webhook_if_needed(
                    jira_client=jira_client,
                    webhook_url=public_url,
                    secret=settings.webhook_secret,
                )
            )
    elif isinstance(jira_client, FakeJiraClient):
        port = int(os.environ.get("PLAYWRIGHT_PORT") or os.environ.get("PORT") or "8001")
        local_wh_url = f"http://127.0.0.1:{port}/api/webhooks/jira"
        asyncio.create_task(
            register_jira_webhook_if_needed(
                jira_client=jira_client,
                webhook_url=local_wh_url,
                secret=settings.webhook_secret,
            )
        )

    # Start event bus listener for multi-instance WAKE_UP notifications
    try:
        await event_bus.start_listening(event_router.handle_wake_up)
    except Exception as exc:
        logger.warning("Could not start event bus listener: %s", exc)

    if settings.polling_interval_seconds > 0 and settings.has_jira_credentials:
        polling_task = asyncio.create_task(
            fallback_polling_loop(
                settings.polling_interval_seconds,
                settings.jira_board_id,
                stop_event,
            )
        )

    yield

    stop_event.set()
    sync_worker_task.cancel()
    try:
        await sync_worker_task
    except asyncio.CancelledError:
        pass
    if polling_task is not None:
        polling_task.cancel()
        try:
            await polling_task
        except asyncio.CancelledError:
            pass
    if ha_cloudhook_task is not None:
        ha_cloudhook_task.cancel()
        try:
            await ha_cloudhook_task
        except asyncio.CancelledError:
            pass
    if not cache_warm_task.done():
        cache_warm_task.cancel()

    try:
        await event_bus.stop_listening()
    except Exception as exc:
        logger.debug("Error stopping event bus listener: %s", exc)


app = FastAPI(
    title="Home Assistant Jira Dashboard API",
    description="Real-time backend API and WebSocket hub for Jira dashboard",
    version="0.14.3",
    lifespan=lifespan,
)

# Dynamic Ingress Middleware for Home Assistant dynamic URL prefixes
app.add_middleware(DynamicIngressMiddleware)

# Enable CORS for local dev server (port 3000) and Home Assistant Ingress
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


async def _mcp_on_issue_created(created: JiraIssue) -> None:
    global _cached_board_response
    _cached_issue_state[created.key] = _issue_state_signature(created)
    if _cached_board_response is not None:
        _cached_board_response.issues = [created] + [
            x for x in _cached_board_response.issues if x.key != created.key
        ]
        _cached_board_response.issues.sort(key=issue_sort_key)


async def _mcp_broadcast(message: dict[str, Any]) -> None:
    global _cached_board_response
    event_type = message.get("event", "issue_updated")
    real_issue_dict = message.get("issue")
    if (
        _cached_board_response is not None
        and real_issue_dict
        and event_type in ("issue_created", "issue_updated", "issue_transitioned", "issue_ranked")
    ):
        real_issue = JiraIssue.model_validate(real_issue_dict)
        _cached_issue_state[real_issue.key] = _issue_state_signature(real_issue)
        idx = next(
            (i for i, x in enumerate(_cached_board_response.issues) if x.key == real_issue.key),
            None,
        )
        if idx is not None:
            _cached_board_response.issues[idx] = real_issue
        else:
            _cached_board_response.issues.insert(0, real_issue)
        _cached_board_response.issues.sort(key=issue_sort_key)
    await broadcast_mutation_event(event_type=event_type, message=message)


def _mcp_get_cached_issues() -> list[JiraIssue] | None:
    if _cached_board_response is not None:
        return _cached_board_response.issues
    return None


mcp_handler = MCPServerHandler(
    jira_client=jira_client,
    storage=storage,
    base_url=settings.dashboard_url or "",
    broadcast_func=_mcp_broadcast,
    on_issue_created=_mcp_on_issue_created,
    get_cached_issues=_mcp_get_cached_issues,
)


class GoogleLoginRequest(BaseModel):
    """Payload for Google OAuth 2.0 credential verification."""

    credential: str


@app.middleware("http")
async def auth_and_access_middleware(request: Request, call_next: Any) -> Response:
    """Enforce authentication on API endpoints when enabled."""
    path = request.url.path

    # Public bypass endpoints (including MCP transport routes which enforce granular tool auth)
    if (
        path
        in (
            "/health",
            "/api/health",
            "/api/auth/config",
            "/api/auth/google",
            "/api/auth/google/login",
            "/api/auth/google/callback",
            "/api/auth/logout",
            "/oauth/authorize",
            "/oauth/token",
            "/mcp",
            "/sse",
            "/messages",
        )
        or path.startswith("/.well-known/")
        or path.startswith("/api/webhooks/")
        or path.startswith("/api/test/")
        or request.method in ("OPTIONS", "HEAD")
    ):
        return await call_next(request)

    # Protected paths: /api/*
    if path.startswith("/api/"):
        current_settings = JiraDashboardSettings.load()
        provider = AuthProvider(current_settings)
        try:
            provider.authenticate_request(request)
        except HTTPException as exc:
            headers = dict(exc.headers or {})
            return JSONResponse(
                status_code=exc.status_code,
                content={"detail": exc.detail},
                headers=headers,
            )

    return await call_next(request)


# ---------------------------------------------------------------------------
# OAuth Discovery Metadata Endpoints (RFC 9728 & RFC 8414 for MCP & Gemini)
# ---------------------------------------------------------------------------


@app.api_route(
    "/.well-known/oauth-protected-resource",
    methods=["GET", "HEAD", "OPTIONS"],
)
@app.api_route(
    "/.well-known/oauth-protected-resource/{resource_path:path}",
    methods=["GET", "HEAD", "OPTIONS"],
)
def oauth_protected_resource(request: Request, resource_path: str = "") -> Response:
    """RFC 9728 Protected Resource Metadata for Model Context Protocol clients."""
    if request.method == "OPTIONS":
        return Response(
            status_code=200,
            headers={
                "Allow": "GET, HEAD, OPTIONS",
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
                "Access-Control-Allow-Headers": "*",
            },
        )
    if request.method == "HEAD":
        return Response(
            status_code=200,
            headers={
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
                "Access-Control-Allow-Headers": "*",
            },
        )

    scheme = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host", request.headers.get("host", request.url.netloc))
    root_path = request.scope.get("root_path", "").rstrip("/")
    base_url = f"{scheme}://{host}{root_path}"

    return JSONResponse(
        content={
            "resource": f"{base_url}/mcp",
            "authorization_servers": [
                f"{base_url}",
            ],
            "scopes_supported": [
                "jira",
                "openid",
                "email",
                "profile",
            ],
            "bearer_methods_supported": [
                "header",
            ],
            "resource_documentation": f"{base_url}/docs",
        },
        headers={
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
            "Access-Control-Allow-Headers": "*",
        },
    )


@app.api_route(
    "/.well-known/oauth-authorization-server",
    methods=["GET", "HEAD", "OPTIONS"],
)
@app.api_route(
    "/.well-known/oauth-authorization-server/{subpath:path}",
    methods=["GET", "HEAD", "OPTIONS"],
)
@app.api_route(
    "/.well-known/openid-configuration",
    methods=["GET", "HEAD", "OPTIONS"],
)
@app.api_route(
    "/.well-known/openid-configuration/{subpath:path}",
    methods=["GET", "HEAD", "OPTIONS"],
)
def oauth_authorization_server_metadata(request: Request, subpath: str = "") -> Response:
    """RFC 8414 Authorization Server Metadata and OpenID Connect Discovery."""
    if request.method == "OPTIONS":
        return Response(
            status_code=200,
            headers={
                "Allow": "GET, HEAD, OPTIONS",
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
                "Access-Control-Allow-Headers": "*",
            },
        )
    if request.method == "HEAD":
        return Response(
            status_code=200,
            headers={
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
                "Access-Control-Allow-Headers": "*",
            },
        )

    scheme = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host", request.headers.get("host", request.url.netloc))
    root_path = request.scope.get("root_path", "").rstrip("/")
    base_url = f"{scheme}://{host}{root_path}"

    return JSONResponse(
        content={
            "issuer": f"{base_url}",
            "authorization_endpoint": f"{base_url}/oauth/authorize",
            "token_endpoint": f"{base_url}/oauth/token",
            "response_types_supported": ["code"],
            "grant_types_supported": ["authorization_code", "refresh_token"],
            "code_challenge_methods_supported": ["S256", "plain"],
            "subject_types_supported": ["public"],
            "scopes_supported": ["jira", "openid", "email", "profile"],
            "token_endpoint_auth_methods_supported": [
                "client_secret_post",
                "client_secret_basic",
                "none",
            ],
        },
        headers={
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
            "Access-Control-Allow-Headers": "*",
        },
    )


def verify_pkce(code_verifier: str, code_challenge: str, method: str = "S256") -> bool:
    """Verify PKCE code_verifier against code_challenge (RFC 7636)."""
    if method == "plain":
        return hmac.compare_digest(code_verifier, code_challenge)
    if method == "S256":
        digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
        computed = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
        return hmac.compare_digest(computed, code_challenge)
    return False


# ---------------------------------------------------------------------------
# OAuth 2.0 Authorization Server Endpoints (for Gemini & MCP clients)
# ---------------------------------------------------------------------------


@app.api_route("/oauth/authorize", methods=["GET", "HEAD", "OPTIONS"])
def oauth_authorize(
    request: Request,
    client_id: str = "",
    redirect_uri: str = "",
    response_type: str = "code",
    state: str = "",
    scope: str = "",
    code_challenge: str = "",
    code_challenge_method: str = "S256",
) -> Response:
    """OAuth 2.0 Authorization Endpoint for Model Context Protocol & Gemini."""
    if request.method == "OPTIONS":
        return Response(
            status_code=200,
            headers={
                "Allow": "GET, HEAD, OPTIONS",
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
                "Access-Control-Allow-Headers": "*",
            },
        )
    if request.method == "HEAD":
        return Response(status_code=200)

    current_settings = JiraDashboardSettings.load()
    provider = AuthProvider(current_settings)

    if response_type != "code":
        return JSONResponse(
            status_code=400,
            content={
                "error": "unsupported_response_type",
                "error_description": "Only response_type=code is supported",
            },
        )

    # Basic redirect_uri validation: allow Gemini relay, localhost, or standard https
    is_gemini_relay = redirect_uri.startswith("https://oauth-redirect.googleusercontent.com/")
    if not (
        is_gemini_relay
        or redirect_uri.startswith(("http://localhost", "http://127.0.0.1", "https://"))
    ):
        return JSONResponse(
            status_code=400,
            content={
                "error": "invalid_request",
                "error_description": "Invalid or untrusted redirect_uri",
            },
        )

    # Check client_id if explicitly configured
    if current_settings.mcp_client_id and client_id and client_id != current_settings.mcp_client_id:
        return JSONResponse(
            status_code=400,
            content={
                "error": "invalid_client",
                "error_description": f"Unknown client_id '{client_id}'",
            },
        )

    # Check if user is currently logged in via session cookie
    cookie_token = request.cookies.get(SESSION_COOKIE_NAME)
    user: GoogleAuthUser | None = None
    if cookie_token:
        user = verify_session_token(cookie_token, provider.get_signing_secret())

    if not user:
        # User not logged in: initiate Google login and return back here.
        # Use a relative return_to path so it stays robust across reverse proxies
        # and passes auth_google_callback's open-redirect validation.
        root_path = request.scope.get("root_path", "").rstrip("/")
        return_path = f"{root_path}{request.url.path}"
        if request.url.query:
            return_path += f"?{request.url.query}"
        login_url = f"{root_path}/api/auth/google/login?return_to={quote(return_path, safe='')}"
        return RedirectResponse(url=login_url, status_code=307)

    # Verify user email is allowed
    if not provider.is_email_allowed(user.email):
        return JSONResponse(
            status_code=403,
            content={
                "error": "access_denied",
                "error_description": (
                    f"User '{user.email}' is not authorized to access this dashboard"
                ),
            },
        )

    # Issue single-use authorization code
    auth_code = str(uuid.uuid4())
    storage.save_oauth_code(
        code=auth_code,
        email=user.email,
        client_id=client_id,
        redirect_uri=redirect_uri,
        code_challenge=code_challenge.strip(),
        code_challenge_method=(code_challenge_method.strip() or "S256"),
        ttl_seconds=300,
    )

    sep = "&" if "?" in redirect_uri else "?"
    target = f"{redirect_uri}{sep}code={quote(auth_code)}"
    if state:
        target += f"&state={quote(state)}"
    return RedirectResponse(url=target, status_code=302)


@app.api_route("/oauth/token", methods=["POST", "OPTIONS"])
async def oauth_token(request: Request) -> Response:
    """OAuth 2.0 Token Endpoint for Model Context Protocol & Gemini."""
    if request.method == "OPTIONS":
        return Response(
            status_code=200,
            headers={
                "Allow": "POST, OPTIONS",
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "POST, OPTIONS",
                "Access-Control-Allow-Headers": "*",
            },
        )

    current_settings = JiraDashboardSettings.load()
    provider = AuthProvider(current_settings)

    body_bytes = await request.body()
    content_type = request.headers.get(
        "content-type", request.headers.get("Content-Type", "")
    ).lower()

    params: dict[str, Any] = {}
    if "application/json" in content_type:
        try:
            params = json.loads(body_bytes.decode("utf-8"))
        except Exception:
            params = {}
    else:
        try:
            parsed = parse_qs(body_bytes.decode("utf-8"))
            params = {
                k: v[0] if isinstance(v, list) and len(v) == 1 else v for k, v in parsed.items()
            }
        except Exception:
            params = {}

    if not params and body_bytes:
        try:
            params = json.loads(body_bytes.decode("utf-8"))
        except Exception:
            pass

    grant_type = str(params.get("grant_type", "")).strip()
    code = str(params.get("code", "")).strip()
    client_id = str(params.get("client_id", "")).strip()
    client_secret = str(params.get("client_secret", "")).strip()

    # Support HTTP Basic Auth for client credentials (RFC 6749 §2.3.1)
    auth_header = request.headers.get("Authorization", "")
    if auth_header.lower().startswith("basic "):
        try:
            cred_bytes = base64.b64decode(auth_header[6:].strip())
            cred_str = cred_bytes.decode("utf-8")
            if ":" in cred_str:
                basic_id, basic_secret = cred_str.split(":", 1)
                client_id = client_id or basic_id
                client_secret = client_secret or basic_secret
        except Exception:
            pass

    # Verify client credentials if configured
    if current_settings.mcp_client_secret:
        if client_secret != current_settings.mcp_client_secret:
            logger.warning("OAuth token invalid client_secret")
            return JSONResponse(
                status_code=401,
                content={
                    "error": "invalid_client",
                    "error_description": "Invalid client_secret",
                },
                headers={"WWW-Authenticate": "Basic"},
            )

    logger.info(
        "OAuth token request: grant_type=%s, client_id=%s, code=%s, has_verifier=%s",
        grant_type,
        client_id,
        bool(code),
        bool(params.get("code_verifier")),
    )

    if grant_type == "authorization_code":
        if not code:
            return JSONResponse(
                status_code=400,
                content={
                    "error": "invalid_request",
                    "error_description": "Missing required code parameter",
                },
            )

        code_data = storage.consume_oauth_code(code)
        if not code_data:
            logger.warning("OAuth token request with invalid or expired code")
            return JSONResponse(
                status_code=400,
                content={
                    "error": "invalid_grant",
                    "error_description": "Invalid or expired authorization code",
                },
            )

        # Verify redirect_uri if client provided one
        req_redirect = str(params.get("redirect_uri", "")).strip()
        expected_redirect = str(code_data.get("redirect_uri", "")).strip()
        if req_redirect and expected_redirect and req_redirect != expected_redirect:
            logger.warning(
                "OAuth token redirect_uri mismatch: %s != %s", req_redirect, expected_redirect
            )
            return JSONResponse(
                status_code=400,
                content={
                    "error": "invalid_grant",
                    "error_description": "redirect_uri mismatch",
                },
            )

        # Verify PKCE if code_challenge was present in authorization request (RFC 7636)
        stored_challenge = str(code_data.get("code_challenge", "")).strip()
        stored_method = str(code_data.get("code_challenge_method", "S256")).strip() or "S256"
        if stored_challenge:
            code_verifier = str(params.get("code_verifier", "")).strip()
            if not code_verifier:
                logger.warning("OAuth token missing PKCE code_verifier for challenged code")
                return JSONResponse(
                    status_code=400,
                    content={
                        "error": "invalid_grant",
                        "error_description": "Missing PKCE code_verifier parameter",
                    },
                )
            if not verify_pkce(code_verifier, stored_challenge, stored_method):
                logger.warning(
                    "OAuth token failed PKCE verification against %s challenge", stored_method
                )
                return JSONResponse(
                    status_code=400,
                    content={
                        "error": "invalid_grant",
                        "error_description": "PKCE code_verifier verification failed",
                    },
                )

        user_email = code_data["email"]
        if not provider.is_email_allowed(user_email):
            logger.warning("OAuth token denied for disallowed email: %s", user_email)
            return JSONResponse(
                status_code=403,
                content={
                    "error": "access_denied",
                    "error_description": f"User '{user_email}' is not authorized",
                },
            )

        access_token = create_session_token(
            GoogleAuthUser(email=user_email, name="Gemini MCP User"),
            secret=provider.get_signing_secret(),
            max_age_seconds=DEFAULT_SESSION_MAX_AGE,
        )
        refresh_token = secrets.token_urlsafe(32)
        storage.save_refresh_token(
            token=refresh_token,
            email=user_email,
            client_id=client_id or code_data.get("client_id", ""),
            ttl_seconds=86400 * 30,
        )

        return JSONResponse(
            content={
                "access_token": access_token,
                "token_type": "Bearer",
                "expires_in": DEFAULT_SESSION_MAX_AGE,
                "refresh_token": refresh_token,
                "scope": "jira openid email profile",
            },
            headers={
                "Cache-Control": "no-store",
                "Pragma": "no-cache",
                "Access-Control-Allow-Origin": "*",
            },
        )

    elif grant_type == "refresh_token":
        req_refresh_token = str(params.get("refresh_token", "")).strip()
        if not req_refresh_token:
            return JSONResponse(
                status_code=400,
                content={
                    "error": "invalid_request",
                    "error_description": "Missing refresh_token parameter",
                },
            )

        refresh_data = storage.get_refresh_token(req_refresh_token)
        if not refresh_data:
            logger.warning("OAuth token refresh with invalid or expired token")
            return JSONResponse(
                status_code=400,
                content={
                    "error": "invalid_grant",
                    "error_description": "Invalid or expired refresh token",
                },
            )

        user_email = refresh_data["email"]
        if not provider.is_email_allowed(user_email):
            logger.warning("OAuth token refresh denied for disallowed email: %s", user_email)
            return JSONResponse(
                status_code=403,
                content={
                    "error": "access_denied",
                    "error_description": f"User '{user_email}' is not authorized",
                },
            )

        new_access_token = create_session_token(
            GoogleAuthUser(email=user_email, name="Gemini MCP User"),
            secret=provider.get_signing_secret(),
            max_age_seconds=DEFAULT_SESSION_MAX_AGE,
        )

        return JSONResponse(
            content={
                "access_token": new_access_token,
                "token_type": "Bearer",
                "expires_in": DEFAULT_SESSION_MAX_AGE,
                "refresh_token": req_refresh_token,
                "scope": "jira openid email profile",
            },
            headers={
                "Cache-Control": "no-store",
                "Pragma": "no-cache",
                "Access-Control-Allow-Origin": "*",
            },
        )

    else:
        logger.warning("OAuth token unsupported grant_type: '%s'", grant_type)
        return JSONResponse(
            status_code=400,
            content={
                "error": "unsupported_grant_type",
                "error_description": (
                    f"Grant type '{grant_type}' is not supported "
                    "(use authorization_code or refresh_token)"
                ),
            },
        )


# ---------------------------------------------------------------------------
# Authentication Endpoints
# ---------------------------------------------------------------------------


@app.get("/api/auth/config")
def auth_config(request: Request) -> dict[str, Any]:
    """Retrieve public auth configuration and current session status."""
    current_settings = JiraDashboardSettings.load()
    provider = AuthProvider(current_settings)
    authenticated = False
    user_info = None
    try:
        user = provider.authenticate_request(request)
        authenticated = True
        user_info = user.model_dump()
    except Exception:
        authenticated = False

    return {
        "auth_mode": provider.resolved_mode.value,
        "google_client_id": (
            current_settings.google_client_id
            if provider.resolved_mode == AuthMode.GCP_OAUTH
            else None
        ),
        "authenticated": authenticated,
        "user": user_info,
    }


@app.get("/api/auth/google/login")
def auth_google_login(request: Request, return_to: str | None = None) -> Response:
    """Initiate Google OAuth2 authorization code flow."""
    current_settings = JiraDashboardSettings.load()
    if not current_settings.google_client_id:
        raise HTTPException(status_code=500, detail="GOOGLE_CLIENT_ID not configured")

    scheme = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host", request.headers.get("host", request.url.netloc))
    root_path = request.scope.get("root_path", "").rstrip("/")
    redirect_uri = f"{scheme}://{host}{root_path}/api/auth/google/callback"

    params = {
        "client_id": current_settings.google_client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "access_type": "online",
        "prompt": "select_account",
    }
    if return_to:
        params["state"] = return_to

    auth_url = f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"
    return RedirectResponse(url=auth_url, status_code=307)


def _is_safe_redirect_target(target: str | None, request: Request) -> bool:
    """Validate that a post-login redirect target is relative or same-origin."""
    if not target or target != target.strip() or any(ch in target for ch in ("\r", "\n", "\x00")):
        return False

    if target.startswith("/"):
        return not target.startswith("//") and not target.startswith("/\\")

    parsed = urlparse(target)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        return False

    scheme = (
        request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0].strip().lower()
    )
    host = (
        request.headers.get(
            "x-forwarded-host",
            request.headers.get("host", request.url.netloc),
        )
        .split(",")[0]
        .strip()
        .lower()
    )
    return parsed.scheme.lower() == scheme and parsed.netloc.lower() == host


@app.get("/api/auth/google/callback")
async def auth_google_callback(
    request: Request,
    code: str | None = None,
    error: str | None = None,
    state: str | None = None,
) -> Response:
    """Handle Google OAuth2 callback, exchange code, verify user, and set session cookie."""
    current_settings = JiraDashboardSettings.load()
    provider = AuthProvider(current_settings)
    root_path = request.scope.get("root_path", "").rstrip("/")
    base_target = f"{root_path}/" if root_path else "/"

    if error or not code:
        err_msg = error or "Authorization code missing"
        return RedirectResponse(url=f"{base_target}?auth_error={quote(err_msg)}", status_code=302)

    scheme = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host", request.headers.get("host", request.url.netloc))
    redirect_uri = f"{scheme}://{host}{root_path}/api/auth/google/callback"

    # Exchange code for tokens with Google
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            token_res = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "code": code,
                    "client_id": current_settings.google_client_id,
                    "client_secret": current_settings.google_client_secret,
                    "redirect_uri": redirect_uri,
                    "grant_type": "authorization_code",
                },
            )
    except Exception as exc:
        logger.error("Exception exchanging Google OAuth code: %s", exc)
        err_msg = quote("Connection error exchanging Google token")
        return RedirectResponse(
            url=f"{base_target}?auth_error={err_msg}",
            status_code=302,
        )

    if token_res.status_code != 200:
        logger.error("Failed to exchange Google OAuth code: %s", token_res.text)
        err_msg = quote("Failed to exchange Google authorization token")
        return RedirectResponse(
            url=f"{base_target}?auth_error={err_msg}",
            status_code=302,
        )

    token_data = token_res.json()
    id_token_str = token_data.get("id_token")
    if not id_token_str:
        err_msg = quote("Google response did not contain ID token")
        return RedirectResponse(
            url=f"{base_target}?auth_error={err_msg}",
            status_code=302,
        )

    try:
        info = auth_module.verify_google_id_token(id_token_str, current_settings.google_client_id)
    except Exception as exc:
        logger.warning("Google ID token verification failed: %s", exc)
        return RedirectResponse(
            url=f"{base_target}?auth_error={quote(str(exc))}",
            status_code=302,
        )

    email = str(info.get("email", "")).strip().lower()
    if not provider.is_email_allowed(email):
        logger.warning("Google user email '%s' is not in allowed users list", email)
        return RedirectResponse(
            url=f"{base_target}?auth_error={quote(f'Access denied for email: {email}')}",
            status_code=302,
        )

    user = GoogleAuthUser(
        email=email,
        name=str(info.get("name", "")),
        picture=str(info.get("picture", "")),
    )
    token = create_session_token(user, provider.get_signing_secret())
    target_url = state if state and _is_safe_redirect_target(state, request) else base_target
    response = RedirectResponse(url=target_url, status_code=302)
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=DEFAULT_SESSION_MAX_AGE,
        httponly=True,
        samesite="lax",
    )
    return response


@app.post("/api/auth/google")
def auth_google(payload: GoogleLoginRequest, response: Response) -> dict[str, Any]:
    """Exchange Google ID token credential for an authenticated session cookie."""
    current_settings = JiraDashboardSettings.load()
    provider = AuthProvider(current_settings)
    try:
        info = auth_module.verify_google_id_token(
            payload.credential, current_settings.google_client_id
        )
    except Exception as exc:
        raise HTTPException(status_code=401, detail=f"Invalid Google ID token: {exc}") from exc

    email = str(info.get("email", "")).strip().lower()
    if not provider.is_email_allowed(email):
        raise HTTPException(
            status_code=403,
            detail=f"Email '{email}' is not in allowed users list",
        )

    user = GoogleAuthUser(
        email=email,
        name=str(info.get("name", "")),
        picture=str(info.get("picture", "")),
    )
    token = create_session_token(user, provider.get_signing_secret())
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=DEFAULT_SESSION_MAX_AGE,
        httponly=True,
        samesite="lax",
    )
    return user.model_dump()


@app.get("/api/auth/me")
def auth_me(request: Request) -> dict[str, Any]:
    """Retrieve currently authenticated user profile."""
    current_settings = JiraDashboardSettings.load()
    provider = AuthProvider(current_settings)
    user = provider.authenticate_request(request)
    return user.model_dump()


@app.post("/api/auth/logout")
def auth_logout(response: Response) -> dict[str, str]:
    """Log out current user and invalidate session cookie."""
    response.delete_cookie(key=SESSION_COOKIE_NAME)
    return {"status": "logged_out"}


# ---------------------------------------------------------------------------
# Model Context Protocol (MCP) Endpoints
# ---------------------------------------------------------------------------


@app.api_route("/mcp", methods=["GET", "POST", "HEAD", "OPTIONS", "DELETE"])
async def mcp_endpoint(request: Request) -> Response:
    """Streamable HTTP transport endpoint for Model Context Protocol."""
    session_id = request.headers.get("mcp-session-id") or str(uuid.uuid4())
    protocol_version = request.headers.get("mcp-protocol-version") or "2025-11-25"
    scheme = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host", request.headers.get("host", request.url.netloc))
    root_path = request.scope.get("root_path", "").rstrip("/")
    base_url = f"{scheme}://{host}{root_path}"
    base_headers = {
        "Access-Control-Allow-Origin": "*",
        "Mcp-Session-Id": session_id,
        "Mcp-Protocol-Version": protocol_version,
        "Access-Control-Expose-Headers": (
            "Mcp-Session-Id, Mcp-Protocol-Version, Content-Type, Authorization"
        ),
    }

    sanitized_headers = {
        k: ("[REDACTED]" if k.lower() in ("authorization", "cookie", "proxy-authorization") else v)
        for k, v in request.headers.items()
    }
    logger.debug("[MCP] INCOMING method=%s headers=%s", request.method, sanitized_headers)

    if request.method == "OPTIONS":
        return Response(
            status_code=200,
            headers={
                **base_headers,
                "Allow": "GET, POST, HEAD, OPTIONS, DELETE",
                "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS, DELETE",
                "Access-Control-Allow-Headers": "*",
            },
        )

    if request.method == "HEAD":
        return Response(
            status_code=200,
            headers={
                **base_headers,
                "Content-Type": "application/json",
                "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS, DELETE",
                "Access-Control-Allow-Headers": "*",
            },
        )

    if request.method == "DELETE":
        del_session_id = request.headers.get("mcp-session-id") or session_id
        mcp_handler.remove_session(del_session_id)
        return Response(status_code=200, headers=base_headers)

    if request.method == "GET":
        accept = request.headers.get("accept", "")
        if "text/event-stream" in accept:
            queue = mcp_handler.get_or_create_session(session_id)

            async def streamable_event_generator() -> AsyncGenerator[str, None]:
                # Immediately yield keep-alive comment to establish SSE & flush HTTP headers
                yield ": ping\n\n"
                try:
                    while True:
                        try:
                            msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                            yield f"event: message\ndata: {msg}\n\n"
                        except asyncio.TimeoutError:
                            yield ": ping\n\n"
                except asyncio.CancelledError:
                    pass
                finally:
                    mcp_handler.remove_session(session_id)

            return StreamingResponse(
                streamable_event_generator(),
                media_type="text/event-stream",
                headers={
                    **base_headers,
                    "Content-Type": "text/event-stream",
                    "Cache-Control": "no-cache",
                    "Connection": "keep-alive",
                    "X-Accel-Buffering": "no",
                },
            )
        effective_base = JiraDashboardSettings.load().dashboard_url or base_url
        return JSONResponse(
            content={
                "name": SERVER_NAME,
                "title": SERVER_TITLE,
                "version": SERVER_VERSION,
                "description": SERVER_DESCRIPTION,
                "protocolVersion": protocol_version,
                "status": "ready",
                "icons": get_server_icons(effective_base),
            },
            headers=base_headers,
        )

    # POST method
    try:
        request_data = await request.json()
        logger.debug("[MCP] POST payload=%s", request_data)
    except Exception:
        return JSONResponse(
            status_code=400,
            content={"jsonrpc": "2.0", "error": {"code": -32700, "message": "Parse error"}},
            headers=base_headers,
        )

    method = request_data.get("method") if isinstance(request_data, dict) else None
    if method == "initialize" and isinstance(request_data, dict):
        client_proto = request_data.get("params", {}).get("protocolVersion")
        if client_proto:
            base_headers["Mcp-Protocol-Version"] = client_proto

    current_settings = JiraDashboardSettings.load()
    effective_base = current_settings.dashboard_url or base_url

    # Handle unauthenticated discovery and static UI resource methods:
    # initialize, ping, tools/list, notifications/initialized, resources/list,
    # and resources/read for static ui://home-tasks/... shells
    params = request_data.get("params") if isinstance(request_data, dict) else None
    if is_public_mcp_request(method, params):
        # If client optionally provided a bearer token, verify it
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.lower().startswith("bearer "):
            try:
                provider = AuthProvider(current_settings)
                provider.authenticate_request(request)
            except HTTPException:
                pass

        result = await mcp_handler.handle_jsonrpc(request_data, base_url=effective_base)
        if result is None:
            # Per MCP Streamable HTTP specification, notifications return 202 Accepted
            return Response(status_code=202, headers=base_headers)
        return JSONResponse(content=result, headers=base_headers)

    # Protected execution: tools/call (and other methods)
    provider = AuthProvider(current_settings)
    scheme = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host", request.headers.get("host", request.url.netloc))
    root_path = request.scope.get("root_path", "").rstrip("/")
    prm_url = f"{scheme}://{host}{root_path}/.well-known/oauth-protected-resource/mcp"

    try:
        provider.authenticate_request(request)
    except HTTPException as exc:
        resp_headers = dict(exc.headers or {})
        resp_headers.update(base_headers)
        resp_headers["WWW-Authenticate"] = f'Bearer realm="mcp", resource_metadata="{prm_url}"'
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "jsonrpc": "2.0",
                "id": request_data.get("id") if isinstance(request_data, dict) else None,
                "error": {
                    "code": -32001,
                    "message": exc.detail,
                },
            },
            headers=resp_headers,
        )

    result = await mcp_handler.handle_jsonrpc(request_data, base_url=effective_base)
    if result is None:
        return Response(status_code=202, headers=base_headers)
    return JSONResponse(content=result, headers=base_headers)


@app.get("/sse")
async def mcp_sse_endpoint(request: Request) -> StreamingResponse:
    """Server-Sent Events (SSE) transport endpoint for Model Context Protocol."""
    session_id = mcp_handler.create_session()
    queue = mcp_handler.sessions[session_id]

    async def event_generator() -> AsyncGenerator[str, None]:
        # Emit initial endpoint discovery event for client POST target
        yield f"event: endpoint\ndata: /messages?session_id={session_id}\n\n"
        try:
            while True:
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"event: message\ndata: {msg}\n\n"
                except asyncio.TimeoutError:
                    # Heartbeat comment to keep connection alive
                    yield ": ping\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            mcp_handler.remove_session(session_id)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/messages")
async def mcp_messages_endpoint(
    request: Request,
    session_id: str = Query(...),
) -> Any:
    """JSON-RPC message receiver endpoint for active SSE sessions."""
    try:
        request_data = await request.json()
    except Exception:
        return JSONResponse(
            status_code=400,
            content={"jsonrpc": "2.0", "error": {"code": -32700, "message": "Parse error"}},
        )

    method = request_data.get("method") if isinstance(request_data, dict) else None
    params = request_data.get("params") if isinstance(request_data, dict) else None
    current_settings = JiraDashboardSettings.load()

    # Protect tools/call and non-static resources/read
    if method == "tools/call" or (
        method == "resources/read" and not is_public_mcp_request(method, params)
    ):
        provider = AuthProvider(current_settings)
        scheme = request.headers.get("x-forwarded-proto", request.url.scheme)
        host = request.headers.get(
            "x-forwarded-host", request.headers.get("host", request.url.netloc)
        )
        root_path = request.scope.get("root_path", "").rstrip("/")
        prm_url = f"{scheme}://{host}{root_path}/.well-known/oauth-protected-resource"
        try:
            provider.authenticate_request(request)
        except HTTPException as exc:
            headers = dict(exc.headers or {})
            headers["WWW-Authenticate"] = f'Bearer realm="mcp", resource_metadata="{prm_url}"'
            return JSONResponse(
                status_code=exc.status_code,
                content={
                    "jsonrpc": "2.0",
                    "id": request_data.get("id") if isinstance(request_data, dict) else None,
                    "error": {
                        "code": -32001,
                        "message": exc.detail,
                    },
                },
                headers=headers,
            )

    scheme = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host", request.headers.get("host", request.url.netloc))
    root_path = request.scope.get("root_path", "").rstrip("/")
    base_url = f"{scheme}://{host}{root_path}"
    effective_base = current_settings.dashboard_url or base_url
    result = await mcp_handler.handle_jsonrpc(request_data, base_url=effective_base)
    if result is not None:
        queue = mcp_handler.sessions.get(session_id)
        if queue is not None:
            await queue.put(json.dumps(result))
        return JSONResponse(content=result)
    return Response(status_code=202)


# ---------------------------------------------------------------------------
# REST Endpoints
# ---------------------------------------------------------------------------


@app.get("/health")
@app.get("/api/health")
def health() -> dict[str, str]:
    """Health check endpoint for container orchestrators and Home Assistant supervision."""
    return {"status": "ok", "app": "homeassistant-jira", "version": __version__}


@app.get("/api/board", response_model=BoardResponse)
async def get_board(refresh: bool = Query(default=False)) -> BoardResponse:
    """Retrieve current board metadata and active issues.

    Returns instantly (< 5ms) from in-memory cache if available,
    triggering asynchronous background refresh if cache is older than TTL.
    """
    global _cached_board_response, _board_cache_timestamp
    if refresh:
        try:
            return await fetch_and_cache_board(force=True)
        except JiraAPIError as exc:
            logger.error("Failed to refresh board issues from Jira: %s", exc)
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    cache_ttl = _get_board_cache_ttl_seconds()
    if _cached_board_response is not None:
        if (time.time() - _board_cache_timestamp) >= cache_ttl:
            asyncio.create_task(fetch_and_cache_board(force=True))
        return _cached_board_response.model_copy(update={"gemini_stats": get_gemini_stats()})

    try:
        return await fetch_and_cache_board(force=False)
    except JiraAPIError as exc:
        logger.error("Failed to fetch board issues from Jira: %s", exc)
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/cache/clear")
async def clear_backend_cache() -> dict[str, str]:
    """Clear backend cached board metadata, issues, sync outbox, and user caches."""
    global _cached_board_response, _board_cache_timestamp
    async with _board_cache_lock:
        _cached_board_response = None
        _board_cache_timestamp = 0.0
        _cached_issue_state.clear()
        await asyncio.to_thread(storage.clear_board_cache)
        if hasattr(jira_client, "clear_user_cache"):
            jira_client.clear_user_cache()
    return {"status": "cleared"}


@app.get("/api/gemini/stats", response_model=GeminiUsageStats)
async def get_gemini_usage_stats() -> GeminiUsageStats:
    """Get Gemini image generation daily usage and limits."""
    return get_gemini_stats()


@app.get("/api/stats", response_model=TaskStatsResponse)
async def get_task_stats(
    period: StatsPeriod = "month",
    date: str | None = None,
    assignee_id: str | None = None,
) -> TaskStatsResponse:
    """Compute online-only task completion statistics for a week or month directly from Jira."""
    anchor_date: date_cls | None = None
    if date is not None and date.strip():
        raw_date = date.strip()
        if len(raw_date) != 10:
            raise HTTPException(
                status_code=400,
                detail="Invalid date format. Expected YYYY-MM-DD.",
            )
        try:
            anchor_date = date_cls.fromisoformat(raw_date)
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail="Invalid date format. Expected YYYY-MM-DD.",
            ) from exc

    start_date, end_date, label = compute_period_range(period, anchor_date)

    try:
        completed_issues = await jira_client.get_completed_issues(
            settings.jira_board_id,
            start_date.isoformat(),
            end_date.isoformat(),
        )
    except JiraAPIError as exc:
        logger.warning("Failed to fetch task statistics from Jira: %s", exc)
        status_code = (
            exc.status_code if exc.status_code in (400, 401, 403, 404, 429, 502, 503, 504) else 502
        )
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc
    except Exception as exc:
        logger.warning("Unexpected error fetching task statistics from Jira: %s", exc)
        raise HTTPException(
            status_code=503,
            detail=f"Unable to reach Jira for statistics: {exc}",
        ) from exc

    assignable_users: list[JiraUser] = []
    try:
        proj = None
        if settings.jira_board_id and not settings.jira_board_id.isdigit():
            proj = settings.jira_board_id.split("-")[0].upper()
        assignable_users = await jira_client.get_assignable_users(
            board_id=settings.jira_board_id,
            project_key=proj,
        )
    except Exception as exc:
        logger.debug("Could not fetch assignable users for stats: %s", exc)

    return aggregate_task_stats(
        issues=completed_issues,
        period=period,
        start_date=start_date,
        end_date=end_date,
        label=label,
        assignee_id=assignee_id,
        available_assignees=assignable_users,
    )


@app.get("/api/users", response_model=list[JiraUser])
async def get_users() -> list[JiraUser]:
    """Fetch assignable and active Jira users, preferring live Jira user metadata."""
    known_issues = storage.get_issues()
    if not known_issues and _cached_board_response:
        known_issues = _cached_board_response.issues

    proj: str | None = None
    sample_issues = (
        _cached_board_response.issues
        if _cached_board_response and _cached_board_response.issues
        else known_issues
    )
    for item in sample_issues:
        if "-" in item.key and not is_temp_issue_key(item.key):
            proj = item.key.split("-")[0]
            break
    if not proj and settings.jira_board_id and not settings.jira_board_id.isdigit():
        proj = settings.jira_board_id.split("-")[0].upper()

    client_users: list[JiraUser] = []
    try:
        client_users = await jira_client.get_assignable_users(project_key=proj)
    except Exception as exc:
        logger.debug("Failed fetching client users: %s", exc)

    users_map: dict[str, JiraUser] = {}
    if client_users:
        # Authoritative assignable roster from Jira (carries fresh display_name & avatar_url).
        for u in client_users:
            if u.account_id:
                users_map[u.account_id] = u
        # Include any non-assignable user who still holds an active (non-Done) task without
        # resurrecting removed users from historical Done issues or overwriting fresh names.
        for issue in known_issues:
            if not issue.is_done() and issue.assignee and issue.assignee.account_id:
                users_map.setdefault(issue.assignee.account_id, issue.assignee)
    else:
        # Offline fallback: derive users from active cached issues first, then all cached issues.
        for issue in known_issues:
            if not issue.is_done() and issue.assignee and issue.assignee.account_id:
                users_map[issue.assignee.account_id] = issue.assignee
        if not users_map:
            for issue in known_issues:
                if issue.assignee and issue.assignee.account_id:
                    users_map[issue.assignee.account_id] = issue.assignee

    return list(users_map.values())


@app.get("/api/account-types", response_model=AccountTypesResponse)
def get_account_types() -> AccountTypesResponse:
    """Return shared account types (child accounts) used by all app members."""
    return AccountTypesResponse(account_types=storage.get_account_types())


@app.put("/api/account-types", response_model=AccountTypesResponse)
async def set_account_type(request: AccountTypeRequest) -> AccountTypesResponse:
    """Mark an account as 'parent' or 'child' and broadcast the change to all clients."""
    try:
        updated = storage.set_account_type(request.display_name, request.account_type)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    await broadcast_mutation_event(
        event_type="account_types_updated",
        message={"event": "account_types_updated", "account_types": updated},
    )
    return AccountTypesResponse(account_types=updated)


def _resolve_canonical_key(key: str) -> str:
    """Resolve an issue key or temporary alias key to its canonical Jira key."""
    return storage.resolve_issue_key(key)


@app.get("/api/issues/{key}", response_model=JiraIssue)
async def get_issue(key: str) -> JiraIssue:
    """Fetch a single issue by key (or alias) from local storage or Jira."""
    canonical_key = _resolve_canonical_key(key)
    issue = storage.get_issue(canonical_key)
    if issue is not None:
        return issue

    if _cached_board_response is not None:
        issue = next((i for i in _cached_board_response.issues if i.key == canonical_key), None)
        if issue is not None:
            return issue

    if isinstance(jira_client, FakeJiraClient):
        issue = jira_client._issues.get(canonical_key)
        if issue is not None:
            return issue

    if is_temp_issue_key(canonical_key):
        raise HTTPException(status_code=404, detail=f"Issue {key} not found")

    try:
        issue = await jira_client.get_issue(canonical_key)
        if issue is not None:
            storage.upsert_issue(issue)
            return issue
    except Exception as exc:
        logger.warning("Failed to fetch issue %s from Jira: %s", canonical_key, exc)

    raise HTTPException(status_code=404, detail=f"Issue {key} not found")


@app.get("/api/issues/{key}/transitions", response_model=list[JiraTransition])
async def get_issue_transitions(key: str) -> list[JiraTransition]:
    """Return currently available workflow transitions for an issue."""
    canonical_key = _resolve_canonical_key(key)
    if is_temp_issue_key(canonical_key):
        return []
    try:
        return await jira_client.get_transitions(canonical_key)
    except JiraAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@app.post("/api/issues/{key}/transition", response_model=JiraIssue)
async def transition_issue(key: str, request: TransitionRequest) -> JiraIssue:
    """Transition an issue locally immediately, enqueue outbox sync to Jira, and broadcast delta."""
    if (
        not request.target_category
        and not request.target_status
        and not request.target_status_id
        and not request.transition_id
    ):
        raise HTTPException(
            status_code=400,
            detail=(
                "Either target_category, target_status, target_status_id, "
                "or transition_id must be provided."
            ),
        )

    canonical_key = _resolve_canonical_key(key)
    current_issue = storage.get_issue(canonical_key)
    if current_issue is None and _cached_board_response is not None:
        current_issue = next(
            (i for i in _cached_board_response.issues if i.key == canonical_key), None
        )
    if current_issue is None and isinstance(jira_client, FakeJiraClient):
        current_issue = jira_client._issues.get(canonical_key)
    if current_issue is None:
        raise HTTPException(status_code=404, detail=f"Issue {key} not found")

    if isinstance(jira_client, FakeJiraClient) and getattr(
        jira_client, "simulate_rejection", False
    ):
        raise HTTPException(
            status_code=jira_client.failure_status_code, detail=jira_client.failure_message
        )

    orig_updated_at = current_issue.updated_at
    target_cat = request.target_category
    requested_status = (request.target_status or "").strip() or None
    requested_status_id = (request.target_status_id or "").strip() or None
    requested_transition_id = (request.transition_id or "").strip() or None
    target_name = requested_status
    target_status_id: str | None = requested_status_id

    board_columns: list[BoardColumn] = []
    if _cached_board_response is not None and _cached_board_response.columns:
        board_columns = _cached_board_response.columns
    else:
        meta = storage.get_board_meta(settings.jira_board_id)
        if meta and meta.get("columns"):
            board_columns = meta["columns"]

    if (target_name or target_status_id) and not target_cat:
        matched_col: BoardColumn | None = None
        if target_status_id:
            matched_col = next(
                (c for c in board_columns if target_status_id in (c.status_ids or [])),
                None,
            )
        if matched_col is None and target_name:
            lowered_name = target_name.lower()
            matched_col = next(
                (c for c in board_columns if c.name.strip().lower() == lowered_name),
                None,
            )
        if matched_col is not None:
            target_cat = matched_col.category
            if not target_name:
                target_name = matched_col.name
        else:
            target_cat = infer_status_category(target_name)
    elif target_cat and not target_name:
        if board_columns:
            fallback_col: BoardColumn | None = None
            matched_col = None
            for col in board_columns:
                if col.category == target_cat:
                    if target_cat == StatusCategory.TODO and col.name.strip().lower() == "backlog":
                        if fallback_col is None:
                            fallback_col = col
                        continue
                    matched_col = col
                    break
            chosen_col = matched_col or fallback_col
            if chosen_col is not None:
                target_name = chosen_col.name
                if not target_status_id:
                    target_status_id = (
                        chosen_col.status_ids[0] if chosen_col.status_ids else chosen_col.id
                    )
        if not target_name:
            default_status = STATUS_MAP.get(target_cat)
            if default_status is not None:
                target_name = default_status.name
                if not target_status_id:
                    target_status_id = default_status.id
            else:
                target_name = target_cat.value.replace("_", " ").title()

    new_status = JiraStatus(
        id=target_status_id or target_name or "status-1",
        name=target_name or "Unknown",
        category=target_cat or StatusCategory.TODO,
    )

    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    updated_issue = current_issue.model_copy(update={"status": new_status, "updated_at": now_iso})

    # 1. Immediate local persistence
    storage.upsert_issue(updated_issue)
    _cached_issue_state[updated_issue.key] = _issue_state_signature(updated_issue)
    if _cached_board_response is not None:
        _cached_board_response.issues = [
            updated_issue if x.key == updated_issue.key else x
            for x in _cached_board_response.issues
        ]

    # 2. Enqueue outbox action (preserve caller's explicit target_status, IDs, and fallback flag)
    outbox_payload: dict[str, Any] = {
        "board_id": settings.jira_board_id,
        "target_category": target_cat.value if target_cat else None,
        "target_status": requested_status,
    }
    if requested_status_id:
        outbox_payload["target_status_id"] = requested_status_id
    if requested_transition_id:
        outbox_payload["transition_id"] = requested_transition_id
    if request.allow_category_fallback:
        outbox_payload["allow_category_fallback"] = True

    mutation_id = str(uuid.uuid4())
    storage.enqueue_outbox(
        client_mutation_id=mutation_id,
        action_type="transition_issue",
        issue_key=updated_issue.key,
        payload=outbox_payload,
        base_updated_at=orig_updated_at,
    )

    # 3. Broadcast real-time delta via WebSockets and record outbox event
    await broadcast_mutation_event(
        event_type="issue_transitioned",
        message={
            "event": "issue_transitioned",
            "issue_key": updated_issue.key,
            "status_category": updated_issue.status.category.value,
            "status_name": updated_issue.status.name,
            "issue": updated_issue.model_dump(),
        },
    )

    # 4. Trigger async outbox draining without blocking response
    asyncio.create_task(sync_worker.drain_once())

    return updated_issue


@app.put("/api/issues/{key}/rank", response_model=JiraIssue)
@app.post("/api/issues/{key}/rank", response_model=JiraIssue)
async def rank_issue(key: str, request: RankIssueRequest) -> JiraIssue:
    """Rank an issue locally immediately, enqueue outbox sync to Jira, and broadcast delta."""
    canonical_key = _resolve_canonical_key(key)
    current_issue = storage.get_issue(canonical_key)
    if current_issue is None and _cached_board_response is not None:
        current_issue = next(
            (i for i in _cached_board_response.issues if i.key == canonical_key), None
        )
    if current_issue is None and isinstance(jira_client, FakeJiraClient):
        current_issue = jira_client._issues.get(canonical_key)
    if current_issue is None:
        raise HTTPException(status_code=404, detail=f"Issue {key} not found")

    if isinstance(jira_client, FakeJiraClient) and getattr(
        jira_client, "simulate_rejection", False
    ):
        raise HTTPException(
            status_code=jira_client.failure_status_code, detail=jira_client.failure_message
        )

    orig_updated_at = current_issue.updated_at
    resolved_before_key = (
        _resolve_canonical_key(request.rank_before_key) if request.rank_before_key else None
    )
    resolved_after_key = (
        _resolve_canonical_key(request.rank_after_key) if request.rank_after_key else None
    )

    new_rank = request.rank or request.target_rank
    if not new_rank:
        if resolved_after_key:
            after_issue = storage.get_issue(resolved_after_key) or (
                jira_client._issues.get(resolved_after_key)
                if isinstance(jira_client, FakeJiraClient)
                else None
            )
            base_r = after_issue.rank if after_issue and after_issue.rank else "0|i00001:"
            new_rank = f"{base_r}m"
        elif resolved_before_key:
            before_issue = storage.get_issue(resolved_before_key) or (
                jira_client._issues.get(resolved_before_key)
                if isinstance(jira_client, FakeJiraClient)
                else None
            )
            base_r = before_issue.rank if before_issue and before_issue.rank else "0|i00002:"
            new_rank = rank_before(base_r)
        else:
            new_rank = f"0|i{int(time.time()) % 100000:05d}:"

    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    updated_issue = current_issue.model_copy(update={"rank": new_rank, "updated_at": now_iso})

    # 1. Immediate local persistence
    storage.upsert_issue(updated_issue)
    _cached_issue_state[updated_issue.key] = _issue_state_signature(updated_issue)
    if _cached_board_response is not None:
        updated_list = [
            updated_issue if x.key == updated_issue.key else x
            for x in _cached_board_response.issues
        ]
        updated_list.sort(key=issue_sort_key)
        _cached_board_response.issues = updated_list

    # 2. Enqueue outbox action
    mutation_id = str(uuid.uuid4())
    storage.enqueue_outbox(
        client_mutation_id=mutation_id,
        action_type="rank_issue",
        issue_key=updated_issue.key,
        payload={
            "rank_before_key": resolved_before_key,
            "rank_after_key": resolved_after_key,
            "rank": new_rank,
        },
        base_updated_at=orig_updated_at,
    )

    # 3. Broadcast real-time delta via WebSockets and record outbox event
    await broadcast_mutation_event(
        event_type="issue_ranked",
        message={
            "event": "issue_ranked",
            "issue_key": updated_issue.key,
            "rank": updated_issue.rank,
            "issue": updated_issue.model_dump(),
        },
    )

    # 4. Trigger async outbox draining without blocking response
    asyncio.create_task(sync_worker.drain_once())

    return updated_issue


@app.patch("/api/issues/{key}", response_model=JiraIssue)
@app.put("/api/issues/{key}", response_model=JiraIssue)
async def update_issue(key: str, request: IssueUpdateRequest) -> JiraIssue:
    """Update issue details locally, enqueue outbox sync to Jira, and broadcast delta."""
    canonical_key = _resolve_canonical_key(key)
    current_issue = storage.get_issue(canonical_key)
    if current_issue is None and _cached_board_response is not None:
        current_issue = next(
            (i for i in _cached_board_response.issues if i.key == canonical_key), None
        )
    if current_issue is None and isinstance(jira_client, FakeJiraClient):
        current_issue = jira_client._issues.get(canonical_key)
    if current_issue is None:
        raise HTTPException(status_code=404, detail=f"Issue {key} not found")

    if isinstance(jira_client, FakeJiraClient) and getattr(
        jira_client, "simulate_rejection", False
    ):
        raise HTTPException(
            status_code=jira_client.failure_status_code, detail=jira_client.failure_message
        )

    orig_updated_at = current_issue.updated_at
    payload = request.model_dump(exclude_unset=True)

    new_summary = request.summary if request.summary is not None else current_issue.summary
    new_description = (
        request.description if request.description is not None else current_issue.description
    )
    new_type = request.issue_type if request.issue_type is not None else current_issue.issue_type
    new_priority = request.priority if request.priority is not None else current_issue.priority

    new_status = current_issue.status
    if request.status_name or request.status_category or request.status_id:
        target_cat = request.status_category or current_issue.status.category
        target_name = request.status_name or current_issue.status.name
        target_id = request.status_id or current_issue.status.id
        new_status = JiraStatus(id=target_id, name=target_name, category=target_cat)

    new_assignee = current_issue.assignee
    if request.assignee_name is not None:
        if request.assignee_name.strip() == "":
            new_assignee = None
            payload["assignee_name"] = ""
            payload["assignee_account_id"] = None
        else:
            acc_id = request.assignee_account_id
            avatar_url: str | None = None
            clean_name = request.assignee_name.strip().lower()
            existing_issues = storage.get_issues()
            if not existing_issues and _cached_board_response:
                existing_issues = _cached_board_response.issues
            for ex in existing_issues:
                if ex.assignee and (
                    (acc_id and ex.assignee.account_id == acc_id)
                    or (not acc_id and ex.assignee.display_name.strip().lower() == clean_name)
                ):
                    if not acc_id and ex.assignee.account_id:
                        acc_id = ex.assignee.account_id
                    if ex.assignee.avatar_url and not avatar_url:
                        avatar_url = ex.assignee.avatar_url
                    if acc_id and avatar_url:
                        break
            if (
                not avatar_url
                and current_issue.assignee
                and (
                    (acc_id and current_issue.assignee.account_id == acc_id)
                    or current_issue.assignee.display_name.strip().lower() == clean_name
                )
            ):
                avatar_url = current_issue.assignee.avatar_url
            fallback_id = current_issue.assignee.account_id if current_issue.assignee else "usr-1"
            new_assignee = JiraUser(
                account_id=acc_id or fallback_id,
                display_name=request.assignee_name.strip(),
                avatar_url=avatar_url,
            )
            if acc_id:
                payload["assignee_account_id"] = acc_id
            else:
                payload.pop("assignee_account_id", None)
    elif request.assignee_account_id is not None and current_issue.assignee:
        new_assignee = JiraUser(
            account_id=request.assignee_account_id,
            display_name=current_issue.assignee.display_name,
            avatar_url=current_issue.assignee.avatar_url,
        )

    new_story_points = (
        request.story_points if request.story_points is not None else current_issue.story_points
    )
    new_due_date = request.due_date if request.due_date is not None else current_issue.due_date
    new_start_date = (
        request.start_date if request.start_date is not None else current_issue.start_date
    )
    new_recreate_after = (
        request.recreate_after
        if request.recreate_after is not None
        else current_issue.recreate_after
    )

    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    updated_issue = current_issue.model_copy(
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
            "updated_at": now_iso,
        }
    )

    # 1. Immediate local persistence
    storage.upsert_issue(updated_issue)
    _cached_issue_state[updated_issue.key] = _issue_state_signature(updated_issue)
    if _cached_board_response is not None:
        _cached_board_response.issues = [
            updated_issue if x.key == updated_issue.key else x
            for x in _cached_board_response.issues
        ]

    # 2. Enqueue outbox action with ONLY modified fields
    mutation_id = str(uuid.uuid4())
    payload["board_id"] = settings.jira_board_id
    storage.enqueue_outbox(
        client_mutation_id=mutation_id,
        action_type="update_issue",
        issue_key=updated_issue.key,
        payload=payload,
        base_updated_at=orig_updated_at,
    )

    # 3. Broadcast real-time delta via WebSockets and record outbox event
    await broadcast_mutation_event(
        event_type="issue_updated",
        message={
            "event": "issue_updated",
            "issue_key": updated_issue.key,
            "status_category": updated_issue.status.category.value,
            "status_name": updated_issue.status.name,
            "issue": updated_issue.model_dump(),
        },
    )

    # 4. Trigger async outbox draining without blocking response
    asyncio.create_task(sync_worker.drain_once())

    return updated_issue


def _resolve_existing_issue_for_outbox(
    existing_outbox: dict[str, Any],
    fallback_issue: JiraIssue | None = None,
) -> JiraIssue | None:
    """Resolve the existing JiraIssue corresponding to an already-enqueued create outbox item."""
    candidate_keys: list[str] = []
    created_key = existing_outbox.get("created_issue_key")
    if created_key:
        candidate_keys.append(str(created_key))
    orig_key = existing_outbox.get("issue_key")
    if orig_key and str(orig_key) not in candidate_keys:
        candidate_keys.append(str(orig_key))

    for key in candidate_keys:
        found = storage.get_issue(key)
        if found is not None:
            return found
        if _cached_board_response is not None:
            cached = next((i for i in _cached_board_response.issues if i.key == key), None)
            if cached is not None:
                return cached
        if isinstance(jira_client, FakeJiraClient):
            fake = jira_client._issues.get(key)
            if fake is not None:
                return fake

    if fallback_issue is not None and candidate_keys:
        return fallback_issue.model_copy(update={"id": candidate_keys[0], "key": candidate_keys[0]})
    return None


async def _handle_existing_create_outbox(
    existing_outbox: dict[str, Any],
    fallback_issue: JiraIssue | None = None,
) -> JiraIssue | None:
    """Resolve an existing create_issue outbox entry or raise 409 on failed/deleted replays.

    Returns ``None`` only when the existing entry is still ``pending``/``in_progress`` without a
    persisted local issue yet and ``fallback_issue`` was not provided (allowing the caller to build
    a fallback issue if needed).
    """
    status = str(existing_outbox.get("status") or "")
    created_key = existing_outbox.get("created_issue_key")

    if status == "failed":
        raise HTTPException(
            status_code=409,
            detail=existing_outbox.get("error_message")
            or "Previous creation attempt for this mutation ID failed.",
        )

    if status == "completed" and not created_key:
        raise HTTPException(
            status_code=409,
            detail=existing_outbox.get("error_message")
            or "Task was deleted before syncing to Jira.",
        )

    allow_fallback = status in ("pending", "in_progress") and not created_key
    existing_issue = _resolve_existing_issue_for_outbox(
        existing_outbox,
        fallback_issue=fallback_issue if allow_fallback else None,
    )
    if existing_issue is not None:
        return existing_issue

    if created_key and not is_temp_issue_key(str(created_key)):
        try:
            remote_issue = await jira_client.get_issue(str(created_key))
            if remote_issue is not None:
                storage.upsert_issue(remote_issue)
                return remote_issue
        except Exception as exc:
            logger.warning(
                "Failed fetching previously created issue %s during idempotent replay: %s",
                created_key,
                exc,
            )
        raise HTTPException(
            status_code=409,
            detail=(
                f"Issue {created_key} was already created for this mutation "
                "and is no longer available."
            ),
        )

    if allow_fallback:
        return None

    raise HTTPException(
        status_code=409,
        detail="Creation mutation already exists and cannot be replayed.",
    )


@app.post("/api/issues", response_model=JiraIssue, status_code=201)
async def create_issue(
    request: IssueCreateRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> JiraIssue:
    """Create a new issue locally immediately, enqueue outbox sync to Jira, and broadcast delta."""
    provided_temp_key = (request.temp_key or "").strip() or None
    if provided_temp_key is not None:
        if (
            not is_temp_issue_key(provided_temp_key)
            or "/" in provided_temp_key
            or "\\" in provided_temp_key
            or ".." in provided_temp_key
        ):
            raise HTTPException(
                status_code=400,
                detail=f"Invalid temp_key: {provided_temp_key!r}",
            )
        # Create-if-not-exists idempotency (never overwrites newer edits or creates duplicates)
        existing_issue = storage.get_issue(provided_temp_key)
        if existing_issue is None and _cached_board_response is not None:
            resolved_temp = _resolve_canonical_key(provided_temp_key)
            existing_issue = next(
                (
                    i
                    for i in _cached_board_response.issues
                    if i.key in (provided_temp_key, resolved_temp)
                ),
                None,
            )
        if existing_issue is not None:
            logger.info(
                "Create-if-not-exists hit for temp_key %s -> returning %s",
                provided_temp_key,
                existing_issue.key,
            )
            return existing_issue

    provided_mutation_id = (
        (request.client_mutation_id or "").strip()
        or (idempotency_key or "").strip()
        or provided_temp_key
        or None
    )

    if provided_mutation_id:
        existing_outbox = storage.get_outbox_by_mutation_id(provided_mutation_id)
        if existing_outbox is not None:
            existing_issue = await _handle_existing_create_outbox(existing_outbox)
            if existing_issue is not None:
                logger.info(
                    "Idempotent replay of POST /api/issues for mutation %s -> returning %s",
                    provided_mutation_id,
                    existing_issue.key,
                )
                return existing_issue

    target_board_id = request.board_id or settings.jira_board_id
    proj_prefix = request.project_key
    if not proj_prefix and request.board_id and not request.board_id.isdigit():
        proj_prefix = request.board_id.split("-")[0].upper()
    if not proj_prefix:
        # Check existing issues to match board's project prefix (e.g. HOME-1 -> HOME)
        if _cached_board_response and _cached_board_response.issues:
            for ex in _cached_board_response.issues:
                if "-" in ex.key and not is_temp_issue_key(ex.key):
                    proj_prefix = ex.key.split("-")[0].upper()
                    break
        if not proj_prefix:
            existing_issues = storage.get_issues()
            for ex in existing_issues:
                if "-" in ex.key and not is_temp_issue_key(ex.key):
                    proj_prefix = ex.key.split("-")[0].upper()
                    break
    if not proj_prefix and settings.jira_board_id and not settings.jira_board_id.isdigit():
        proj_prefix = settings.jira_board_id.split("-")[0].upper()
    if not proj_prefix:
        proj_prefix = "PROJ"

    temp_key = provided_temp_key or f"{proj_prefix}-TEMP-{int(time.time() * 1000)}"
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    target_cat = request.status_category or StatusCategory.TODO
    target_name = request.status_name or target_cat.value.replace("_", " ").title()
    target_id = request.status_id or target_name
    status = JiraStatus(id=target_id, name=target_name, category=target_cat)

    assignee = None
    acc_id = request.assignee_account_id
    if request.assignee_name and request.assignee_name.strip():
        if not acc_id:
            clean_name = request.assignee_name.strip().lower()
            existing_issues = storage.get_issues()
            if not existing_issues and _cached_board_response:
                existing_issues = _cached_board_response.issues
            for ex in existing_issues:
                if ex.assignee and ex.assignee.display_name.strip().lower() == clean_name:
                    if ex.assignee.account_id:
                        acc_id = ex.assignee.account_id
                        break
        assignee = JiraUser(
            account_id=acc_id or "usr-1",
            display_name=request.assignee_name.strip(),
        )

    # Compute highest rank so new task appears at the top of the list
    existing = storage.get_issues()
    if not existing and _cached_board_response:
        existing = _cached_board_response.issues
    if not existing and isinstance(jira_client, FakeJiraClient):
        existing = list(jira_client._issues.values())

    calculated_top_rank, calculated_before_key = compute_top_rank_and_before_key(existing)
    rank_before_key = request.rank_before_key or calculated_before_key
    new_rank = request.rank or request.target_rank or calculated_top_rank

    jira_base_url = (settings.jira_url or "https://jira.example.com").strip().rstrip("/")
    created_issue = JiraIssue(
        id=temp_key,
        key=temp_key,
        summary=request.summary,
        description=request.description,
        issue_type=request.issue_type,
        priority=request.priority,
        status=status,
        assignee=assignee,
        story_points=request.story_points,
        due_date=request.due_date,
        start_date=request.start_date,
        recreate_after=request.recreate_after,
        rank=new_rank,
        url=f"{jira_base_url}/browse/{temp_key}",
        created_at=now_iso,
        updated_at=now_iso,
    )

    # 1. Enqueue and atomically claim outbox item BEFORE calling Jira inline so
    # JiraSyncWorker cannot concurrently claim and double-create the same mutation.
    mutation_id = provided_mutation_id or str(uuid.uuid4())
    request_worker_id = f"http-create-{uuid.uuid4().hex[:8]}"
    payload = request.model_dump(exclude_unset=True)
    payload.pop("client_mutation_id", None)
    payload.pop("temp_key", None)
    payload["board_id"] = target_board_id
    payload["project_key"] = proj_prefix
    payload["rank"] = new_rank
    payload["target_rank"] = new_rank
    payload["status_id"] = target_id
    if rank_before_key:
        payload["rank_before_key"] = rank_before_key
    if assignee:
        payload["assignee_name"] = assignee.display_name
        if acc_id:
            payload["assignee_account_id"] = acc_id
        else:
            payload.pop("assignee_account_id", None)

    outbox_id = storage.enqueue_outbox(
        client_mutation_id=mutation_id,
        action_type="create_issue",
        issue_key=temp_key,
        payload=payload,
        base_updated_at=None,
        initial_status="in_progress",
        worker_id=request_worker_id,
    )

    stored_outbox = storage.get_outbox_item(outbox_id)
    if stored_outbox is not None and (
        stored_outbox.get("issue_key") != temp_key
        or stored_outbox.get("worker_id") != request_worker_id
    ):
        existing_issue = await _handle_existing_create_outbox(
            stored_outbox, fallback_issue=created_issue
        )
        if existing_issue is not None:
            logger.info(
                "Concurrent replay of POST /api/issues for mutation %s -> returning %s",
                mutation_id,
                existing_issue.key,
            )
            return existing_issue

    # 2. Immediate local persistence under temp_key so concurrent reads/edits see it
    storage.upsert_issue(created_issue)
    _cached_issue_state[created_issue.key] = _issue_state_signature(created_issue)
    if _cached_board_response is not None:
        _cached_board_response.issues = [created_issue] + [
            x for x in _cached_board_response.issues if x.key != created_issue.key
        ]
        _cached_board_response.issues.sort(key=issue_sort_key)

    # 3. Online fast-path: create directly in Jira inline; fall back to offline outbox on transient
    # errors or reject cleanly on non-transient 4xx errors / ambiguous post-send timeouts.
    try:
        real_issue = await jira_client.create_issue(
            summary=request.summary,
            description=request.description,
            issue_type=request.issue_type,
            priority=request.priority,
            status_category=target_cat,
            status_name=request.status_name,
            status_id=target_id,
            assignee_name=assignee.display_name if assignee else None,
            assignee_account_id=acc_id if assignee else None,
            story_points=request.story_points,
            due_date=request.due_date,
            start_date=request.start_date,
            recreate_after=request.recreate_after,
            board_id=target_board_id,
            project_key=proj_prefix,
            rank=new_rank,
            rank_before_key=rank_before_key,
        )
    except JiraAPIError as exc:
        is_ambiguous_timeout = exc.status_code == 504 or isinstance(
            exc.__cause__, (httpx.ReadTimeout, httpx.RemoteProtocolError)
        )
        if is_ambiguous_timeout or exc.status_code not in (429, 500, 502, 503):
            # Non-transient 4xx rejection or ambiguous post-send timeout (where Jira may have
            # already created the issue): never blindly retry POST /issue in the outbox.
            storage.delete_issue(temp_key)
            _cached_issue_state.pop(temp_key, None)
            if _cached_board_response is not None:
                _cached_board_response.issues = [
                    x for x in _cached_board_response.issues if x.key != temp_key
                ]
            if is_ambiguous_timeout:
                logger.warning(
                    "Inline Jira create hit ambiguous timeout for %s (%s); "
                    "suppressing automatic retry to prevent duplicate creation",
                    temp_key,
                    exc,
                )
            storage.update_outbox_status(outbox_id, "failed", error_message=str(exc))
            status_code = 504 if is_ambiguous_timeout else exc.status_code
            raise HTTPException(status_code=status_code, detail=str(exc)) from exc

        logger.warning(
            "Inline Jira create failed transiently for %s (%s); falling back to offline outbox",
            temp_key,
            exc,
        )
        storage.update_outbox_status(outbox_id, "pending", error_message=str(exc))
        await broadcast_mutation_event(
            event_type="issue_created",
            message={
                "event": "issue_created",
                "issue_key": created_issue.key,
                "board_id": target_board_id,
                "status_category": created_issue.status.category.value,
                "status_name": created_issue.status.name,
                "issue": created_issue.model_dump(),
            },
            board_id=target_board_id,
        )
        asyncio.create_task(sync_worker.drain_once())
        asyncio.create_task(
            generate_task_background(created_issue.key, target_board_id, issue=created_issue)
        )
        return created_issue
    except (httpx.ReadTimeout, httpx.RemoteProtocolError) as exc:
        logger.warning(
            "Inline Jira create timed out reading response for %s (%s); "
            "suppressing automatic retry to prevent duplicate creation",
            temp_key,
            exc,
        )
        storage.delete_issue(temp_key)
        _cached_issue_state.pop(temp_key, None)
        if _cached_board_response is not None:
            _cached_board_response.issues = [
                x for x in _cached_board_response.issues if x.key != temp_key
            ]
        storage.update_outbox_status(outbox_id, "failed", error_message=str(exc))
        raise HTTPException(status_code=504, detail=str(exc)) from exc
    except (httpx.RequestError, asyncio.TimeoutError) as exc:
        logger.warning(
            "Inline Jira create unreachable for %s (%s); falling back to offline outbox",
            temp_key,
            exc,
        )
        storage.update_outbox_status(outbox_id, "pending", error_message=str(exc))
        await broadcast_mutation_event(
            event_type="issue_created",
            message={
                "event": "issue_created",
                "issue_key": created_issue.key,
                "board_id": target_board_id,
                "status_category": created_issue.status.category.value,
                "status_name": created_issue.status.name,
                "issue": created_issue.model_dump(),
            },
            board_id=target_board_id,
        )
        asyncio.create_task(sync_worker.drain_once())
        asyncio.create_task(
            generate_task_background(created_issue.key, target_board_id, issue=created_issue)
        )
        return created_issue

    # 4. Inline Jira create succeeded -> immediately persist created_issue_key before any
    # follow-up storage mutations so a crash/retry can never double-create in Jira.
    storage.update_outbox_status(outbox_id, "in_progress", created_issue_key=real_issue.key)

    if new_rank and (not real_issue.rank or real_issue.rank > new_rank):
        real_issue = real_issue.model_copy(update={"rank": new_rank})

    remapped_count = 0
    if temp_key != real_issue.key:
        storage.save_issue_alias(temp_key, real_issue.key)
        remapped_count = storage.remap_outbox_issue_key(temp_key, real_issue.key)

    storage.upsert_issue(real_issue)
    if is_temp_issue_key(temp_key) and temp_key != real_issue.key:
        storage.delete_issue(temp_key)
    storage.update_outbox_status(outbox_id, "completed", created_issue_key=real_issue.key)

    _cached_issue_state.pop(temp_key, None)
    _cached_issue_state[real_issue.key] = _issue_state_signature(real_issue)
    if _cached_board_response is not None:
        _cached_board_response.issues = [real_issue] + [
            x for x in _cached_board_response.issues if x.key not in (temp_key, real_issue.key)
        ]
        _cached_board_response.issues.sort(key=issue_sort_key)

    # 5. Broadcast canonical issue_created with temp_key so connected clients reconcile immediately
    await broadcast_mutation_event(
        event_type="issue_created",
        message={
            "event": "issue_created",
            "issue_key": real_issue.key,
            "temp_key": temp_key,
            "board_id": target_board_id,
            "status_category": real_issue.status.category.value,
            "status_name": real_issue.status.name,
            "issue": real_issue.model_dump(),
        },
        board_id=target_board_id,
    )

    # 6. Trigger eager background image generation directly for the canonical key
    asyncio.create_task(generate_task_background(real_issue.key, target_board_id, issue=real_issue))

    # 7. Drain any follow-up mutations that arrived on temp_key while creation was in flight
    if remapped_count > 0:
        asyncio.create_task(sync_worker.drain_once())

    return real_issue


@app.delete("/api/issues/{key}")
async def delete_issue(key: str) -> dict[str, Any]:
    """Delete an issue from Jira, local storage cache, and broadcast delta."""
    canonical_key = _resolve_canonical_key(key)
    if is_temp_issue_key(canonical_key):
        # Unsynced local temp task: cancel pending outbox mutations instead of calling Jira
        for item in storage.get_pending_outbox():
            if item.get("issue_key") == canonical_key:
                storage.update_outbox_status(
                    int(item["id"]),
                    "completed",
                    error_message="Deleted before Jira sync",
                )
    else:
        try:
            await jira_client.delete_issue(canonical_key)
        except JiraAPIError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    storage.delete_issue(canonical_key)
    _cached_issue_state.pop(canonical_key, None)
    if key != canonical_key:
        storage.delete_issue(key)
        _cached_issue_state.pop(key, None)
    if _cached_board_response is not None:
        _cached_board_response.issues = [
            i for i in _cached_board_response.issues if i.key not in (canonical_key, key)
        ]

    # Broadcast real-time delta via WebSockets
    await broadcast_mutation_event(
        event_type="issue_deleted",
        message={
            "event": "issue_deleted",
            "issue_key": canonical_key,
        },
    )

    return {"status": "deleted", "key": canonical_key}


def _serve_cached_file(file_path: Path | str) -> Response:
    """Helper to serve an image file with standard cache headers."""
    p = Path(file_path)
    if not p.is_file():
        return Response(status_code=204)
    return Response(
        content=p.read_bytes(),
        media_type="image/webp",
        headers={"Cache-Control": "public, max-age=86400"},
    )


def _serve_previous_or_204(issue_key: str) -> Response:
    """Serve previously cached image for an issue if available, else 204 No Content."""
    prev_hash = storage.get_issue_last_background_hash(issue_key)
    if prev_hash and blob_storage.exists(prev_hash):
        data = blob_storage.get(prev_hash)
        if data:
            storage.touch_background_image(prev_hash)
            return Response(
                content=data,
                media_type="image/webp",
                headers={"Cache-Control": "public, max-age=86400"},
            )
    return Response(status_code=204)


async def generate_task_background(
    issue_key: str,
    board_id: str | None = None,
    issue: JiraIssue | None = None,
) -> bytes | None:
    """Eagerly generate and store background image for an issue in the background.

    Checks configuration, rate limits, daily quotas, computes content hash, stores
    in blob storage and database, and broadcasts WebSocket update events.
    Handles all errors gracefully without raising unhandled exceptions.
    """
    try:
        issue_key = _resolve_canonical_key(issue_key)
        if gemini_client is None:
            return None

        if getattr(gemini_client, "is_rate_limited", False):
            rem = getattr(gemini_client, "rate_limit_cooldown_remaining", 0.0)
            logger.warning(
                "Gemini in cooldown (%.1fs left); skipping eager generation for %s",
                rem,
                issue_key,
            )
            return None

        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        daily_count = storage.get_daily_generation_count(today_str)
        if daily_count >= settings.gemini_daily_limit:
            logger.warning(
                "Daily Gemini limit reached (%d/%d); skipping eager generation for %s",
                daily_count,
                settings.gemini_daily_limit,
                issue_key,
            )
            return None

        target_issue = issue
        if target_issue is None:
            target_issue = storage.get_issue(issue_key)
        if target_issue is None and _cached_board_response is not None:
            target_issue = next(
                (x for x in _cached_board_response.issues if x.key == issue_key), None
            )
        if target_issue is None:
            try:
                target_issue = await jira_client.get_issue(issue_key)
            except Exception:
                target_issue = None
        if target_issue is None or not isinstance(target_issue, JiraIssue):
            logger.warning("Issue %s not found for eager background generation", issue_key)
            return None

        current_hash = compute_background_content_hash(
            model=settings.gemini_model,
            prompt_template=settings.gemini_prompt_template,
            summary=target_issue.summary,
            description=target_issue.description,
        )

        bg_rec = storage.get_background_image(current_hash)
        if bg_rec and blob_storage.exists(current_hash):
            storage.touch_background_image(current_hash)
            storage.save_background_image(
                content_hash=current_hash,
                file_path=bg_rec.get("file_path", ""),
                byte_size=bg_rec.get("byte_size", 0),
                issue_key=issue_key,
            )
            if is_temp_issue_key(issue_key):
                if _cached_board_response is not None:
                    real_match = next(
                        (
                            x
                            for x in _cached_board_response.issues
                            if x.summary == target_issue.summary and not is_temp_issue_key(x.key)
                        ),
                        None,
                    )
                    if real_match:
                        storage.save_background_image(
                            content_hash=current_hash,
                            file_path=bg_rec.get("file_path", ""),
                            byte_size=bg_rec.get("byte_size", 0),
                            issue_key=real_match.key,
                        )
            await broadcast_mutation_event(
                event_type="issue_background_updated",
                message={
                    "event": "issue_background_updated",
                    "issue_key": issue_key,
                    "board_id": board_id,
                },
                board_id=board_id,
            )
            return blob_storage.get(current_hash)

        prompt = settings.gemini_prompt_template.format(summary=target_issue.summary)
        try:
            image_bytes = await gemini_client.generate_image(prompt, aspect_ratio="16:9")
        except Exception as exc:
            logger.warning(
                "Gemini eager image generation threw exception for %s: %s", issue_key, exc
            )
            return None

        if not image_bytes:
            return None

        locator = blob_storage.save(current_hash, image_bytes)
        storage.save_background_image(
            content_hash=current_hash,
            file_path=locator,
            byte_size=len(image_bytes),
            issue_key=issue_key,
        )
        if is_temp_issue_key(issue_key):
            if _cached_board_response is not None:
                real_match = next(
                    (
                        x
                        for x in _cached_board_response.issues
                        if x.summary == target_issue.summary and not is_temp_issue_key(x.key)
                    ),
                    None,
                )
                if real_match:
                    storage.save_background_image(
                        content_hash=current_hash,
                        file_path=locator,
                        byte_size=len(image_bytes),
                        issue_key=real_match.key,
                    )
        storage.increment_daily_generation_count(today_str)
        await broadcast_mutation_event(
            event_type="gemini_stats_updated",
            message={
                "event": "gemini_stats_updated",
                "gemini_stats": get_gemini_stats().model_dump(),
            },
        )
        await broadcast_mutation_event(
            event_type="issue_background_updated",
            message={
                "event": "issue_background_updated",
                "issue_key": issue_key,
                "board_id": board_id,
            },
            board_id=board_id,
        )
        return image_bytes
    except Exception as exc:
        logger.warning("Error in generate_task_background for %s: %s", issue_key, exc)
        return None


@app.get("/api/issues/{key}/background")
async def get_issue_background(key: str) -> Response:
    """Retrieve or generate kid-friendly illustration background for an issue.

    Enforces SHA-256 content deduplication, debounce settling for recently modified tasks,
    strict daily generation limits, and graceful degradation (204 No Content).
    """
    canonical_key = _resolve_canonical_key(key)
    # 1. Fetch issue
    issue = storage.get_issue(canonical_key)
    if issue is None and _cached_board_response is not None:
        issue = next((x for x in _cached_board_response.issues if x.key == canonical_key), None)
    if issue is None and not is_temp_issue_key(canonical_key):
        try:
            issue = await jira_client.get_issue(canonical_key)
        except Exception:
            issue = None
    if issue is None or not isinstance(issue, JiraIssue):
        # Fallback: if background image is already cached for this key, serve it
        prev_hash = storage.get_issue_last_background_hash(canonical_key)
        if prev_hash and blob_storage.exists(prev_hash):
            data = blob_storage.get(prev_hash)
            if data:
                storage.touch_background_image(prev_hash)
                return Response(
                    content=data,
                    media_type="image/webp",
                    headers={"Cache-Control": "public, max-age=86400"},
                )
        raise HTTPException(status_code=404, detail=f"Issue {key} not found")

    # 2. Compute content hash
    current_hash = compute_background_content_hash(
        model=settings.gemini_model,
        prompt_template=settings.gemini_prompt_template,
        summary=issue.summary,
        description=issue.description,
    )

    # 3. Check existing cached image
    bg_rec = storage.get_background_image(current_hash)
    if bg_rec and blob_storage.exists(current_hash):
        data = blob_storage.get(current_hash)
        if data:
            storage.touch_background_image(current_hash)
            return Response(
                content=data,
                media_type="image/webp",
                headers={"Cache-Control": "public, max-age=86400"},
            )

    # 4. Debounce check: if modified recently AND previous image exists, serve previous image
    prev_hash = storage.get_issue_last_background_hash(canonical_key)
    has_previous_image = bool(prev_hash and blob_storage.exists(prev_hash))
    now = time.time()
    updated_epoch = issue.updated_at_epoch()
    if (
        has_previous_image
        and updated_epoch > 0
        and (now - updated_epoch) < settings.gemini_debounce_seconds
    ):
        return _serve_previous_or_204(canonical_key)

    # 5. Check if Gemini client is enabled
    if gemini_client is None:
        return _serve_previous_or_204(canonical_key)

    # 6. Daily quota cap check
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    daily_count = storage.get_daily_generation_count(today_str)
    if daily_count >= settings.gemini_daily_limit:
        return _serve_previous_or_204(canonical_key)

    # 6b. Rate limit / HTTP 429 cooldown check
    if getattr(gemini_client, "is_rate_limited", False):
        rem = getattr(gemini_client, "rate_limit_cooldown_remaining", 0.0)
        logger.warning(
            "Gemini client in rate-limit cooldown (%.1fs left); serving previous/204 for %s",
            rem,
            canonical_key,
        )
        return _serve_previous_or_204(canonical_key)

    # 7. Generate image
    prompt = settings.gemini_prompt_template.format(summary=issue.summary)
    try:
        image_bytes = await gemini_client.generate_image(prompt, aspect_ratio="16:9")
    except Exception as exc:
        logger.warning("Gemini image generation threw exception for %s: %s", canonical_key, exc)
        return _serve_previous_or_204(canonical_key)

    if not image_bytes:
        return _serve_previous_or_204(canonical_key)

    # 8. Save via blob storage (local disk or GCS)
    locator = blob_storage.save(current_hash, image_bytes)

    # 9. Record in DB and increment quota
    storage.save_background_image(
        content_hash=current_hash,
        file_path=locator,
        byte_size=len(image_bytes),
        issue_key=canonical_key,
    )
    storage.increment_daily_generation_count(today_str)
    await broadcast_mutation_event(
        event_type="gemini_stats_updated",
        message={
            "event": "gemini_stats_updated",
            "gemini_stats": get_gemini_stats().model_dump(),
        },
    )
    await broadcast_mutation_event(
        event_type="issue_background_updated",
        message={
            "event": "issue_background_updated",
            "issue_key": canonical_key,
        },
    )

    return Response(
        content=image_bytes,
        media_type="image/webp",
        headers={"Cache-Control": "public, max-age=86400"},
    )


@app.get("/api/issues/{key}/comments", response_model=list[JiraComment])
async def get_issue_comments(key: str) -> list[JiraComment]:
    """Retrieve all comments for a specific issue."""
    canonical_key = _resolve_canonical_key(key)
    if is_temp_issue_key(canonical_key):
        return []
    try:
        return await jira_client.get_comments(canonical_key)
    except JiraAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/issues/{key}/comments", response_model=JiraComment, status_code=201)
async def add_issue_comment(key: str, request: CommentCreateRequest) -> JiraComment:
    """Add a new comment to an issue."""
    if not request.body.strip():
        raise HTTPException(status_code=400, detail="Comment body cannot be empty.")
    canonical_key = _resolve_canonical_key(key)
    try:
        comment = await jira_client.add_comment(
            canonical_key, body=request.body, author_name=request.author_name
        )
    except JiraAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    # Broadcast real-time delta via WebSockets
    await broadcast_mutation_event(
        event_type="comment_created",
        message={
            "event": "comment_created",
            "issue_key": canonical_key,
            "comment": comment.model_dump(),
        },
    )

    return comment


@app.put("/api/issues/{key}/comments/{comment_id}", response_model=JiraComment)
async def update_issue_comment(
    key: str, comment_id: str, request: CommentUpdateRequest
) -> JiraComment:
    """Update an existing comment on an issue."""
    if not request.body.strip():
        raise HTTPException(status_code=400, detail="Comment body cannot be empty.")
    canonical_key = _resolve_canonical_key(key)
    try:
        comment = await jira_client.update_comment(
            canonical_key, comment_id=comment_id, body=request.body
        )
    except JiraAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    # Broadcast real-time delta via WebSockets
    await broadcast_mutation_event(
        event_type="comment_updated",
        message={
            "event": "comment_updated",
            "issue_key": canonical_key,
            "comment": comment.model_dump(),
        },
    )

    return comment


@app.delete("/api/issues/{key}/comments/{comment_id}")
async def delete_issue_comment(key: str, comment_id: str) -> dict[str, Any]:
    """Delete a comment from an issue."""
    canonical_key = _resolve_canonical_key(key)
    try:
        await jira_client.delete_comment(canonical_key, comment_id=comment_id)
    except JiraAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    # Broadcast real-time delta via WebSockets
    await broadcast_mutation_event(
        event_type="comment_deleted",
        message={
            "event": "comment_deleted",
            "issue_key": canonical_key,
            "comment_id": comment_id,
        },
    )

    return {"status": "deleted", "comment_id": comment_id}


def verify_webhook_request_secret(
    raw_body: bytes,
    expected_secret: str,
    secret_param: str | None = None,
    x_webhook_secret: str | None = None,
    x_atlassian_webhook_secret: str | None = None,
    x_hub_signature: str | None = None,
    x_hub_signature_256: str | None = None,
) -> bool:
    """Verify incoming Jira webhook request against configured secret token.

    Supports:
    1. Jira Cloud native HMAC-SHA256 in X-Hub-Signature or X-Hub-Signature-256 (WebSub standard).
    2. Plain-text secret query parameter (?secret=...).
    3. Plain-text header X-Webhook-Secret or X-Atlassian-Webhook-Secret.
    """
    if not expected_secret:
        return True

    # 1. Jira Cloud HMAC signature verification (X-Hub-Signature: sha256=<hmac_hex>)
    sig_header = x_hub_signature or x_hub_signature_256
    if sig_header and "=" in sig_header:
        algo, sig_value = sig_header.split("=", 1)
        digest_mod = hashlib.sha256 if algo.strip().lower() == "sha256" else hashlib.sha1
        expected_sig = hmac.new(
            expected_secret.encode("utf-8"),
            raw_body,
            digest_mod,
        ).hexdigest()
        if hmac.compare_digest(expected_sig, sig_value.strip()):
            return True

    # 2. Plain-text secret verification
    provided_plain = x_atlassian_webhook_secret or x_webhook_secret or secret_param
    if provided_plain and hmac.compare_digest(provided_plain, expected_secret):
        return True

    return False


@app.post("/api/webhooks/jira")
async def handle_jira_webhook(
    request: Request,
    payload: dict[str, Any],
    secret: str | None = Query(default=None),
    x_hub_signature: str | None = Header(default=None, alias="X-Hub-Signature"),
    x_hub_signature_256: str | None = Header(default=None, alias="X-Hub-Signature-256"),
    x_webhook_secret: str | None = Header(default=None, alias="X-Webhook-Secret"),
    x_atlassian_webhook_secret: str | None = Header(
        default=None, alias="X-Atlassian-Webhook-Secret"
    ),
) -> dict[str, Any]:
    """Ingest incoming Jira Cloud webhook, update domain state, and broadcast to clients."""
    # Webhook Secret Authentication
    if settings.webhook_secret:
        raw_body = await request.body()
        is_valid = verify_webhook_request_secret(
            raw_body=raw_body,
            expected_secret=settings.webhook_secret,
            secret_param=secret,
            x_webhook_secret=x_webhook_secret,
            x_atlassian_webhook_secret=x_atlassian_webhook_secret,
            x_hub_signature=x_hub_signature,
            x_hub_signature_256=x_hub_signature_256,
        )
        if not is_valid:
            raise HTTPException(status_code=401, detail="Invalid webhook secret")

    return await webhook_processor.process_payload(payload)


@app.post("/api/test/simulate-error")
def simulate_error(request: SimulateErrorRequest) -> dict[str, Any]:
    """Configure FakeJiraClient to simulate failures for testing optimistic UI rollback."""
    if isinstance(jira_client, FakeJiraClient):
        jira_client.set_simulate_failure(
            enable=request.enable,
            status_code=request.status_code,
            message=request.message,
            target=request.target,
        )
        return {"status": "configured", "simulate_failure": request.enable}
    return {"status": "ignored", "message": "Client is not FakeJiraClient"}


@app.post("/api/test/reset")
async def reset_test_state(request: TestResetRequest | None = None) -> dict[str, Any]:
    """Reset FakeJiraClient state back to initial seed issues, clear SQLite tables,
    and re-register webhooks."""
    global _cached_board_response, _board_cache_timestamp
    if isinstance(jira_client, FakeJiraClient):
        jira_client.reset()
        _cached_issue_state.clear()
        _cached_board_response = None
        _board_cache_timestamp = 0.0
        storage.clear_all_data()

        # Re-register local webhook so FakeJiraClient dispatches webhooks to running server
        port = int(os.environ.get("PLAYWRIGHT_PORT") or os.environ.get("PORT") or "8001")
        local_wh_url = f"http://127.0.0.1:{port}/api/webhooks/jira"
        await jira_client.register_webhook(url=local_wh_url)

        if request and request.initial_issues is not None:
            parsed_issues = [JiraIssue.model_validate(item) for item in request.initial_issues]
            jira_client._issues = {issue.key: issue for issue in parsed_issues}
        elif request and not request.seed_default:
            jira_client._issues = {}

        storage.save_issues(list(jira_client._issues.values()))
        storage.save_board_meta(
            board_id=settings.jira_board_id,
            board_name="Engineering Sprint Board",
            sprint_name="Active Sprint 42",
            jira_url=settings.jira_url or "https://jira.example.com",
            columns=list(DEFAULT_COLUMNS),
        )
        return {"status": "reset", "message": "Test state reset to initial seed"}
    return {"status": "ignored", "message": "Client is not FakeJiraClient"}


@app.post("/api/test/jira/issues", response_model=JiraIssue)
async def seed_jira_issue(
    request: IssueCreateRequest,
    trigger_webhook: bool = Query(default=True),
) -> JiraIssue:
    """Add a task directly to FakeJiraClient, optionally triggering webhooks to the server."""
    if not isinstance(jira_client, FakeJiraClient):
        raise HTTPException(status_code=400, detail="Client is not FakeJiraClient")

    target_cat = request.status_category or StatusCategory.TODO
    target_name = request.status_name or target_cat.value.replace("_", " ").title()

    issue = await jira_client.create_issue(
        summary=request.summary,
        description=request.description,
        issue_type=request.issue_type or IssueType.TASK,
        priority=request.priority or Priority.MEDIUM,
        status_category=target_cat,
        status_name=target_name,
        status_id=request.status_id,
        assignee_name=request.assignee_name,
        assignee_account_id=request.assignee_account_id,
        story_points=request.story_points,
        due_date=request.due_date,
        start_date=request.start_date,
        recreate_after=request.recreate_after,
        board_id=request.board_id or settings.jira_board_id,
        project_key=request.project_key,
        rank=request.rank,
        rank_before_key=request.rank_before_key,
    )

    if trigger_webhook:
        port = int(os.environ.get("PLAYWRIGHT_PORT") or os.environ.get("PORT") or "8001")
        local_wh_url = f"http://127.0.0.1:{port}/api/webhooks/jira"
        await jira_client.dispatch_webhook(
            event="jira:issue_created",
            issue=issue,
            webhook_url=local_wh_url,
        )

    return issue


@app.get("/api/test/jira/issues", response_model=list[JiraIssue])
def get_fake_jira_issues() -> list[JiraIssue]:
    """Retrieve all current issues from the FakeJiraClient test double."""
    if not isinstance(jira_client, FakeJiraClient):
        raise HTTPException(status_code=400, detail="Client is not FakeJiraClient")
    return list(jira_client._issues.values())


@app.get("/api/test/jira/issues/{key}", response_model=JiraIssue)
def get_fake_jira_issue(key: str) -> JiraIssue:
    """Retrieve a specific issue from the FakeJiraClient test double."""
    if not isinstance(jira_client, FakeJiraClient):
        raise HTTPException(status_code=400, detail="Client is not FakeJiraClient")
    issue = jira_client._issues.get(key)
    if not issue:
        raise HTTPException(status_code=404, detail=f"Issue {key} not found in FakeJiraClient")
    return issue


@app.post("/api/test/jira/webhooks/dispatch")
async def dispatch_test_webhook(request: WebhookDispatchRequest) -> dict[str, Any]:
    """Trigger a simulated Jira webhook event from FakeJiraClient to the running server."""
    if not isinstance(jira_client, FakeJiraClient):
        raise HTTPException(status_code=400, detail="Client is not FakeJiraClient")

    issue = jira_client._issues.get(request.issue_key)
    if not issue:
        raise HTTPException(status_code=404, detail=f"Issue {request.issue_key} not found")

    if request.fields:
        update_dict: dict[str, Any] = {}
        if "summary" in request.fields:
            update_dict["summary"] = request.fields["summary"]
        if "status_name" in request.fields or "status_category" in request.fields:
            cat = (
                StatusCategory(request.fields["status_category"])
                if "status_category" in request.fields
                else issue.status.category
            )
            name = request.fields.get("status_name") or issue.status.name
            update_dict["status"] = JiraStatus(id=name, name=name, category=cat)
        issue = issue.model_copy(update=update_dict)
        jira_client._issues[request.issue_key] = issue

    port = int(os.environ.get("PLAYWRIGHT_PORT") or os.environ.get("PORT") or "8001")
    local_wh_url = f"http://127.0.0.1:{port}/api/webhooks/jira"
    results = await jira_client.dispatch_webhook(
        event=request.event,
        issue=issue,
        webhook_url=local_wh_url,
    )
    return {"status": "dispatched", "results": results}


@app.get("/api/test/outbox")
def get_test_outbox() -> list[dict[str, Any]]:
    """Get all pending outbox queue items from SQLite storage."""
    return storage.get_pending_outbox()


@app.post("/api/test/sync-drain")
async def drain_test_outbox() -> dict[str, Any]:
    """Trigger immediate processing of pending sync outbox items."""
    processed = await sync_worker.drain_once()
    return {"status": "drained", "items_processed": processed}


# ---------------------------------------------------------------------------
# WebSocket Endpoint
# ---------------------------------------------------------------------------


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    """WebSocket endpoint for real-time client state updates, catch-up, and heartbeat."""
    current_settings = JiraDashboardSettings.load()
    provider = AuthProvider(current_settings)
    if provider.resolved_mode == AuthMode.GCP_OAUTH:
        try:
            provider.authenticate_request(websocket)
        except Exception as exc:
            logger.warning("Rejecting unauthenticated WebSocket connection: %s", exc)
            await websocket.close(code=1008, reason="Authentication required")
            return

    board_id = websocket.query_params.get("board_id") or settings.jira_board_id
    last_seq_param = websocket.query_params.get("last_seq")
    if last_seq_param is None:
        await websocket.close(code=1008, reason="Missing required query parameter: last_seq")
        return

    try:
        last_seq = int(last_seq_param)
        if last_seq < 0:
            raise ValueError("last_seq must be non-negative")
    except (ValueError, TypeError):
        await websocket.close(
            code=1008,
            reason="Invalid query parameter: last_seq must be a non-negative integer",
        )
        return

    await ws_hub.connect(websocket)
    queue = event_router.subscribe(board_id)

    try:
        # Send initial connection acknowledgment
        logger.info("Sending connected WebSocket event to client on board '%s'", board_id)
        await websocket.send_json(
            {
                "event": "connected",
                "message": "Connected to Home Assistant Jira Dashboard WebSocket Hub",
                "active_clients": len(ws_hub.active_connections),
                "board_id": board_id,
            }
        )

        # Catch-up phase: deliver missed outbox events
        missed_events = storage.get_board_events_since(
            board_id=board_id, since_seq=last_seq, limit=1000
        )
        for ev in missed_events:
            logger.info(
                "Sending catch-up WebSocket event '%s' (seq: %d) on board '%s'",
                ev["event_type"],
                ev["seq"],
                board_id,
            )
            await websocket.send_json(
                {
                    "event": "outbox_delta",
                    "board_id": board_id,
                    "seq": ev["seq"],
                    "type": ev["event_type"],
                    "payload": ev["payload"],
                    "created_at": ev.get("created_at"),
                }
            )

        latest_seq = storage.get_latest_board_seq(board_id)
        logger.info(
            "Sending catchup_complete WebSocket event on board '%s' (synced_seq: %d)",
            board_id,
            latest_seq,
        )
        await websocket.send_json(
            {
                "event": "catchup_complete",
                "board_id": board_id,
                "synced_seq": latest_seq,
            }
        )

        # Concurrently forward router queue events and listen for client incoming text
        async def _forward_router_events() -> None:
            try:
                while True:
                    msg = await queue.get()
                    logger.info(
                        "Sending live WebSocket event '%s' (seq: %d) on board '%s'",
                        msg["type"],
                        msg["seq"],
                        msg["board_id"],
                    )
                    await websocket.send_json(
                        {
                            "event": "outbox_delta",
                            "board_id": msg["board_id"],
                            "seq": msg["seq"],
                            "type": msg["type"],
                            "payload": msg["payload"],
                            "created_at": msg.get("created_at"),
                        }
                    )
            except (WebSocketDisconnect, asyncio.CancelledError):
                pass

        async def _receive_client_messages() -> None:
            try:
                while True:
                    raw_text = await websocket.receive_text()
                    if raw_text == "ping":
                        await websocket.send_text("pong")
                    elif "sync_request" in raw_text:
                        try:
                            issues = await jira_client.get_board_issues(settings.jira_board_id)
                            await websocket.send_json(
                                {
                                    "event": "board_synced",
                                    "board_id": settings.jira_board_id,
                                    "issues": [issue.model_dump() for issue in issues],
                                }
                            )
                        except Exception as exc:
                            logger.error("Failed to sync board for websocket: %s", exc)
            except (WebSocketDisconnect, asyncio.CancelledError):
                pass

        tasks = [
            asyncio.create_task(_receive_client_messages()),
            asyncio.create_task(_forward_router_events()),
        ]

        done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for t in pending:
            t.cancel()
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug("WebSocket connection terminated: %s", exc)
    finally:
        event_router.unsubscribe(board_id, queue)
        ws_hub.disconnect(websocket)


# ---------------------------------------------------------------------------
# Static Asset Serving (Frontend Ingress / Standalone Fallback)
# ---------------------------------------------------------------------------

CANDIDATE_DIST_DIRS = [
    os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../../frontend/dist")),
    os.path.abspath(os.path.join(os.getcwd(), "frontend/dist")),
    "/app/frontend/dist",
]


class SPAStaticFiles(StaticFiles):
    """Static files with a single-page-app fallback to ``index.html`` and fine-grained caching.

    Client-side routes such as ``/task/HOME-123`` have no file on disk; serving
    ``index.html`` for them lets the frontend router handle deep links and reloads.
    Missing static assets (e.g. under ``assets/`` or files with static extensions) are
    NOT fallen back to ``index.html`` so browsers receive genuine 404s rather than HTML
    causing strict MIME check failures.
    Fine-grained ``Cache-Control`` headers ensure HTML and Service Worker scripts are
    revalidated immediately while hashed immutable bundles are cached permanently.
    """

    @staticmethod
    def _is_static_asset_path(path: str) -> bool:
        normalized = path.strip("/").lower()
        if normalized.startswith("assets/"):
            return True
        last_segment = normalized.split("/")[-1]
        if "." in last_segment and not last_segment.startswith("."):
            ext = last_segment.rsplit(".", 1)[-1]
            if ext in {
                "css",
                "js",
                "mjs",
                "map",
                "json",
                "webmanifest",
                "png",
                "jpg",
                "jpeg",
                "gif",
                "svg",
                "ico",
                "webp",
                "avif",
                "woff",
                "woff2",
                "ttf",
                "eot",
                "wasm",
                "txt",
                "xml",
            }:
                return True
        return False

    async def get_response(self, path: str, scope: Any) -> Response:
        served_path = path
        is_asset = self._is_static_asset_path(path)
        try:
            response = await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code != 404 or is_asset:
                raise
            served_path = "index.html"
            response = await super().get_response("index.html", scope)
        if response.status_code == 404 and not is_asset:
            served_path = "index.html"
            response = await super().get_response("index.html", scope)

        # Apply fine-grained Cache-Control headers
        normalized_path = served_path.strip("/").lower()
        if (
            normalized_path in ("", ".", "index.html")
            or normalized_path == "sw.js"
            or normalized_path.startswith("sw.")
        ):
            response.headers["Cache-Control"] = "no-cache, must-revalidate"
        elif normalized_path.startswith("assets/"):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        else:
            response.headers.setdefault("Cache-Control", "public, max-age=86400")

        return response


@app.api_route("/favicon.ico", methods=["GET", "HEAD"], include_in_schema=False)
def serve_favicon_ico() -> Response:
    """Serve the Home Tasks Manager favicon.ico for browsers and MCP clients."""
    return Response(
        content=get_icon_ico_bytes(),
        media_type="image/x-icon",
        headers={"Cache-Control": "public, max-age=86400"},
    )


for candidate in CANDIDATE_DIST_DIRS:
    if os.path.isdir(candidate):
        app.mount("/", SPAStaticFiles(directory=candidate, html=True), name="static")
        break
else:

    @app.api_route("/favicon.svg", methods=["GET", "HEAD"], include_in_schema=False)
    def serve_favicon_svg_fallback() -> Response:
        """Serve the Home Tasks Manager SVG icon when frontend dist is absent."""
        return Response(
            content=get_icon_svg_bytes(),
            media_type="image/svg+xml",
            headers={"Cache-Control": "public, max-age=86400"},
        )

    @app.api_route("/pwa-192x192.png", methods=["GET", "HEAD"], include_in_schema=False)
    def serve_pwa_icon_fallback() -> Response:
        """Serve the Home Tasks Manager PNG icon when frontend dist is absent."""
        return Response(
            content=get_icon_png_bytes(),
            media_type="image/png",
            headers={"Cache-Control": "public, max-age=86400"},
        )
