"""Unit tests for Linux Docker Playwright runner and CI snapshot workflow."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import yaml

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(PROJECT_ROOT / "scripts"))

import run_ci_locally  # noqa: E402
import run_playwright_docker  # noqa: E402


class TestPlaywrightDockerRunner(unittest.TestCase):
    """Tests for scripts/run_playwright_docker.py."""

    def test_detect_playwright_version_reads_pnpm_lock(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            (root / "frontend").mkdir()
            (root / "frontend" / "pnpm-lock.yaml").write_text(
                "importers:\n"
                "  .:\n"
                "    devDependencies:\n"
                "      '@playwright/test':\n"
                "        specifier: ^1.50.0\n"
                "        version: 1.63.0\n",
                encoding="utf-8",
            )
            self.assertEqual(
                run_playwright_docker.detect_playwright_version(root),
                "1.63.0",
            )

    def test_detect_playwright_version_matches_repo_lockfile(self) -> None:
        version = run_playwright_docker.detect_playwright_version(PROJECT_ROOT)
        self.assertRegex(version, r"^\d+\.\d+\.\d+$")

    def test_build_docker_command_uses_linux_amd64_and_isolated_volumes(self) -> None:
        cmd = run_playwright_docker.build_docker_command(
            project_root=PROJECT_ROOT,
            playwright_version="1.63.0",
            update_snapshots=True,
            run_e2e=False,
        )
        self.assertEqual(cmd[0:2], ["docker", "run"])
        self.assertIn("--platform", cmd)
        self.assertIn("linux/amd64", cmd)
        self.assertIn("mcr.microsoft.com/playwright:v1.63.0-noble", cmd)
        joined = " ".join(cmd)
        self.assertIn("/workspace/frontend/node_modules", joined)
        self.assertIn("PLAYWRIGHT_PYTHON=/opt/ha-jira-venv/bin/python3", joined)
        self.assertIn("test:visual:update", joined)

    def test_build_docker_command_verify_mode_runs_visual_without_update(self) -> None:
        cmd = run_playwright_docker.build_docker_command(
            project_root=PROJECT_ROOT,
            playwright_version="1.63.0",
            update_snapshots=False,
            run_e2e=True,
        )
        joined = " ".join(cmd)
        self.assertIn("test:e2e", joined)
        self.assertIn("test:visual", joined)
        self.assertNotIn("test:visual:update", joined)

    def test_check_docker_ready_returns_clear_error_when_daemon_stopped(self) -> None:
        with mock.patch("shutil.which", return_value="/usr/local/bin/docker"):
            with mock.patch(
                "subprocess.run",
                side_effect=run_playwright_docker.subprocess.CalledProcessError(
                    1, ["docker", "info"]
                ),
            ):
                ready, msg = run_playwright_docker.check_docker_ready()
        self.assertFalse(ready)
        self.assertIn("Docker", msg)

    def test_package_json_exposes_docker_visual_scripts(self) -> None:
        pkg = json.loads((PROJECT_ROOT / "frontend" / "package.json").read_text(encoding="utf-8"))
        scripts = pkg["scripts"]
        self.assertIn("test:visual:docker", scripts)
        self.assertIn("test:visual:update:docker", scripts)
        self.assertIn("run_playwright_docker.py", scripts["test:visual:docker"])
        self.assertIn("--update", scripts["test:visual:update:docker"])

    def test_run_ci_locally_supports_visual_docker_flag(self) -> None:
        parser = run_ci_locally.build_parser()
        args = parser.parse_args(["--visual-docker"])
        self.assertTrue(args.run_visual_docker)

    def test_update_visual_snapshots_workflow_is_valid(self) -> None:
        wf_path = PROJECT_ROOT / ".github" / "workflows" / "update-visual-snapshots.yml"
        self.assertTrue(wf_path.exists(), f"{wf_path} does not exist")
        data = yaml.safe_load(wf_path.read_text(encoding="utf-8"))
        # PyYAML parses `on:` as boolean True unless quoted
        triggers = data.get("on") or data.get(True)
        self.assertIsInstance(triggers, dict)
        self.assertIn("workflow_dispatch", triggers)
        job = data["jobs"]["update-visual-snapshots"]
        self.assertEqual(job["runs-on"], "ubuntu-latest")
        steps_text = "\n".join(step.get("run", "") for step in job["steps"] if "run" in step)
        self.assertIn("test:visual:update", steps_text)
        self.assertIn("test:visual", steps_text)

    def test_host_snapshot_update_guard_blocks_non_linux_without_override(self) -> None:
        import run_playwright_visual_update  # noqa: E402

        with mock.patch.object(run_playwright_visual_update.sys, "platform", "darwin"):
            with mock.patch.dict(run_playwright_visual_update.os.environ, {}, clear=True):
                rc = run_playwright_visual_update.main([])
        self.assertEqual(rc, 1)

    def test_host_snapshot_update_guard_allows_linux_and_forwards_args(self) -> None:
        import run_playwright_visual_update  # noqa: E402

        with mock.patch.object(run_playwright_visual_update.sys, "platform", "linux"):
            with mock.patch.object(
                run_playwright_visual_update.subprocess,
                "run",
                return_value=mock.Mock(returncode=0),
            ) as run_mock:
                rc = run_playwright_visual_update.main(["--grep", "Create Issue"])
        self.assertEqual(rc, 0)
        run_mock.assert_called_once()
        cmd = run_mock.call_args[0][0]
        self.assertIn("--update-snapshots", cmd)
        self.assertIn("all", cmd)
        self.assertIn("--grep", cmd)
        self.assertIn("Create Issue", cmd)

    def test_host_snapshot_update_guard_allows_explicit_override_on_darwin(self) -> None:
        import run_playwright_visual_update  # noqa: E402

        with mock.patch.object(run_playwright_visual_update.sys, "platform", "darwin"):
            with mock.patch.dict(
                run_playwright_visual_update.os.environ,
                {"ALLOW_HOST_SNAPSHOT_UPDATE": "1"},
                clear=True,
            ):
                with mock.patch.object(
                    run_playwright_visual_update.subprocess,
                    "run",
                    return_value=mock.Mock(returncode=0),
                ) as run_mock:
                    rc = run_playwright_visual_update.main([])
        self.assertEqual(rc, 0)
        run_mock.assert_called_once()
