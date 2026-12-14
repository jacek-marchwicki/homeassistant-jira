"""Unit tests for configuration loader."""

from __future__ import annotations

import json
from pathlib import Path

from jira_dashboard.config import JiraDashboardSettings


def test_default_config_empty(monkeypatch) -> None:
    """Verify default configuration values when no file or env vars are set."""
    monkeypatch.delenv("JIRA_URL", raising=False)
    monkeypatch.delenv("JIRA_EMAIL", raising=False)
    monkeypatch.delenv("JIRA_API_TOKEN", raising=False)
    monkeypatch.delenv("JIRA_BOARD_ID", raising=False)
    monkeypatch.delenv("JIRA_WEBHOOK_SECRET", raising=False)
    monkeypatch.delenv("POLLING_INTERVAL_SECONDS", raising=False)
    monkeypatch.delenv("BOARD_CACHE_TTL_SECONDS", raising=False)
    monkeypatch.setenv("HA_OPTIONS_PATH", "/nonexistent/options.json")

    settings = JiraDashboardSettings.load()
    assert settings.jira_url is None
    assert settings.has_jira_credentials is False
    assert settings.jira_board_id == "engineering-1"
    assert settings.polling_interval_seconds == 3600
    assert settings.board_cache_ttl_seconds is None
    assert settings.effective_board_cache_ttl_seconds == 3600


def test_load_from_options_file(tmp_path: Path, monkeypatch) -> None:
    """Verify loading from Home Assistant /data/options.json file."""
    options_file = tmp_path / "options.json"
    data = {
        "jira_url": "https://example.atlassian.net",
        "jira_email": "ha-user@example.com",
        "jira_api_token": "secret-token-123",
        "jira_board_id": "board-42",
        "jira_webhook_secret": "ha-webhook-secret-token",
        "polling_interval_seconds": 120,
    }
    options_file.write_text(json.dumps(data), encoding="utf-8")

    for var in (
        "JIRA_URL",
        "JIRA_EMAIL",
        "JIRA_API_TOKEN",
        "JIRA_BOARD_ID",
        "JIRA_WEBHOOK_SECRET",
        "POLLING_INTERVAL_SECONDS",
    ):
        monkeypatch.delenv(var, raising=False)

    settings = JiraDashboardSettings.load(options_path=options_file)
    assert settings.jira_url == "https://example.atlassian.net"
    assert settings.jira_email == "ha-user@example.com"
    assert settings.jira_api_token == "secret-token-123"
    assert settings.jira_board_id == "board-42"
    assert settings.webhook_secret == "ha-webhook-secret-token"
    assert settings.jira_webhook_secret == "ha-webhook-secret-token"
    assert settings.polling_interval_seconds == 120
    assert settings.has_jira_credentials is True


def test_env_var_overlay(monkeypatch) -> None:
    """Verify environment variables take precedence over defaults."""
    monkeypatch.setenv("JIRA_URL", "https://env.atlassian.net")
    monkeypatch.setenv("JIRA_EMAIL", "env-user@example.com")
    monkeypatch.setenv("JIRA_API_TOKEN", "env-api-token")
    monkeypatch.setenv("JIRA_BOARD_ID", "sprint-board-99")
    monkeypatch.setenv("JIRA_WEBHOOK_SECRET", "super-secret-wh")
    monkeypatch.setenv("POLLING_INTERVAL_SECONDS", "30")
    monkeypatch.setenv("HA_OPTIONS_PATH", "/nonexistent/options.json")

    settings = JiraDashboardSettings.load()
    assert settings.jira_url == "https://env.atlassian.net"
    assert settings.jira_email == "env-user@example.com"
    assert settings.jira_api_token == "env-api-token"
    assert settings.jira_board_id == "sprint-board-99"
    assert settings.webhook_secret == "super-secret-wh"
    assert settings.polling_interval_seconds == 30
    assert settings.has_jira_credentials is True


