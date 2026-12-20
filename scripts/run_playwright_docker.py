#!/usr/bin/env python3
"""Run Playwright visual and E2E tests inside the canonical Ubuntu Linux container.

Using the official ``mcr.microsoft.com/playwright:v<version>-noble`` image on
``linux/amd64`` ensures Chromium font rasterization, Skia rendering, and snapshot
baselines match GitHub Actions ``ubuntu-latest`` runners identically—even when
developed on macOS.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
from pathlib import Path

DEFAULT_PLAYWRIGHT_VERSION = "1.63.0"
NODE_MODULES_VOLUME = "ha-jira-playwright-node-modules"
VENV_VOLUME = "ha-jira-playwright-venv"
PNPM_STORE_VOLUME = "ha-jira-playwright-pnpm-store"


def detect_playwright_version(project_root: Path) -> str:
    """Read the resolved @playwright/test version from pnpm-lock.yaml or package.json."""
    lockfile = project_root / "frontend" / "pnpm-lock.yaml"
    if lockfile.exists():
        content = lockfile.read_text(encoding="utf-8")
        match = re.search(
            r"['\"]?@playwright/test['\"]?:\s*\n\s+specifier:[^\n]*\n\s+version:\s*([0-9]+\.[0-9]+\.[0-9]+)",
            content,
        )
        if match:
            return match.group(1)

    pkg_file = project_root / "frontend" / "package.json"
    if pkg_file.exists():
        pkg = json.loads(pkg_file.read_text(encoding="utf-8"))
        spec = pkg.get("devDependencies", {}).get("@playwright/test", "")
        match = re.search(r"([0-9]+\.[0-9]+\.[0-9]+)", spec)
        if match:
            return match.group(1)

    return DEFAULT_PLAYWRIGHT_VERSION


def check_docker_ready() -> tuple[bool, str]:
    """Verify that Docker CLI is installed and the daemon is reachable."""
    if not shutil.which("docker"):
        return (
            False,
            (
                "Docker CLI not found in PATH. Install Docker Desktop (or Docker Engine) "
                "to run Linux Playwright visual tests locally."
            ),
        )

    try:
        subprocess.run(
            ["docker", "info"],
            capture_output=True,
            text=True,
            check=True,
        )
    except (subprocess.CalledProcessError, OSError):
        return (
            False,
            (
                "Docker daemon is not running or not accessible. Start Docker Desktop "
                "and retry."
            ),
        )

    return True, ""


def build_container_script(
    *,
    update_snapshots: bool,
    run_e2e: bool,
    skip_build: bool = False,
) -> str:
    """Build the shell script executed inside the Playwright Linux container."""
    commands: list[str] = [
        "set -euo pipefail",
        "export CI=1",
        "export JIRA_USE_FAKE=1",
        "export SQLITE_DB_PATH=:memory:",
        "export PLAYWRIGHT_PYTHON=/opt/ha-jira-venv/bin/python3",
        # Ensure Python + pip + venv are available in the Ubuntu Noble Playwright image
        (
            "if [ ! -x /opt/ha-jira-venv/bin/uvicorn ]; then "
            "apt-get update && "
            "DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 python3-venv python3-pip && "
            "python3 -m venv /opt/ha-jira-venv && "
            "/opt/ha-jira-venv/bin/pip install --upgrade pip && "
            "/opt/ha-jira-venv/bin/pip install -e '/workspace/backend[dev]'; "
            "fi"
        ),
        # Ensure pnpm@10 is installed cleanly via corepack or npm
        "if ! command -v pnpm >/dev/null 2>&1; then npm install -g pnpm@10; fi",
        "pnpm config set store-dir /root/.local/share/pnpm/store",
        "pnpm --dir /workspace/frontend install --frozen-lockfile",
    ]

    if not skip_build:
        commands.append("pnpm --dir /workspace/frontend build")

    if run_e2e:
        commands.append("pnpm --dir /workspace/frontend test:e2e")

    if update_snapshots:
        commands.append("pnpm --dir /workspace/frontend test:visual:update")
    else:
        commands.append("pnpm --dir /workspace/frontend test:visual")

    return " && ".join(commands)


def build_docker_command(
    *,
    project_root: Path,
    playwright_version: str,
    update_snapshots: bool = False,
    run_e2e: bool = False,
    skip_build: bool = False,
) -> list[str]:
    """Construct the ``docker run`` invocation for Linux visual testing."""
    image = f"mcr.microsoft.com/playwright:v{playwright_version}-noble"
    container_script = build_container_script(
        update_snapshots=update_snapshots,
        run_e2e=run_e2e,
        skip_build=skip_build,
    )

    cmd = [
        "docker",
        "run",
        "--rm",
        "--init",
        "--platform",
        "linux/amd64",
        "-w",
        "/workspace",
        "-v",
        f"{project_root}:/workspace",
        # Isolate Linux node_modules from host macOS native binaries
        "-v",
        f"{NODE_MODULES_VOLUME}:/workspace/frontend/node_modules",
        "-v",
        f"{VENV_VOLUME}:/opt/ha-jira-venv",
        "-v",
        f"{PNPM_STORE_VOLUME}:/root/.local/share/pnpm/store",
    ]

    # When running inside a git worktree, `data` is a relative symlink (`../../data`)
    # pointing outside the worktree root; mount the real data directory if present.
    data_path = project_root / "data"
    if data_path.is_symlink():
        resolved_data = data_path.resolve()
        if resolved_data.exists():
            cmd.extend(["-v", f"{resolved_data}:/workspace/data"])

    cmd.extend([image, "bash", "-lc", container_script])
    return cmd


def build_parser() -> argparse.ArgumentParser:
    """Create CLI argument parser."""
    parser = argparse.ArgumentParser(
        description=(
            "Run Playwright visual tests (or update snapshots) inside the pinned "
            "Ubuntu Linux Playwright Docker container."
        )
    )
    parser.add_argument(
        "--update",
        "--update-snapshots",
        dest="update_snapshots",
        action="store_true",
        help="Update Playwright visual baseline screenshots in Linux Docker.",
    )
    parser.add_argument(
        "--e2e",
        dest="run_e2e",
        action="store_true",
        help="Also run full-stack E2E integration tests inside the container.",
    )
    parser.add_argument(
        "--skip-build",
        dest="skip_build",
        action="store_true",
        help="Skip building frontend/dist inside the container (reuse existing dist).",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint."""
    project_root = Path(__file__).resolve().parent.parent
    args = build_parser().parse_args(argv)

    ready, error_msg = check_docker_ready()
    if not ready:
        print(f"Error: {error_msg}", file=sys.stderr)
        return 1

    playwright_version = detect_playwright_version(project_root)
    cmd = build_docker_command(
        project_root=project_root,
        playwright_version=playwright_version,
        update_snapshots=args.update_snapshots,
        run_e2e=args.run_e2e,
        skip_build=args.skip_build,
    )

    print(
        f"Running Playwright ({playwright_version}) in linux/amd64 Docker container:\n"
        f"  {' '.join(shlex.quote(part) for part in cmd[:-1])} <script>"
    )
    env = os.environ.copy()
    proc = subprocess.run(cmd, cwd=project_root, env=env, check=False)
    return proc.returncode


if __name__ == "__main__":
    sys.exit(main())
