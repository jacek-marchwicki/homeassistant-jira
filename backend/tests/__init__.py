"""Backend test suite."""

import os

# Ensure all backend tests run in fake double mode with isolated in-memory SQLite by default
os.environ.setdefault("JIRA_USE_FAKE", "1")
os.environ.setdefault("SQLITE_DB_PATH", ":memory:")
os.environ.setdefault("HA_OPTIONS_PATH", "/nonexistent/test-options.json")
