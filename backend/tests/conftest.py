"""Pytest configuration ensuring backend unit and integration tests run isolated."""

from __future__ import annotations

import os

# Guarantee test runs use FakeJiraClient and in-memory SQLite unless explicitly overridden
os.environ["JIRA_USE_FAKE"] = "1"
os.environ.setdefault("SQLITE_DB_PATH", ":memory:")
os.environ.setdefault("HA_OPTIONS_PATH", "/nonexistent/test-options.json")