def test_auth_config_env_vars(monkeypatch) -> None:
    """Verify auth and deployment environment variables."""
    monkeypatch.setenv("AUTH_MODE", "gcp_oauth")
    monkeypatch.setenv("ALLOWED_EMAILS", " User1@example.com, user2@EXAMPLE.COM , ")
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "client-123.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "secret-456")
    monkeypatch.setenv("SESSION_SECRET_KEY", "custom-sign-key")
    monkeypatch.setenv("MCP_CLIENT_ID", "custom-mcp-client")
    monkeypatch.setenv("MCP_CLIENT_SECRET", "custom-mcp-secret")
    monkeypatch.setenv("STORAGE_BACKEND", "firestore")
    monkeypatch.setenv("FIRESTORE_DATABASE_ID", "custom-db")
    monkeypatch.setenv("IMAGE_STORAGE_BACKEND", "gcs")
    monkeypatch.setenv("IMAGE_STORAGE_BUCKET", "custom-img-bucket")
    monkeypatch.setenv("GCP_PROJECT_ID", "my-gcp-proj")

    settings = JiraDashboardSettings.load()
    assert settings.auth_mode == "gcp_oauth"
    assert settings.allowed_emails_set == {"user1@example.com", "user2@example.com"}
    assert settings.google_client_id == "client-123.apps.googleusercontent.com"
    assert settings.google_client_secret == "secret-456"
    assert settings.session_secret_key == "custom-sign-key"
    assert settings.mcp_client_id == "custom-mcp-client"
    assert settings.mcp_client_secret == "custom-mcp-secret"
    assert settings.storage_backend == "firestore"
    assert settings.firestore_database_id == "custom-db"
    assert settings.image_storage_backend == "gcs"
    assert settings.image_storage_bucket == "custom-img-bucket"
    assert settings.gcp_project_id == "my-gcp-proj"


def test_board_cache_ttl_seconds_env_and_precedence(monkeypatch) -> None:
    """Verify BOARD_CACHE_TTL_SECONDS parsing and effective_board_cache_ttl_seconds precedence."""
    monkeypatch.setenv("HA_OPTIONS_PATH", "/nonexistent/options.json")
    monkeypatch.delenv("BOARD_CACHE_TTL_SECONDS", raising=False)
    monkeypatch.delenv("POLLING_INTERVAL_SECONDS", raising=False)

    # 1. Explicit BOARD_CACHE_TTL_SECONDS overrides polling_interval_seconds
    monkeypatch.setenv("POLLING_INTERVAL_SECONDS", "3600")
    monkeypatch.setenv("BOARD_CACHE_TTL_SECONDS", "120")
    s1 = JiraDashboardSettings.load()
    assert s1.board_cache_ttl_seconds == 120
    assert s1.effective_board_cache_ttl_seconds == 120

    # 2. Explicit negative BOARD_CACHE_TTL_SECONDS clamps to 0
    monkeypatch.setenv("BOARD_CACHE_TTL_SECONDS", "-5")
    s_neg = JiraDashboardSettings.load()
    assert s_neg.effective_board_cache_ttl_seconds == 0

    # 3. Explicit 0 BOARD_CACHE_TTL_SECONDS is honored (not treated as None)
    monkeypatch.setenv("BOARD_CACHE_TTL_SECONDS", "0")
    s_zero = JiraDashboardSettings.load()
    assert s_zero.effective_board_cache_ttl_seconds == 0

    # 4. Without BOARD_CACHE_TTL_SECONDS, falls back to positive polling_interval_seconds
    monkeypatch.delenv("BOARD_CACHE_TTL_SECONDS", raising=False)
    monkeypatch.setenv("POLLING_INTERVAL_SECONDS", "900")
    s2 = JiraDashboardSettings.load()
    assert s2.board_cache_ttl_seconds is None
    assert s2.effective_board_cache_ttl_seconds == 900

    # 5. When polling_interval_seconds is 0 (disabled) and no override, defaults to 3600
    monkeypatch.setenv("POLLING_INTERVAL_SECONDS", "0")
    s3 = JiraDashboardSettings.load()
    assert s3.effective_board_cache_ttl_seconds == 3600
