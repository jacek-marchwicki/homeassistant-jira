#!/usr/bin/env python3
"""Guard Playwright visual baseline updates against cross-OS rasterization drift.

Playwright visual baselines in ``frontend/tests/screenshots/`` are verified on
Ubuntu Linux in CI. Generating baselines directly on macOS (CoreText) introduces
subpixel anti-aliasing and intrinsic glyph-width differences compared to Linux
(FreeType/Skia). This wrapper blocks non-Linux host snapshot updates unless
explicitly overridden via ``ALLOW_HOST_SNAPSHOT_UPDATE=1``.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path


def build_playwright_update_command(
    frontend_dir: Path, extra_args: list[str]
) -> list[str]:
    """Construct the Playwright CLI command for updating visual snapshots."""
    local_bin = frontend_dir / "node_modules" / ".bin" / "playwright"
    cmd = [str(local_bin)] if local_bin.exists() else ["npx", "playwright"]
    return [*cmd, "test", "tests/visual", "--update-snapshots", "all", *extra_args]


def main(argv: list[str] | None = None) -> int:
    """Validate host OS before invoking Playwright visual snapshot update."""
    extra_args = list(sys.argv[1:] if argv is None else argv)
    allow_override = os.environ.get("ALLOW_HOST_SNAPSHOT_UPDATE") == "1"

    if sys.platform != "linux" and not allow_override:
        print(
            "Error: Refusing to update visual baselines on non-Linux host "
            f"({sys.platform}).\n"
            "CI renders snapshots on Ubuntu Linux (FreeType/Skia), which differs "
            "from macOS CoreText glyph widths and anti-aliasing.\n"
            "Use one of the canonical Linux snapshot generators instead:\n"
            "  - Local Docker: pnpm --dir frontend test:visual:update:docker\n"
            "  - GitHub Action: .github/workflows/update-visual-snapshots.yml\n"
            "To override intentionally for local-only debugging, set "
            "ALLOW_HOST_SNAPSHOT_UPDATE=1.",
            file=sys.stderr,
        )
        return 1

    project_root = Path(__file__).resolve().parent.parent
    frontend_dir = project_root / "frontend"
    cmd = build_playwright_update_command(frontend_dir, extra_args)
    proc = subprocess.run(cmd, cwd=frontend_dir, check=False)
    return proc.returncode


if __name__ == "__main__":
    sys.exit(main())
