"""SQLite Persistence Storage and Transactional Outbox Adapter.

Provides crash-resilient local persistence for cached board metadata, issue snapshots,
and an outbox queue for background synchronization with Jira.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

from jira_dashboard.config import resolve_data_dir
from jira_dashboard.domain import (
    BoardColumn,
    IssueType,
    JiraIssue,
    JiraIssueLink,
    JiraStatus,
    JiraUser,
    Priority,
    StatusCategory,
)

CURRENT_SCHEMA_VERSION = 3


class SQLiteStorage:
    """Thread-safe SQLite storage adapter for Home Assistant Jira Dashboard."""

    def __init__(self, db_path: Path | str | None = None) -> None:
        if db_path is None:
            resolved_dir = resolve_data_dir()
            self.db_path = str((resolved_dir / "jira_dashboard.sqlite3").resolve())
        elif str(db_path) == ":memory:":
            self.db_path = ":memory:"
        else:
            target_path = Path(db_path)
            # Resolve relative data directory or path using resolve_data_dir()
            if not target_path.is_absolute():
                resolved_dir = resolve_data_dir()
                if target_path.parts[:1] == ("data",) or target_path.parts[:2] == (".", "data"):
                    self.db_path = str((resolved_dir / target_path.name).resolve())
                else:
                    self.db_path = str((resolved_dir / target_path).resolve())
            else:
                self.db_path = str(target_path.resolve())

        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn: sqlite3.Connection | None = None

    def _get_connection(self) -> sqlite3.Connection:
        if self._conn is None:
            self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
            self._conn.row_factory = sqlite3.Row
            # Enable WAL mode for high concurrency if backed by disk
            if self.db_path != ":memory:":
                self._conn.execute("PRAGMA journal_mode = WAL;")
        return self._conn

    def init_db(self) -> None:
        """Create tables and apply migrations if necessary."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS schema_meta (
                        key TEXT PRIMARY KEY,
                        value TEXT
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS cached_board_meta (
                        board_id TEXT PRIMARY KEY,
                        board_name TEXT NOT NULL,
                        sprint_name TEXT,
                        jira_url TEXT,
                        columns_json TEXT NOT NULL,
                        last_synced_at REAL NOT NULL
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS cached_issues (
                        key TEXT PRIMARY KEY,
                        id TEXT,
                        summary TEXT NOT NULL,
                        description TEXT,
                        issue_type TEXT NOT NULL,
                        priority TEXT NOT NULL,
                        status_id TEXT NOT NULL,
                        status_name TEXT NOT NULL,
                        status_category TEXT NOT NULL,
                        assignee_account_id TEXT,
                        assignee_display_name TEXT,
                        assignee_avatar_url TEXT,
                        story_points REAL,
                        due_date TEXT,
                        start_date TEXT,
                        recreate_after TEXT,
                        rank TEXT,
                        url TEXT,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        raw_json TEXT
                    );
                    """
                )
                # Check for and apply schema migrations
                cur = conn.execute("PRAGMA table_info(cached_issues);")
                existing_cols = {
                    row["name"] if isinstance(row, sqlite3.Row) else row[1]
                    for row in cur.fetchall()
                }
                if "rank" not in existing_cols:
                    conn.execute("ALTER TABLE cached_issues ADD COLUMN rank TEXT;")

                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS sync_outbox (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        client_mutation_id TEXT UNIQUE NOT NULL,
                        action_type TEXT NOT NULL,
                        issue_key TEXT NOT NULL,
                        payload_json TEXT NOT NULL,
                        base_updated_at TEXT,
                        status TEXT NOT NULL DEFAULT 'pending',
                        retry_count INTEGER NOT NULL DEFAULT 0,
                        error_message TEXT,
                        claimed_at REAL,
                        worker_id TEXT,
                        created_issue_key TEXT,
                        created_at REAL NOT NULL,
                        updated_at REAL NOT NULL
                    );
                    """
                )
                cur_outbox = conn.execute("PRAGMA table_info(sync_outbox);")
                outbox_cols = {
                    row["name"] if isinstance(row, sqlite3.Row) else row[1]
                    for row in cur_outbox.fetchall()
                }
                if "claimed_at" not in outbox_cols:
                    conn.execute("ALTER TABLE sync_outbox ADD COLUMN claimed_at REAL;")
                if "worker_id" not in outbox_cols:
                    conn.execute("ALTER TABLE sync_outbox ADD COLUMN worker_id TEXT;")
                if "created_issue_key" not in outbox_cols:
                    conn.execute("ALTER TABLE sync_outbox ADD COLUMN created_issue_key TEXT;")

                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS recurrence_clones (
                        source_key TEXT PRIMARY KEY,
                        cloned_key TEXT,
                        created_at REAL NOT NULL
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS issue_aliases (
                        alias_key TEXT PRIMARY KEY,
                        main_issue_key TEXT NOT NULL,
                        created_at REAL NOT NULL
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE INDEX IF NOT EXISTS idx_issue_aliases_created_at
                    ON issue_aliases(created_at);
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS background_images (
                        content_hash TEXT PRIMARY KEY,
                        file_path TEXT NOT NULL,
                        created_at REAL NOT NULL,
                        last_requested_at REAL NOT NULL,
                        byte_size INTEGER NOT NULL
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS issue_background_links (
                        issue_key TEXT PRIMARY KEY,
                        last_content_hash TEXT NOT NULL,
                        updated_at REAL NOT NULL,
                        FOREIGN KEY(last_content_hash)
                            REFERENCES background_images(content_hash) ON DELETE CASCADE
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS gemini_daily_usage (
                        usage_date TEXT PRIMARY KEY,
                        generation_count INTEGER NOT NULL DEFAULT 0
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS account_types (
                        name_key TEXT PRIMARY KEY,
                        account_type TEXT NOT NULL CHECK (account_type IN ('child'))
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS oauth_codes (
                        code TEXT PRIMARY KEY,
                        email TEXT NOT NULL,
                        client_id TEXT,
                        redirect_uri TEXT,
                        code_challenge TEXT,
                        code_challenge_method TEXT,
                        expires_at REAL NOT NULL
                    );
                    """
                )
                cur_oauth = conn.execute("PRAGMA table_info(oauth_codes);")
                oauth_cols = {
                    row["name"] if isinstance(row, sqlite3.Row) else row[1]
                    for row in cur_oauth.fetchall()
                }
                if "code_challenge" not in oauth_cols:
                    conn.execute("ALTER TABLE oauth_codes ADD COLUMN code_challenge TEXT;")
                if "code_challenge_method" not in oauth_cols:
                    conn.execute("ALTER TABLE oauth_codes ADD COLUMN code_challenge_method TEXT;")

                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS board_streams (
                        board_id TEXT PRIMARY KEY,
                        current_seq INTEGER NOT NULL DEFAULT 0,
                        updated_at TEXT NOT NULL
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS outbox_events (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        board_id TEXT NOT NULL,
                        seq INTEGER NOT NULL,
                        event_type TEXT NOT NULL,
                        payload TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        UNIQUE(board_id, seq)
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE INDEX IF NOT EXISTS idx_outbox_events_board_seq
                    ON outbox_events(board_id, seq);
                    """
                )

                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS oauth_refresh_tokens (
                        token TEXT PRIMARY KEY,
                        email TEXT NOT NULL,
                        client_id TEXT,
                        created_at REAL NOT NULL,
                        expires_at REAL NOT NULL
                    );
                    """
                )
                conn.execute(f"PRAGMA user_version = {CURRENT_SCHEMA_VERSION};")

    def get_schema_version(self) -> int:
        """Retrieve current SQLite schema version."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute("PRAGMA user_version;")
            row = cur.fetchone()
            return int(row[0]) if row else 0

    def clear_all_data(self) -> None:
        """Clear all tables in the SQLite database for a clean test slate."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                for table in [
                    "cached_board_meta",
                    "cached_issues",
                    "sync_outbox",
                    "recurrence_clones",
                    "issue_aliases",
                    "issue_background_links",
                    "background_images",
                    "gemini_daily_usage",
                    "account_types",
                    "board_streams",
                    "outbox_events",
                    "oauth_codes",
                    "oauth_refresh_tokens",
                ]:
                    conn.execute(f"DROP TABLE IF EXISTS {table};")
            self.init_db()

    def clear_board_cache(self) -> None:
        """Clear cached board metadata, issues, sync outbox, aliases, and event streams."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                for table in [
                    "cached_board_meta",
                    "cached_issues",
                    "sync_outbox",
                    "issue_aliases",
                    "board_streams",
                    "outbox_events",
                ]:
                    conn.execute(f"DELETE FROM {table};")

    def rebuild_schema_preserving_outbox(self) -> None:
        """Recreate issue cache tables while preserving pending outbox records."""
        with self._lock:
            conn = self._get_connection()
            # 1. Fetch pending outbox records if table exists
            table_check = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_outbox';"
            ).fetchone()
            if table_check:
                cur = conn.execute(
                    "SELECT client_mutation_id, action_type, issue_key, payload_json, "
                    "base_updated_at, status, retry_count, error_message, created_at, updated_at "
                    "FROM sync_outbox WHERE status = 'pending';"
                )
                pending_rows = cur.fetchall()
            else:
                pending_rows = []

            # 2. Drop and recreate tables
            with conn:
                conn.execute("DROP TABLE IF EXISTS cached_board_meta;")
                conn.execute("DROP TABLE IF EXISTS cached_issues;")
                conn.execute("DROP TABLE IF EXISTS sync_outbox;")
                conn.execute("DROP TABLE IF EXISTS issue_background_links;")
                conn.execute("DROP TABLE IF EXISTS background_images;")
                conn.execute("DROP TABLE IF EXISTS gemini_daily_usage;")

            # 3. Re-init fresh schema
            self.init_db()

            # 4. Restore pending outbox records
            with conn:
                for r in pending_rows:
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO sync_outbox (
                            client_mutation_id, action_type, issue_key, payload_json,
                            base_updated_at, status, retry_count, error_message,
                            created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                        """,
                        (
                            r["client_mutation_id"],
                            r["action_type"],
                            r["issue_key"],
                            r["payload_json"],
                            r["base_updated_at"],
                            r["status"],
                            r["retry_count"],
                            r["error_message"],
                            r["created_at"],
                            r["updated_at"],
                        ),
                    )

    def save_board_meta(
        self,
        board_id: str,
        board_name: str,
        sprint_name: str | None,
        jira_url: str | None,
        columns: list[BoardColumn],
    ) -> None:
        """Persist board metadata and workflow columns."""
        columns_json = json.dumps([c.model_dump() for c in columns])
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute(
                    """
                    INSERT INTO cached_board_meta (
                        board_id, board_name, sprint_name, jira_url, columns_json, last_synced_at
                    ) VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(board_id) DO UPDATE SET
                        board_name = excluded.board_name,
                        sprint_name = excluded.sprint_name,
                        jira_url = excluded.jira_url,
                        columns_json = excluded.columns_json,
                        last_synced_at = excluded.last_synced_at;
                    """,
                    (board_id, board_name, sprint_name, jira_url, columns_json, time.time()),
                )

    def get_board_meta(self, board_id: str) -> dict[str, Any] | None:
        """Retrieve board metadata and workflow columns."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute(
                "SELECT board_id, board_name, sprint_name, jira_url, columns_json, last_synced_at "
                "FROM cached_board_meta WHERE board_id = ?;",
                (board_id,),
            )
            row = cur.fetchone()
            if not row:
                return None
            columns_data = json.loads(row["columns_json"])
            columns = [BoardColumn(**c) for c in columns_data]
            return {
                "board_id": row["board_id"],
                "board_name": row["board_name"],
                "sprint_name": row["sprint_name"],
                "jira_url": row["jira_url"],
                "columns": columns,
                "last_synced_at": row["last_synced_at"],
            }

    def _row_to_issue(self, row: sqlite3.Row) -> JiraIssue:
        assignee = None
        if row["assignee_account_id"] or row["assignee_display_name"]:
            assignee = JiraUser(
                account_id=row["assignee_account_id"] or "usr-1",
                display_name=row["assignee_display_name"] or "Unknown",
                avatar_url=row["assignee_avatar_url"],
            )

        resolved_at: str | None = None
        issue_links: list[JiraIssueLink] = []
        if "raw_json" in row.keys() and row["raw_json"]:
            try:
                raw_data = json.loads(row["raw_json"])
                raw_links = raw_data.get("issue_links") or raw_data.get("issueLinks") or []
                issue_links = [JiraIssueLink.model_validate(link) for link in raw_links]
                raw_resolved = raw_data.get("resolved_at") or raw_data.get("resolvedAt")
                resolved_at = str(raw_resolved) if raw_resolved is not None else None
            except Exception:
                issue_links = []

        return JiraIssue(
            id=row["id"] or row["key"],
            key=row["key"],
            summary=row["summary"],
            description=row["description"],
            url=row["url"],
            issue_type=IssueType(row["issue_type"]),
            priority=Priority(row["priority"]),
            status=JiraStatus(
                id=row["status_id"],
                name=row["status_name"],
                category=StatusCategory(row["status_category"]),
            ),
            assignee=assignee,
            story_points=row["story_points"],
            due_date=row["due_date"],
            start_date=row["start_date"],
            recreate_after=row["recreate_after"],
            rank=row["rank"] if "rank" in row.keys() else None,
            created_at=row["created_at"],
            updated_at=row["updated_at"],
            resolved_at=resolved_at,
            issue_links=issue_links,
        )

    def save_issues(self, issues: list[JiraIssue]) -> None:
        """Batch save or replace issues in cache."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                for issue in issues:
                    self._upsert_issue_unlocked(conn, issue)

    def replace_all_issues(self, issues: list[JiraIssue]) -> None:
        """Atomically replace all cached issues with a fresh issue list."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                pending_keys = {
                    row["issue_key"]
                    for row in conn.execute(
                        "SELECT issue_key FROM sync_outbox "
                        "WHERE status IN ('pending', 'in_progress') "
                        "AND action_type = 'create_issue';"
                    ).fetchall()
                    if row["issue_key"]
                }
                if pending_keys:
                    placeholders = ",".join("?" for _ in pending_keys)
                    conn.execute(
                        f"DELETE FROM cached_issues WHERE key NOT IN ({placeholders});",
                        list(pending_keys),
                    )
                else:
                    conn.execute("DELETE FROM cached_issues;")
                for issue in issues:
                    self._upsert_issue_unlocked(conn, issue)

    def upsert_issue(self, issue: JiraIssue) -> None:
        """Upsert a single issue into the local cache."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                self._upsert_issue_unlocked(conn, issue)

    def _upsert_issue_unlocked(self, conn: sqlite3.Connection, issue: JiraIssue) -> None:
        assignee_id = issue.assignee.account_id if issue.assignee else None
        assignee_name = issue.assignee.display_name if issue.assignee else None
        assignee_avatar = issue.assignee.avatar_url if issue.assignee else None

        conn.execute(
            """
            INSERT INTO cached_issues (
                key, id, summary, description, issue_type, priority,
                status_id, status_name, status_category,
                assignee_account_id, assignee_display_name, assignee_avatar_url,
                story_points, due_date, start_date, recreate_after, rank, url,
                created_at, updated_at, raw_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET
                id = excluded.id,
                summary = excluded.summary,
                description = excluded.description,
                issue_type = excluded.issue_type,
                priority = excluded.priority,
                status_id = excluded.status_id,
                status_name = excluded.status_name,
                status_category = excluded.status_category,
                assignee_account_id = excluded.assignee_account_id,
                assignee_display_name = excluded.assignee_display_name,
                assignee_avatar_url = excluded.assignee_avatar_url,
                story_points = excluded.story_points,
                due_date = excluded.due_date,
                start_date = excluded.start_date,
                recreate_after = excluded.recreate_after,
                rank = excluded.rank,
                url = excluded.url,
                created_at = excluded.created_at,
                updated_at = excluded.updated_at,
                raw_json = excluded.raw_json;
            """,
            (
                issue.key,
                issue.id,
                issue.summary,
                issue.description,
                issue.issue_type.value,
                issue.priority.value,
                issue.status.id,
                issue.status.name,
                issue.status.category.value,
                assignee_id,
                assignee_name,
                assignee_avatar,
                issue.story_points,
                issue.due_date,
                issue.start_date,
                issue.recreate_after,
                issue.rank,
                issue.url,
                issue.created_at or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                issue.updated_at or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                json.dumps(issue.model_dump()),
            ),
        )

    def get_issues(self) -> list[JiraIssue]:
        """Fetch all cached issues."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute(
                """
                SELECT * FROM cached_issues
                ORDER BY CASE WHEN rank IS NOT NULL AND rank != '' THEN 0 ELSE 1 END,
                         rank ASC,
                         updated_at DESC;
                """
            )
            return [self._row_to_issue(r) for r in cur.fetchall()]

    def get_issue(self, key: str) -> JiraIssue | None:
        """Fetch single cached issue by key, transparently resolving aliases if not found."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute("SELECT * FROM cached_issues WHERE key = ?;", (key,))
            row = cur.fetchone()
            if row is not None:
                return self._row_to_issue(row)
            resolved = self.resolve_issue_key(key)
            if resolved != key:
                cur = conn.execute("SELECT * FROM cached_issues WHERE key = ?;", (resolved,))
                row = cur.fetchone()
                if row is not None:
                    return self._row_to_issue(row)
            return None

    def save_issue_alias(self, alias_key: str, main_issue_key: str) -> None:
        """Persist durable alias mapping from a temporary key to its canonical Jira key."""
        if not alias_key or not main_issue_key or alias_key == main_issue_key:
            return
        now = time.time()
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute(
                    """
                    INSERT INTO issue_aliases (alias_key, main_issue_key, created_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(alias_key) DO UPDATE SET
                        main_issue_key = excluded.main_issue_key,
                        created_at = excluded.created_at;
                    """,
                    (alias_key, main_issue_key, now),
                )

    def resolve_issue_key(self, key: str) -> str:
        """Follow issue_aliases up to 5 hops (preventing cycles) to return the canonical key."""
        if not key:
            return key
        with self._lock:
            conn = self._get_connection()
            current = key
            visited = {current}
            for _ in range(5):
                row = conn.execute(
                    "SELECT main_issue_key FROM issue_aliases WHERE alias_key = ?;",
                    (current,),
                ).fetchone()
                if row is None:
                    break
                next_key = str(row["main_issue_key"])
                if not next_key or next_key in visited:
                    break
                visited.add(next_key)
                current = next_key
            return current

    def prune_expired_issue_aliases(self, retention_seconds: int = 7 * 86400) -> int:
        """Delete issue aliases older than retention_seconds and return deleted count."""
        cutoff = time.time() - retention_seconds
        with self._lock:
            conn = self._get_connection()
            with conn:
                cur = conn.execute(
                    "DELETE FROM issue_aliases WHERE created_at < ?;",
                    (cutoff,),
                )
                return int(cur.rowcount or 0)

    def delete_issue(self, key: str) -> None:
        """Delete an issue from the cache (e.g. when replacing TEMP key)."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute("DELETE FROM cached_issues WHERE key = ?;", (key,))

    @staticmethod
    def _row_to_outbox_item(r: sqlite3.Row) -> dict[str, Any]:
        keys = r.keys()
        return {
            "id": r["id"],
            "client_mutation_id": r["client_mutation_id"],
            "action_type": r["action_type"],
            "issue_key": r["issue_key"],
            "payload": json.loads(r["payload_json"]),
            "base_updated_at": r["base_updated_at"],
            "status": r["status"],
            "retry_count": r["retry_count"],
            "error_message": r["error_message"],
            "claimed_at": r["claimed_at"] if "claimed_at" in keys else None,
            "worker_id": r["worker_id"] if "worker_id" in keys else None,
            "created_issue_key": r["created_issue_key"] if "created_issue_key" in keys else None,
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }

    def enqueue_outbox(
        self,
        client_mutation_id: str,
        action_type: str,
        issue_key: str,
        payload: dict[str, Any],
        base_updated_at: str | None = None,
        initial_status: str = "pending",
        worker_id: str | None = None,
    ) -> int:
        """Enqueue an asynchronous mutation into the outbox idempotently by client_mutation_id."""
        now = time.time()
        payload_json = json.dumps(payload)
        claimed_at = now if initial_status == "in_progress" else None
        effective_worker_id = worker_id if initial_status == "in_progress" else None
        with self._lock:
            conn = self._get_connection()
            with conn:
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO sync_outbox (
                        client_mutation_id, action_type, issue_key, payload_json,
                        base_updated_at, status, retry_count, claimed_at, worker_id,
                        created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?);
                    """,
                    (
                        client_mutation_id,
                        action_type,
                        issue_key,
                        payload_json,
                        base_updated_at,
                        initial_status,
                        claimed_at,
                        effective_worker_id,
                        now,
                        now,
                    ),
                )
                if cur.rowcount == 1 and cur.lastrowid is not None:
                    return int(cur.lastrowid)
                existing = conn.execute(
                    "SELECT id FROM sync_outbox WHERE client_mutation_id = ?;",
                    (client_mutation_id,),
                ).fetchone()
                return int(existing["id"])

    def get_pending_outbox(self) -> list[dict[str, Any]]:
        """Retrieve all pending outbox entries ordered FIFO by id."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute(
                "SELECT * FROM sync_outbox WHERE status = 'pending' ORDER BY id ASC;"
            )
            return [self._row_to_outbox_item(r) for r in cur.fetchall()]

    def claim_next_pending_outbox(
        self,
        worker_id: str | None = None,
        lease_seconds: float = 120.0,
    ) -> dict[str, Any] | None:
        """Atomically claim the oldest pending (or safely reclaimable stale) outbox item."""
        now = time.time()
        stale_cutoff = now - lease_seconds
        with self._lock:
            conn = self._get_connection()
            with conn:
                row = conn.execute(
                    """
                    SELECT * FROM sync_outbox o
                    WHERE o.status = 'pending'
                      AND NOT (
                        o.action_type != 'create_issue'
                        AND EXISTS (
                          SELECT 1 FROM sync_outbox c
                          WHERE c.action_type = 'create_issue'
                            AND c.issue_key = o.issue_key
                            AND c.status IN ('pending', 'in_progress')
                        )
                      )
                    ORDER BY o.id ASC
                    LIMIT 1;
                    """
                ).fetchone()
                if row is not None:
                    cur = conn.execute(
                        """
                        UPDATE sync_outbox
                        SET status = 'in_progress',
                            claimed_at = ?,
                            worker_id = ?,
                            updated_at = ?
                        WHERE id = ? AND status = 'pending';
                        """,
                        (now, worker_id, now, row["id"]),
                    )
                    if cur.rowcount == 1:
                        claimed = self._row_to_outbox_item(row)
                        claimed["status"] = "in_progress"
                        claimed["claimed_at"] = now
                        claimed["worker_id"] = worker_id
                        claimed["updated_at"] = now
                        return claimed

                # Reclaim stale in_progress item ONLY when safe (never blindly re-run
                # create_issue before created_issue_key is persisted, and never claim a
                # follow-up item while its parent create_issue is still active).
                stale_row = conn.execute(
                    """
                    SELECT * FROM sync_outbox o
                    WHERE o.status = 'in_progress'
                      AND COALESCE(o.claimed_at, o.updated_at) < ?
                      AND (o.action_type != 'create_issue' OR o.created_issue_key IS NOT NULL)
                      AND NOT (
                        o.action_type != 'create_issue'
                        AND EXISTS (
                          SELECT 1 FROM sync_outbox c
                          WHERE c.action_type = 'create_issue'
                            AND c.issue_key = o.issue_key
                            AND c.status IN ('pending', 'in_progress')
                        )
                      )
                    ORDER BY o.id ASC
                    LIMIT 1;
                    """,
                    (stale_cutoff,),
                ).fetchone()
                if stale_row is not None:
                    cur = conn.execute(
                        """
                        UPDATE sync_outbox
                        SET status = 'in_progress',
                            claimed_at = ?,
                            worker_id = ?,
                            updated_at = ?
                        WHERE id = ?
                          AND status = 'in_progress'
                          AND COALESCE(claimed_at, updated_at) < ?;
                        """,
                        (now, worker_id, now, stale_row["id"], stale_cutoff),
                    )
                    if cur.rowcount == 1:
                        claimed = self._row_to_outbox_item(stale_row)
                        claimed["status"] = "in_progress"
                        claimed["claimed_at"] = now
                        claimed["worker_id"] = worker_id
                        claimed["updated_at"] = now
                        return claimed
                return None

    def get_outbox_item(self, outbox_id: int) -> dict[str, Any] | None:
        """Retrieve a specific outbox item by id."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute("SELECT * FROM sync_outbox WHERE id = ?;", (outbox_id,))
            r = cur.fetchone()
            if not r:
                return None
            return self._row_to_outbox_item(r)

    def get_outbox_by_mutation_id(self, client_mutation_id: str) -> dict[str, Any] | None:
        """Retrieve a specific outbox item by client_mutation_id."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute(
                "SELECT * FROM sync_outbox WHERE client_mutation_id = ?;",
                (client_mutation_id,),
            )
            r = cur.fetchone()
            if not r:
                return None
            return self._row_to_outbox_item(r)

    def clear_outbox(self) -> None:
        """Clear all entries from sync_outbox (primarily for testing resets)."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute("DELETE FROM sync_outbox;")

    def remap_outbox_issue_key(self, old_key: str, new_key: str) -> int:
        """Remap pending non-create outbox items from old_key to new_key."""
        if not old_key or not new_key or old_key == new_key:
            return 0
        now = time.time()
        with self._lock:
            conn = self._get_connection()
            with conn:
                cur = conn.execute(
                    """
                    UPDATE sync_outbox
                    SET issue_key = ?, base_updated_at = NULL, updated_at = ?
                    WHERE status = 'pending' AND issue_key = ? AND action_type != 'create_issue';
                    """,
                    (new_key, now, old_key),
                )
                return int(cur.rowcount or 0)

    def has_active_create_outbox(self, issue_key: str) -> bool:
        """Return True if a pending/in_progress create_issue outbox entry exists for issue_key."""
        if not issue_key:
            return False
        with self._lock:
            conn = self._get_connection()
            row = conn.execute(
                """
                SELECT 1 FROM sync_outbox
                WHERE action_type = 'create_issue'
                  AND issue_key = ?
                  AND status IN ('pending', 'in_progress')
                LIMIT 1;
                """,
                (issue_key,),
            ).fetchone()
            return row is not None

    def update_outbox_status(
        self,
        outbox_id: int,
        status: str,
        error_message: str | None = None,
        increment_retry: bool = False,
        created_issue_key: str | None = None,
    ) -> None:
        """Update outbox item status, optional created_issue_key, and optional error message."""
        now = time.time()
        with self._lock:
            conn = self._get_connection()
            with conn:
                set_clauses = [
                    "status = ?",
                    "error_message = ?",
                    "updated_at = ?",
                ]
                params: list[Any] = [status, error_message, now]
                if increment_retry:
                    set_clauses.append("retry_count = retry_count + 1")
                if created_issue_key is not None:
                    set_clauses.append("created_issue_key = ?")
                    params.append(created_issue_key)
                if status == "pending":
                    set_clauses.append("claimed_at = NULL")
                    set_clauses.append("worker_id = NULL")
                params.append(outbox_id)
                conn.execute(
                    f"UPDATE sync_outbox SET {', '.join(set_clauses)} WHERE id = ?;",
                    params,
                )

    # -------------------------------------------------------------------------
    # Durable Recurrence Clone Guard
    # -------------------------------------------------------------------------

    def claim_recurrence_clone(self, source_key: str) -> bool:
        """Atomically claim recurrence cloning for source_key."""
        now = time.time()
        with self._lock:
            conn = self._get_connection()
            with conn:
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO recurrence_clones (source_key, cloned_key, created_at)
                    VALUES (?, NULL, ?);
                    """,
                    (source_key, now),
                )
                return cur.rowcount == 1

    def record_recurrence_clone(self, source_key: str, cloned_key: str) -> None:
        """Persist the created cloned_key for a claimed recurring source issue."""
        now = time.time()
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute(
                    """
                    INSERT INTO recurrence_clones (source_key, cloned_key, created_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(source_key) DO UPDATE SET cloned_key = excluded.cloned_key;
                    """,
                    (source_key, cloned_key, now),
                )

    def release_recurrence_clone(self, source_key: str) -> None:
        """Release an unrecorded recurrence claim (only when Jira create failed beforehand)."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute(
                    "DELETE FROM recurrence_clones WHERE source_key = ? AND cloned_key IS NULL;",
                    (source_key,),
                )

    # -------------------------------------------------------------------------
    # Board Event Stream & Sequence Control
    # -------------------------------------------------------------------------

    def append_board_event(
        self,
        board_id: str,
        event_type: str,
        payload: dict[str, Any],
    ) -> int:
        """Atomically increment current_seq for board_id and record event in outbox_events."""
        from datetime import datetime, timezone

        now_iso = datetime.now(timezone.utc).isoformat()
        payload_json = json.dumps(payload)
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute(
                    """
                    INSERT INTO board_streams (board_id, current_seq, updated_at)
                    VALUES (?, 1, ?)
                    ON CONFLICT(board_id) DO UPDATE SET
                        current_seq = current_seq + 1,
                        updated_at = excluded.updated_at;
                    """,
                    (board_id, now_iso),
                )
                cur = conn.execute(
                    "SELECT current_seq FROM board_streams WHERE board_id = ?;",
                    (board_id,),
                )
                row = cur.fetchone()
                new_seq = int(row["current_seq"] if isinstance(row, sqlite3.Row) else row[0])

                conn.execute(
                    """
                    INSERT INTO outbox_events (board_id, seq, event_type, payload, created_at)
                    VALUES (?, ?, ?, ?, ?);
                    """,
                    (board_id, new_seq, event_type, payload_json, now_iso),
                )
                return new_seq

    def get_board_events_since(
        self,
        board_id: str,
        since_seq: int,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        """Return board events strictly newer than since_seq ordered by seq ASC."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute(
                """
                SELECT seq, event_type, payload, created_at
                FROM outbox_events
                WHERE board_id = ? AND seq > ?
                ORDER BY seq ASC
                LIMIT ?;
                """,
                (board_id, since_seq, limit),
            )
            rows = cur.fetchall()
            events = []
            for r in rows:
                raw_payload = r["payload"] if isinstance(r, sqlite3.Row) else r[2]
                events.append(
                    {
                        "seq": int(r["seq"] if isinstance(r, sqlite3.Row) else r[0]),
                        "event_type": r["event_type"] if isinstance(r, sqlite3.Row) else r[1],
                        "payload": json.loads(raw_payload)
                        if isinstance(raw_payload, str)
                        else raw_payload,
                        "created_at": r["created_at"] if isinstance(r, sqlite3.Row) else r[3],
                    }
                )
            return events

    def get_latest_board_seq(self, board_id: str) -> int:
        """Return current sequence number for board_id (or 0 if none exist)."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute(
                "SELECT current_seq FROM board_streams WHERE board_id = ?;",
                (board_id,),
            )
            row = cur.fetchone()
            if not row:
                return 0
            return int(row["current_seq"] if isinstance(row, sqlite3.Row) else row[0])

    def get_background_image(self, content_hash: str) -> dict[str, Any] | None:
        """Retrieve background image metadata by content hash."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute(
                """
                SELECT content_hash, file_path, created_at, last_requested_at, byte_size
                FROM background_images
                WHERE content_hash = ?;
                """,
                (content_hash,),
            )
            row = cur.fetchone()
            if not row:
                return None
            return {
                "content_hash": row["content_hash"],
                "file_path": row["file_path"],
                "created_at": row["created_at"],
                "last_requested_at": row["last_requested_at"],
                "byte_size": row["byte_size"],
            }

    def save_background_image(
        self,
        content_hash: str,
        file_path: str,
        byte_size: int,
        issue_key: str | None = None,
    ) -> None:
        """Store or update background image metadata, optionally linking to an issue key."""
        now = time.time()
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute(
                    """
                    INSERT INTO background_images (
                        content_hash, file_path, created_at, last_requested_at, byte_size
                    )
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(content_hash) DO UPDATE SET
                        file_path = excluded.file_path,
                        last_requested_at = excluded.last_requested_at,
                        byte_size = excluded.byte_size;
                    """,
                    (content_hash, file_path, now, now, byte_size),
                )
                if issue_key:
                    conn.execute(
                        """
                        INSERT INTO issue_background_links (
                            issue_key, last_content_hash, updated_at
                        )
                        VALUES (?, ?, ?)
                        ON CONFLICT(issue_key) DO UPDATE SET
                            last_content_hash = excluded.last_content_hash,
                            updated_at = excluded.updated_at;
                        """,
                        (issue_key, content_hash, now),
                    )

    def touch_background_image(self, content_hash: str) -> None:
        """Update last_requested_at timestamp for a background image."""
        now = time.time()
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute(
                    """
                    UPDATE background_images
                    SET last_requested_at = ?
                    WHERE content_hash = ?;
                    """,
                    (now, content_hash),
                )

    def get_issue_last_background_hash(self, issue_key: str) -> str | None:
        """Get the most recent background image content hash associated with an issue."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute(
                """
                SELECT last_content_hash
                FROM issue_background_links
                WHERE issue_key = ?;
                """,
                (issue_key,),
            )
            row = cur.fetchone()
            if row is not None:
                return row["last_content_hash"]
            resolved = self.resolve_issue_key(issue_key)
            if resolved != issue_key:
                cur = conn.execute(
                    """
                    SELECT last_content_hash
                    FROM issue_background_links
                    WHERE issue_key = ?;
                    """,
                    (resolved,),
                )
                row = cur.fetchone()
                if row is not None:
                    return row["last_content_hash"]
            return None

    def get_daily_generation_count(self, date_str: str) -> int:
        """Get the number of images generated for a given calendar date ('YYYY-MM-DD')."""
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute(
                """
                SELECT generation_count
                FROM gemini_daily_usage
                WHERE usage_date = ?;
                """,
                (date_str,),
            )
            row = cur.fetchone()
            return int(row["generation_count"]) if row else 0

    def increment_daily_generation_count(self, date_str: str) -> int:
        """Increment and return the generation count for a given calendar date."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute(
                    """
                    INSERT INTO gemini_daily_usage (usage_date, generation_count)
                    VALUES (?, 1)
                    ON CONFLICT(usage_date) DO UPDATE SET
                        generation_count = generation_count + 1;
                    """,
                    (date_str,),
                )
                cur = conn.execute(
                    "SELECT generation_count FROM gemini_daily_usage WHERE usage_date = ?;",
                    (date_str,),
                )
                row = cur.fetchone()
                return int(row["generation_count"]) if row else 1

    @staticmethod
    def _account_name_key(display_name: str) -> str:
        return display_name.strip().lower()

    def get_account_types(self) -> dict[str, str]:
        """Return shared account types keyed by lower-cased display name.

        Only non-default ('child') accounts are stored; everyone else is a parent.
        """
        with self._lock:
            conn = self._get_connection()
            cur = conn.execute("SELECT name_key, account_type FROM account_types;")
            return {row["name_key"]: row["account_type"] for row in cur.fetchall()}

    def set_account_type(self, display_name: str, account_type: str) -> dict[str, str]:
        """Set an account to 'child' or 'parent' (parent removes the stored row).

        Returns the full updated mapping.
        """
        if account_type not in ("child", "parent"):
            raise ValueError(f"Invalid account type: {account_type!r}")
        key = self._account_name_key(display_name)
        if not key:
            raise ValueError("display_name must not be empty")
        with self._lock:
            conn = self._get_connection()
            with conn:
                if account_type == "child":
                    conn.execute(
                        "INSERT OR REPLACE INTO account_types (name_key, account_type) "
                        "VALUES (?, 'child');",
                        (key,),
                    )
                else:
                    conn.execute("DELETE FROM account_types WHERE name_key = ?;", (key,))
        return self.get_account_types()

    def clear_account_types(self) -> None:
        """Remove all stored account types (used by test resets)."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute("DELETE FROM account_types;")

    def prune_expired_background_images(self, retention_seconds: int) -> list[str]:
        """Prune background images unrequested for longer than retention_seconds.

        Returns list of unlinked file paths to be removed from disk.
        """
        threshold = time.time() - retention_seconds
        with self._lock:
            conn = self._get_connection()
            with conn:
                cur = conn.execute(
                    """
                    SELECT content_hash, file_path
                    FROM background_images
                    WHERE last_requested_at < ?;
                    """,
                    (threshold,),
                )
                expired = cur.fetchall()
                if not expired:
                    return []

                expired_hashes = [row["content_hash"] for row in expired]
                file_paths = [row["file_path"] for row in expired]

                placeholders = ",".join("?" for _ in expired_hashes)
                conn.execute(
                    f"DELETE FROM issue_background_links "
                    f"WHERE last_content_hash IN ({placeholders});",
                    expired_hashes,
                )
                conn.execute(
                    f"DELETE FROM background_images WHERE content_hash IN ({placeholders});",
                    expired_hashes,
                )
                return file_paths

    def save_oauth_code(
        self,
        code: str,
        email: str,
        client_id: str = "",
        redirect_uri: str = "",
        code_challenge: str = "",
        code_challenge_method: str = "",
        ttl_seconds: int = 300,
    ) -> None:
        """Store an ephemeral OAuth 2.0 authorization code (with optional PKCE challenge)."""
        with self._lock:
            conn = self._get_connection()
            expires_at = time.time() + ttl_seconds
            with conn:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO oauth_codes (
                        code, email, client_id, redirect_uri,
                        code_challenge, code_challenge_method, expires_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?);
                    """,
                    (
                        code,
                        email,
                        client_id,
                        redirect_uri,
                        code_challenge,
                        code_challenge_method,
                        expires_at,
                    ),
                )

    def consume_oauth_code(self, code: str) -> dict[str, Any] | None:
        """Consume and delete an OAuth 2.0 authorization code if valid and not expired."""
        with self._lock:
            conn = self._get_connection()
            now = time.time()
            with conn:
                # Purge expired codes
                conn.execute("DELETE FROM oauth_codes WHERE expires_at < ?;", (now,))
                cur = conn.execute(
                    """
                    SELECT code, email, client_id, redirect_uri,
                           code_challenge, code_challenge_method, expires_at
                    FROM oauth_codes
                    WHERE code = ? AND expires_at >= ?;
                    """,
                    (code, now),
                )
                row = cur.fetchone()
                if not row:
                    return None
                result = {
                    "code": str(row["code"]),
                    "email": str(row["email"]),
                    "client_id": str(row["client_id"] or ""),
                    "redirect_uri": str(row["redirect_uri"] or ""),
                    "code_challenge": str(row["code_challenge"] or ""),
                    "code_challenge_method": str(row["code_challenge_method"] or ""),
                    "expires_at": float(row["expires_at"]),
                }
                conn.execute("DELETE FROM oauth_codes WHERE code = ?;", (code,))
                return result

    def save_refresh_token(
        self,
        token: str,
        email: str,
        client_id: str = "",
        ttl_seconds: int = 86400 * 30,
    ) -> None:
        """Store an OAuth 2.0 refresh token."""
        with self._lock:
            conn = self._get_connection()
            now = time.time()
            expires_at = now + ttl_seconds
            with conn:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO oauth_refresh_tokens (
                        token, email, client_id, created_at, expires_at
                    ) VALUES (?, ?, ?, ?, ?);
                    """,
                    (token, email, client_id, now, expires_at),
                )

    def get_refresh_token(self, token: str) -> dict[str, Any] | None:
        """Retrieve an OAuth 2.0 refresh token if valid and not expired."""
        with self._lock:
            conn = self._get_connection()
            now = time.time()
            with conn:
                conn.execute("DELETE FROM oauth_refresh_tokens WHERE expires_at < ?;", (now,))
                cur = conn.execute(
                    """
                    SELECT token, email, client_id, created_at, expires_at
                    FROM oauth_refresh_tokens
                    WHERE token = ? AND expires_at >= ?;
                    """,
                    (token, now),
                )
                row = cur.fetchone()
                if not row:
                    return None
                return {
                    "token": str(row["token"]),
                    "email": str(row["email"]),
                    "client_id": str(row["client_id"] or ""),
                    "created_at": float(row["created_at"]),
                    "expires_at": float(row["expires_at"]),
                }

    def revoke_refresh_token(self, token: str) -> None:
        """Revoke and delete an OAuth 2.0 refresh token."""
        with self._lock:
            conn = self._get_connection()
            with conn:
                conn.execute("DELETE FROM oauth_refresh_tokens WHERE token = ?;", (token,))

    def close(self) -> None:
        """Close SQLite database connection."""
        with self._lock:
            if self._conn is not None:
                self._conn.close()
                self._conn = None
