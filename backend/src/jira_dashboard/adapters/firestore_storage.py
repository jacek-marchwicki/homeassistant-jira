"""Cloud Firestore storage adapter for Jira Dashboard.

Implements StorageProtocol using Google Cloud Firestore Native Mode, providing
multi-instance concurrency and scale-to-zero persistence on GCP Cloud Run.
"""

from __future__ import annotations

import hashlib
import logging
import threading
import time
from typing import Any

from jira_dashboard.domain.models import BoardColumn, JiraIssue, is_temp_issue_key

logger = logging.getLogger(__name__)


class FirestoreStorage:
    """Stores Jira Dashboard state in Google Cloud Firestore."""

    def __init__(
        self,
        project_id: str | None = None,
        database_id: str = "(default)",
        client: Any = None,
    ) -> None:
        self.project_id = project_id
        self.database_id = database_id
        self._client = client
        self._lock = threading.Lock()

    @property
    def client(self) -> Any:
        if self._client is None:
            from google.cloud import firestore

            self._client = firestore.Client(
                project=self.project_id,
                database=self.database_id,
            )
        return self._client

    def init_db(self) -> None:
        """Initialize Firestore connections (collections are lazily provisioned)."""
        pass

    def close(self) -> None:
        """Close Firestore client resources."""
        if self._client is not None and hasattr(self._client, "close"):
            try:
                self._client.close()
            except Exception as exc:
                logger.debug("Error closing Firestore client: %s", exc)

    def get_schema_version(self) -> int:
        """Schema version identifier (aligned with current SQLite schema)."""
        return 7

    def clear_all_data(self) -> None:
        """Clear outbox, recurrence clone, issue alias, and account type records."""
        self.clear_outbox()
        self.clear_account_types()
        col = self.client.collection("recurrence_clones")
        for doc in col.stream():
            col.document(doc.id).delete()
        alias_col = self.client.collection("issue_aliases")
        for doc in alias_col.stream():
            alias_col.document(doc.id).delete()

    def clear_board_cache(self) -> None:
        """Clear cached board metadata, issues, sync outbox, aliases, and event streams."""
        self.clear_outbox()
        for col_name in ("board_meta", "issues", "issue_aliases", "board_streams"):
            col = self.client.collection(col_name)
            for doc in col.stream():
                doc_ref = col.document(doc.id)
                if col_name == "board_streams" and hasattr(doc_ref, "collection"):
                    events_col = doc_ref.collection("events")
                    for ev in events_col.stream():
                        events_col.document(ev.id).delete()
                doc_ref.delete()

    # -------------------------------------------------------------------------
    # Board Metadata
    # -------------------------------------------------------------------------

    def save_board_meta(
        self,
        board_id: str,
        board_name: str,
        sprint_name: str | None,
        jira_url: str | None,
        columns: list[BoardColumn],
    ) -> None:
        doc_ref = self.client.collection("board_meta").document(board_id)
        doc_ref.set(
            {
                "board_id": board_id,
                "board_name": board_name,
                "sprint_name": sprint_name,
                "jira_url": jira_url,
                "columns": [c.model_dump(mode="json") for c in columns],
                "updated_at": time.time(),
            }
        )

    def get_board_meta(self, board_id: str) -> dict[str, Any] | None:
        doc = self.client.collection("board_meta").document(board_id).get()
        if not doc.exists:
            return None
        data = doc.to_dict() or {}
        raw_cols = data.get("columns", [])
        columns = [BoardColumn.model_validate(c) if isinstance(c, dict) else c for c in raw_cols]
        return {
            "board_id": data.get("board_id", board_id),
            "board_name": data.get("board_name", ""),
            "sprint_name": data.get("sprint_name"),
            "jira_url": data.get("jira_url"),
            "columns": columns,
            "last_synced_at": data.get("updated_at"),
        }

    # -------------------------------------------------------------------------
    # Issues
    # -------------------------------------------------------------------------

    def save_issues(self, issues: list[JiraIssue]) -> None:
        if not issues:
            return
        col = self.client.collection("issues")
        if hasattr(self.client, "batch") and len(issues) > 1:
            for idx in range(0, len(issues), 450):
                batch = self.client.batch()
                for issue in issues[idx : idx + 450]:
                    batch.set(col.document(issue.key), issue.model_dump(mode="json"))
                batch.commit()
            return
        for issue in issues:
            col.document(issue.key).set(issue.model_dump(mode="json"))

    def get_issues(self) -> list[JiraIssue]:
        col = self.client.collection("issues")
        issues: list[JiraIssue] = []
        for doc in col.stream():
            data = doc.to_dict()
            if data:
                issues.append(JiraIssue.model_validate(data))
        return issues

    def get_issue(self, key: str) -> JiraIssue | None:
        doc = self.client.collection("issues").document(key).get()
        if doc.exists:
            data = doc.to_dict()
            return JiraIssue.model_validate(data) if data else None
        resolved = self.resolve_issue_key(key)
        if resolved != key:
            resolved_doc = self.client.collection("issues").document(resolved).get()
            if resolved_doc.exists:
                data = resolved_doc.to_dict()
                return JiraIssue.model_validate(data) if data else None
        return None

    # -------------------------------------------------------------------------
    # Issue Key Aliases
    # -------------------------------------------------------------------------

    def save_issue_alias(self, alias_key: str, main_issue_key: str) -> None:
        if not alias_key or not main_issue_key or alias_key == main_issue_key:
            return
        self.client.collection("issue_aliases").document(alias_key).set(
            {
                "alias_key": alias_key,
                "main_issue_key": main_issue_key,
                "created_at": time.time(),
            }
        )

    def resolve_issue_key(self, key: str) -> str:
        if not key:
            return key
        col = self.client.collection("issue_aliases")
        current = key
        visited = {current}
        for _ in range(5):
            snap = col.document(current).get()
            if not snap.exists:
                break
            data = snap.to_dict() or {}
            next_key = str(data.get("main_issue_key") or "")
            if not next_key or next_key in visited:
                break
            visited.add(next_key)
            current = next_key
        return current

    def prune_expired_issue_aliases(self, retention_seconds: int = 7 * 86400) -> int:
        cutoff = time.time() - retention_seconds
        col = self.client.collection("issue_aliases")
        deleted = 0
        for doc in col.where("created_at", "<", cutoff).stream():
            col.document(doc.id).delete()
            deleted += 1
        return deleted

    def upsert_issue(self, issue: JiraIssue) -> None:
        self.client.collection("issues").document(issue.key).set(issue.model_dump(mode="json"))

    def delete_issue(self, key: str) -> None:
        self.client.collection("issues").document(key).delete()

    def replace_all_issues(self, issues: list[JiraIssue]) -> None:
        with self._lock:
            outbox_col = self.client.collection("outbox")
            protected_pending_keys: set[str] = set()
            for status_val in ("pending", "in_progress"):
                for doc in outbox_col.where("status", "==", status_val).stream():
                    data = doc.to_dict() or {}
                    if data.get("action_type") == "create_issue" and data.get("issue_key"):
                        protected_pending_keys.add(str(data["issue_key"]))

            col = self.client.collection("issues")
            existing_docs: dict[str, dict[str, Any]] = {
                doc.id: (doc.to_dict() or {}) for doc in col.stream()
            }
            incoming_docs: dict[str, dict[str, Any]] = {
                issue.key: issue.model_dump(mode="json") for issue in issues
            }

            keys_to_delete = [
                key
                for key in existing_docs
                if key not in incoming_docs and key not in protected_pending_keys
            ]
            items_to_upsert = [
                (key, data) for key, data in incoming_docs.items() if existing_docs.get(key) != data
            ]

            if not keys_to_delete and not items_to_upsert:
                return

            if hasattr(self.client, "batch"):
                ops: list[tuple[str, str, dict[str, Any] | None]] = [
                    ("delete", key, None) for key in keys_to_delete
                ] + [("set", key, data) for key, data in items_to_upsert]
                for idx in range(0, len(ops), 450):
                    batch = self.client.batch()
                    for op_type, key, data in ops[idx : idx + 450]:
                        doc_ref = col.document(key)
                        if op_type == "delete":
                            batch.delete(doc_ref)
                        else:
                            batch.set(doc_ref, data)
                    batch.commit()
            else:
                for key in keys_to_delete:
                    col.document(key).delete()
                for key, data in items_to_upsert:
                    col.document(key).set(data)

    # -------------------------------------------------------------------------
    # Offline Outbox
    # -------------------------------------------------------------------------

    @staticmethod
    def _mutation_doc_id(client_mutation_id: str) -> str:
        """Encode client_mutation_id into a Firestore-safe document ID via SHA-256."""
        return hashlib.sha256(client_mutation_id.encode("utf-8")).hexdigest()

    @staticmethod
    def _is_reclaimable_stale_outbox(data: dict[str, Any], stale_cutoff: float) -> bool:
        if data.get("status") != "in_progress":
            return False
        claimed_at = data.get("claimed_at")
        if claimed_at is None:
            claimed_at = data.get("updated_at") or data.get("created_at") or 0
        if float(claimed_at) >= stale_cutoff:
            return False
        if data.get("action_type") == "create_issue" and not data.get("created_issue_key"):
            return False
        return True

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
        now = time.time()
        claimed_at = now if initial_status == "in_progress" else None
        effective_worker_id = worker_id if initial_status == "in_progress" else None
        mut_doc_id = self._mutation_doc_id(client_mutation_id)
        mut_ref = self.client.collection("outbox_mutations").document(mut_doc_id)
        meta_ref = self.client.collection("outbox_meta").document("counter")
        outbox_col = self.client.collection("outbox")

        if hasattr(self.client, "transaction"):
            from google.cloud import firestore

            tx = self.client.transaction()

            @firestore.transactional
            def _enqueue_in_tx(transaction: Any) -> int:
                mut_snap = mut_ref.get(transaction=transaction)
                if mut_snap.exists:
                    existing_id = (mut_snap.to_dict() or {}).get("outbox_id")
                    if existing_id is not None:
                        return int(existing_id)

                meta_doc = meta_ref.get(transaction=transaction)
                last_id = (meta_doc.to_dict() or {}).get("last_id", 0) if meta_doc.exists else 0
                new_id = int(last_id) + 1
                item = {
                    "id": new_id,
                    "client_mutation_id": client_mutation_id,
                    "action_type": action_type,
                    "issue_key": issue_key,
                    "payload": payload,
                    "base_updated_at": base_updated_at,
                    "status": initial_status,
                    "error_message": None,
                    "retry_count": 0,
                    "claimed_at": claimed_at,
                    "worker_id": effective_worker_id,
                    "created_issue_key": None,
                    "created_at": now,
                    "updated_at": now,
                }
                transaction.set(meta_ref, {"last_id": new_id})
                transaction.set(outbox_col.document(str(new_id)), item)
                transaction.set(
                    mut_ref,
                    {
                        "outbox_id": new_id,
                        "client_mutation_id": client_mutation_id,
                        "created_at": now,
                    },
                )
                return new_id

            return int(_enqueue_in_tx(tx))

        with self._lock:
            mut_snap = mut_ref.get()
            if mut_snap.exists:
                existing_id = (mut_snap.to_dict() or {}).get("outbox_id")
                if existing_id is not None:
                    return int(existing_id)

            meta_doc = meta_ref.get()
            last_id = (meta_doc.to_dict() or {}).get("last_id", 0) if meta_doc.exists else 0
            new_id = int(last_id) + 1
            meta_ref.set({"last_id": new_id})

            item = {
                "id": new_id,
                "client_mutation_id": client_mutation_id,
                "action_type": action_type,
                "issue_key": issue_key,
                "payload": payload,
                "base_updated_at": base_updated_at,
                "status": initial_status,
                "error_message": None,
                "retry_count": 0,
                "claimed_at": claimed_at,
                "worker_id": effective_worker_id,
                "created_issue_key": None,
                "created_at": now,
                "updated_at": now,
            }
            outbox_col.document(str(new_id)).set(item)
            mut_ref.set(
                {
                    "outbox_id": new_id,
                    "client_mutation_id": client_mutation_id,
                    "created_at": now,
                }
            )
            return new_id

    def get_pending_outbox(self) -> list[dict[str, Any]]:
        col = self.client.collection("outbox")
        pending: list[dict[str, Any]] = []
        for doc in col.where("status", "==", "pending").stream():
            data = doc.to_dict()
            if data:
                data["id"] = int(data.get("id", doc.id))
                pending.append(data)
        pending.sort(key=lambda x: x["id"])
        return pending

    def claim_next_pending_outbox(
        self,
        worker_id: str | None = None,
        lease_seconds: float = 120.0,
    ) -> dict[str, Any] | None:
        now = time.time()
        stale_cutoff = now - lease_seconds
        col = self.client.collection("outbox")

        pending_raw: list[dict[str, Any]] = []
        active_create_keys: set[str] = set()
        needs_in_progress_create_check = False
        for doc in col.where("status", "==", "pending").stream():
            data = doc.to_dict()
            if data:
                data["id"] = int(data.get("id", doc.id))
                pending_raw.append(data)
                if data.get("action_type") == "create_issue" and data.get("issue_key"):
                    active_create_keys.add(str(data["issue_key"]))
                elif data.get("action_type") != "create_issue" and is_temp_issue_key(
                    data.get("issue_key")
                ):
                    needs_in_progress_create_check = True

        in_progress_raw: list[dict[str, Any]] | None = None

        def _load_in_progress() -> list[dict[str, Any]]:
            nonlocal in_progress_raw
            if in_progress_raw is None:
                loaded: list[dict[str, Any]] = []
                for doc in col.where("status", "==", "in_progress").stream():
                    data = doc.to_dict()
                    if data:
                        data["id"] = int(data.get("id", doc.id))
                        loaded.append(data)
                        if data.get("action_type") == "create_issue" and data.get("issue_key"):
                            active_create_keys.add(str(data["issue_key"]))
                in_progress_raw = loaded
            return in_progress_raw

        if needs_in_progress_create_check:
            _load_in_progress()

        candidates = [
            d
            for d in pending_raw
            if not (
                d.get("action_type") != "create_issue"
                and str(d.get("issue_key") or "") in active_create_keys
            )
        ]
        candidates.sort(key=lambda x: x["id"])

        stale_candidates: list[dict[str, Any]] = []
        if not candidates:
            for data in _load_in_progress():
                if self._is_reclaimable_stale_outbox(data, stale_cutoff) and not (
                    data.get("action_type") != "create_issue"
                    and str(data.get("issue_key") or "") in active_create_keys
                ):
                    stale_candidates.append(data)
            stale_candidates.sort(key=lambda x: x["id"])

        ordered = candidates + stale_candidates
        for cand in ordered:
            doc_ref = col.document(str(cand["id"]))
            if hasattr(self.client, "transaction"):
                from google.cloud import firestore

                tx = self.client.transaction()

                @firestore.transactional
                def _claim_in_tx(transaction: Any, ref: Any = doc_ref) -> dict[str, Any] | None:
                    snap = ref.get(transaction=transaction)
                    if not snap.exists:
                        return None
                    cur = snap.to_dict() or {}
                    eligible = cur.get("status") == "pending" or self._is_reclaimable_stale_outbox(
                        cur, stale_cutoff
                    )
                    if not eligible:
                        return None
                    updates = {
                        "status": "in_progress",
                        "claimed_at": now,
                        "worker_id": worker_id,
                        "updated_at": now,
                    }
                    transaction.set(ref, updates, merge=True)
                    cur.update(updates)
                    cur["id"] = int(cur.get("id", ref.id))
                    return cur

                claimed = _claim_in_tx(tx)
                if claimed is not None:
                    return claimed
            else:
                with self._lock:
                    snap = doc_ref.get()
                    if not snap.exists:
                        continue
                    cur = snap.to_dict() or {}
                    eligible = cur.get("status") == "pending" or self._is_reclaimable_stale_outbox(
                        cur, stale_cutoff
                    )
                    if not eligible:
                        continue
                    updates = {
                        "status": "in_progress",
                        "claimed_at": now,
                        "worker_id": worker_id,
                        "updated_at": now,
                    }
                    doc_ref.set(updates, merge=True)
                    cur.update(updates)
                    cur["id"] = int(cur.get("id", doc_ref.id))
                    return cur
        return None

    def update_outbox_status(
        self,
        outbox_id: int,
        status: str,
        error_message: str | None = None,
        increment_retry: bool = False,
        created_issue_key: str | None = None,
    ) -> None:
        doc_ref = self.client.collection("outbox").document(str(outbox_id))
        doc = doc_ref.get()
        if not doc.exists:
            return
        data = doc.to_dict() or {}
        updates: dict[str, Any] = {
            "status": status,
            "error_message": error_message,
            "updated_at": time.time(),
        }
        if increment_retry:
            updates["retry_count"] = (data.get("retry_count") or 0) + 1
        if created_issue_key is not None:
            updates["created_issue_key"] = created_issue_key
        if status == "pending":
            updates["claimed_at"] = None
            updates["worker_id"] = None
        doc_ref.set(updates, merge=True)

    def get_outbox_item(self, outbox_id: int) -> dict[str, Any] | None:
        doc = self.client.collection("outbox").document(str(outbox_id)).get()
        if not doc.exists:
            return None
        data = doc.to_dict()
        if data:
            data["id"] = int(data.get("id", outbox_id))
        return data

    def get_outbox_by_mutation_id(self, client_mutation_id: str) -> dict[str, Any] | None:
        mut_doc_id = self._mutation_doc_id(client_mutation_id)
        mut_snap = self.client.collection("outbox_mutations").document(mut_doc_id).get()
        if mut_snap.exists:
            outbox_id = (mut_snap.to_dict() or {}).get("outbox_id")
            if outbox_id is not None:
                return self.get_outbox_item(int(outbox_id))

        col = self.client.collection("outbox")
        for doc in col.where("client_mutation_id", "==", client_mutation_id).stream():
            data = doc.to_dict()
            if data:
                data["id"] = int(data.get("id", doc.id))
                return data
        return None

    def clear_outbox(self) -> None:
        with self._lock:
            col = self.client.collection("outbox")
            for doc in col.stream():
                col.document(doc.id).delete()
            mut_col = self.client.collection("outbox_mutations")
            for doc in mut_col.stream():
                mut_col.document(doc.id).delete()

    def remap_outbox_issue_key(self, old_key: str, new_key: str) -> int:
        if not old_key or not new_key or old_key == new_key:
            return 0
        now = time.time()
        with self._lock:
            col = self.client.collection("outbox")
            count = 0
            for doc in col.where("status", "==", "pending").stream():
                data = doc.to_dict() or {}
                if data.get("issue_key") == old_key and data.get("action_type") != "create_issue":
                    col.document(doc.id).set(
                        {
                            "issue_key": new_key,
                            "base_updated_at": None,
                            "updated_at": now,
                        },
                        merge=True,
                    )
                    count += 1
            return count

    def has_active_create_outbox(self, issue_key: str) -> bool:
        if not issue_key:
            return False
        col = self.client.collection("outbox")
        for status_val in ("pending", "in_progress"):
            for doc in col.where("status", "==", status_val).stream():
                data = doc.to_dict() or {}
                if data.get("action_type") == "create_issue" and data.get("issue_key") == issue_key:
                    return True
        return False

    # -------------------------------------------------------------------------
    # Durable Recurrence Clone Guard
    # -------------------------------------------------------------------------

    def claim_recurrence_clone(self, source_key: str) -> bool:
        doc_ref = self.client.collection("recurrence_clones").document(source_key)
        record = {
            "source_key": source_key,
            "cloned_key": None,
            "created_at": time.time(),
        }
        if hasattr(doc_ref, "create"):
            try:
                doc_ref.create(record)
                return True
            except Exception as exc:
                if type(exc).__name__ == "AlreadyExists" or "already exists" in str(exc).lower():
                    return False
                raise
        with self._lock:
            if doc_ref.get().exists:
                return False
            doc_ref.set(record)
            return True

    def record_recurrence_clone(self, source_key: str, cloned_key: str) -> None:
        doc_ref = self.client.collection("recurrence_clones").document(source_key)
        doc_ref.set(
            {
                "source_key": source_key,
                "cloned_key": cloned_key,
                "updated_at": time.time(),
            },
            merge=True,
        )

    def release_recurrence_clone(self, source_key: str) -> None:
        with self._lock:
            doc_ref = self.client.collection("recurrence_clones").document(source_key)
            snap = doc_ref.get()
            if snap.exists and not (snap.to_dict() or {}).get("cloned_key"):
                doc_ref.delete()

    # -------------------------------------------------------------------------
    # Board Event Stream & Sequence Control
    # -------------------------------------------------------------------------

    def append_board_event(
        self,
        board_id: str,
        event_type: str,
        payload: dict[str, Any],
    ) -> int:
        from datetime import datetime, timezone

        now_iso = datetime.now(timezone.utc).isoformat()
        stream_ref = self.client.collection("board_streams").document(board_id)

        if hasattr(self.client, "transaction"):
            from google.cloud import firestore

            tx = self.client.transaction()

            @firestore.transactional
            def _append_in_tx(transaction: Any) -> int:
                stream_doc = stream_ref.get(transaction=transaction)
                current_seq = (
                    int((stream_doc.to_dict() or {}).get("current_seq", 0))
                    if stream_doc.exists
                    else 0
                )
                new_seq = current_seq + 1
                event_doc = stream_ref.collection("events").document(str(new_seq))
                transaction.set(
                    event_doc,
                    {
                        "seq": new_seq,
                        "event_type": event_type,
                        "payload": payload,
                        "created_at": now_iso,
                    },
                )
                transaction.set(stream_ref, {"current_seq": new_seq, "updated_at": now_iso})
                return new_seq

            return int(_append_in_tx(tx))

        with self._lock:
            stream_doc = stream_ref.get()
            current_seq = (
                int((stream_doc.to_dict() or {}).get("current_seq", 0)) if stream_doc.exists else 0
            )
            new_seq = current_seq + 1

            # Write event document BEFORE advancing current_seq so readers never
            # observe a current_seq whose event doc does not yet exist.
            event_doc = stream_ref.collection("events").document(str(new_seq))
            event_doc.set(
                {
                    "seq": new_seq,
                    "event_type": event_type,
                    "payload": payload,
                    "created_at": now_iso,
                }
            )
            stream_ref.set({"current_seq": new_seq, "updated_at": now_iso})
            return new_seq

    def get_board_events_since(
        self,
        board_id: str,
        since_seq: int,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        stream_ref = self.client.collection("board_streams").document(board_id)
        events_query = (
            stream_ref.collection("events")
            .where("seq", ">", since_seq)
            .order_by("seq")
            .limit(limit)
        )
        results = []
        for doc in events_query.stream():
            data = doc.to_dict() or {}
            results.append(
                {
                    "seq": int(data.get("seq", 0)),
                    "event_type": data.get("event_type", ""),
                    "payload": data.get("payload", {}),
                    "created_at": data.get("created_at", ""),
                }
            )
        return results

    def get_latest_board_seq(self, board_id: str) -> int:
        stream_ref = self.client.collection("board_streams").document(board_id)
        doc = stream_ref.get()
        if not doc.exists:
            return 0
        return int((doc.to_dict() or {}).get("current_seq", 0))

    # -------------------------------------------------------------------------
    # Daily Gemini Image Quotas
    # -------------------------------------------------------------------------

    def get_daily_generation_count(self, date_str: str) -> int:
        doc = self.client.collection("daily_usage").document(date_str).get()
        if not doc.exists:
            return 0
        return int((doc.to_dict() or {}).get("count", 0))

    def increment_daily_generation_count(self, date_str: str) -> int:
        with self._lock:
            doc_ref = self.client.collection("daily_usage").document(date_str)
            doc = doc_ref.get()
            current = int((doc.to_dict() or {}).get("count", 0)) if doc.exists else 0
            new_count = current + 1
            doc_ref.set({"count": new_count})
            return new_count

    # -------------------------------------------------------------------------
    # Background Image Metadata
    # -------------------------------------------------------------------------

    def save_background_image(
        self,
        content_hash: str,
        file_path: str,
        byte_size: int,
        issue_key: str | None = None,
    ) -> None:
        now = time.time()
        record = {
            "content_hash": content_hash,
            "file_path": file_path,
            "byte_size": byte_size,
            "issue_key": issue_key,
            "created_at": now,
            "last_accessed_at": now,
        }
        self.client.collection("background_images").document(content_hash).set(record)

    def get_background_image(self, content_hash: str) -> dict[str, Any] | None:
        doc = self.client.collection("background_images").document(content_hash).get()
        return doc.to_dict() if doc.exists else None

    def touch_background_image(self, content_hash: str) -> None:
        doc_ref = self.client.collection("background_images").document(content_hash)
        if doc_ref.get().exists:
            doc_ref.set({"last_accessed_at": time.time()}, merge=True)

    def prune_expired_background_images(self, retention_seconds: int) -> list[str]:
        threshold = time.time() - retention_seconds
        col = self.client.collection("background_images")
        deleted_paths: list[str] = []
        for doc in col.stream():
            data = doc.to_dict() or {}
            last_accessed = data.get("last_accessed_at", 0)
            if last_accessed < threshold:
                file_path = data.get("file_path")
                if file_path:
                    deleted_paths.append(str(file_path))
                col.document(doc.id).delete()
        return deleted_paths

    def get_issue_last_background_hash(self, issue_key: str) -> str | None:
        col = self.client.collection("background_images")
        records: list[dict[str, Any]] = []
        for doc in col.where("issue_key", "==", issue_key).stream():
            data = doc.to_dict()
            if data:
                records.append(data)
        if not records:
            resolved = self.resolve_issue_key(issue_key)
            if resolved != issue_key:
                for doc in col.where("issue_key", "==", resolved).stream():
                    data = doc.to_dict()
                    if data:
                        records.append(data)
        if not records:
            return None
        records.sort(key=lambda r: r.get("created_at", 0), reverse=True)
        return str(records[0]["content_hash"])

    # -------------------------------------------------------------------------
    # OAuth 2.0 Authorization Server
    # -------------------------------------------------------------------------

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
        doc_ref = self.client.collection("oauth_codes").document(code)
        doc_ref.set(
            {
                "code": code,
                "email": email,
                "client_id": client_id,
                "redirect_uri": redirect_uri,
                "code_challenge": code_challenge,
                "code_challenge_method": code_challenge_method,
                "expires_at": time.time() + ttl_seconds,
            }
        )

    def consume_oauth_code(self, code: str) -> dict[str, Any] | None:
        with self._lock:
            doc_ref = self.client.collection("oauth_codes").document(code)
            doc = doc_ref.get()
            if not doc.exists:
                return None
            data = doc.to_dict() or {}
            now = time.time()
            if float(data.get("expires_at", 0)) < now:
                doc_ref.delete()
                return None
            doc_ref.delete()
            return data

    def save_refresh_token(
        self,
        token: str,
        email: str,
        client_id: str = "",
        ttl_seconds: int = 2592000,
    ) -> None:
        now = time.time()
        self.client.collection("oauth_refresh_tokens").document(token).set(
            {
                "token": token,
                "email": email,
                "client_id": client_id,
                "created_at": now,
                "expires_at": now + ttl_seconds,
            }
        )

    def get_refresh_token(self, token: str) -> dict[str, Any] | None:
        doc_ref = self.client.collection("oauth_refresh_tokens").document(token)
        doc = doc_ref.get()
        if not doc.exists:
            return None
        data = doc.to_dict() or {}
        now = time.time()
        if float(data.get("expires_at", 0)) < now:
            doc_ref.delete()
            return None
        return data

    def revoke_refresh_token(self, token: str) -> None:
        self.client.collection("oauth_refresh_tokens").document(token).delete()

    # -------------------------------------------------------------------------
    # User Account Classifications
    # -------------------------------------------------------------------------

    def _account_key(self, display_name: str) -> str:
        return display_name.strip().lower()

    def get_account_types(self) -> dict[str, str]:
        col = self.client.collection("account_types")
        res: dict[str, str] = {}
        for doc in col.stream():
            data = doc.to_dict() or {}
            acc_type = data.get("account_type")
            if acc_type:
                res[doc.id] = str(acc_type)
        return res

    def set_account_type(self, display_name: str, account_type: str) -> dict[str, str]:
        if account_type not in ("child", "parent"):
            raise ValueError(f"Invalid account type: {account_type!r}")
        key = self._account_key(display_name)
        col = self.client.collection("account_types")
        if account_type == "parent":
            col.document(key).delete()
        else:
            col.document(key).set({"account_type": "child"})
        return self.get_account_types()

    def clear_account_types(self) -> None:
        col = self.client.collection("account_types")
        for doc in col.stream():
            col.document(doc.id).delete()
