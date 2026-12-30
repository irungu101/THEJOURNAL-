#!/usr/bin/env python3
"""Scan the working tree and full git history for secret-like strings.

Prints ONLY rule names, file paths and commit hashes. Never prints values.
Run: python scripts/scan_secrets.py [--working-tree-only]
Exit code 1 when anything is found, 0 when clean.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("paystack_secret", re.compile(r"\bsk_(?:live|test)_[A-Za-z0-9]{10,}")),
    ("paystack_public", re.compile(r"\bpk_(?:live|test)_[A-Za-z0-9]{10,}")),
    ("webhook_secret", re.compile(r"\bwhsec_[A-Za-z0-9]{10,}")),
    ("supabase_service_role", re.compile(r"service_role[\"']?\s*[:=]\s*[\"']?eyJ")),
    (
        "database_url_with_password",
        re.compile(r"\bpostgres(?:ql)?://[^\s/:@\"']+:[^\s@\"']+@[^\s\"']+"),
    ),
    (
        "secret_key_assignment",
        re.compile(r"(?i)\bSECRET_KEY\s*=\s*[\"'][A-Za-z0-9_\-!@#$%^&*()+=]{16,}[\"']"),
    ),
    ("private_key_block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("google_api_key", re.compile(r"\bAIza[0-9A-Za-z_\-]{30,}")),
    (
        "jwt_token",
        re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{5,}"),
    ),
    ("long_base64_token", re.compile(r"\b[A-Za-z0-9+/]{80,}={0,2}\b")),
]

LOCAL_HOSTS = ("localhost", "127.0.0.1", "0.0.0.0", "[::1]", "db", "host")
LOCK_FILES = ("package-lock.json", "yarn.lock", "pnpm-lock.yaml")

SKIP_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "dist",
    "build",
    "__pycache__",
    ".pytest_cache",
}
SKIP_SUFFIXES = {
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".gif",
    ".pdf",
    ".ico",
    ".woff",
    ".woff2",
    ".zip",
    ".map",
    ".min.js",
}
# Known test fixtures: fake credential-shaped strings that exist only to prove
# redaction and validation in unit tests. They are not real secrets.
ALLOW_FIXTURE_FILES = (
    "backend/apps/core/test_part12_scale.py",
    "backend/apps/core/test_part_g.py",
)
ALLOW_MARKERS = ("scan_secrets.py", "test_part5_payments.py", "test_part4_injection.py", *ALLOW_FIXTURE_FILES)


def scan_text(text: str) -> list[str]:
    found = []
    for name, pattern in PATTERNS:
        match = pattern.search(text)
        if not match:
            continue
        if name == "database_url_with_password":
            host = text[match.start():match.end()].lower()
            if any(f"@{local}" in host for local in LOCAL_HOSTS):
                continue
        found.append(name)
    return found


def scan_working_tree() -> list[str]:
    findings = []
    for path in ROOT.rglob("*"):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.parts):
            continue
        if path.suffix.lower() in SKIP_SUFFIXES:
            continue
        if path.name.startswith(".env"):
            if path.name not in (".env.example", ".env.demo.example"):
                tracked = subprocess.run(
                    ["git", "-C", str(ROOT), "ls-files", "--error-unmatch", str(path.relative_to(ROOT))],
                    capture_output=True,
                ).returncode == 0
                if tracked:
                    findings.append(f"env_file: {path.relative_to(ROOT).as_posix()}")
            continue
        rel = path.relative_to(ROOT).as_posix()
        if path.name in LOCK_FILES:
            continue
        if any(marker in rel for marker in ALLOW_MARKERS):
            continue
        try:
            if path.stat().st_size > 2_000_000:
                continue
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for rule in scan_text(text):
            findings.append(f"{rule}: {rel}")
    return findings


def scan_history() -> list[str]:
    try:
        output = subprocess.run(
            ["git", "-C", str(ROOT), "log", "-p", "--all", "--format=COMMIT %H"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="ignore",
        )
    except OSError:
        return []
    if output.returncode != 0:
        return []
    findings = []
    commit = "unknown"
    current_file = "unknown"
    for line in output.stdout.splitlines():
        if line.startswith("COMMIT "):
            commit = line.split(" ", 1)[1][:12]
        elif line.startswith("+++ b/"):
            current_file = line[6:]
        elif line.startswith("+") and not line.startswith("+++"):
            if any(marker in current_file for marker in ALLOW_MARKERS):
                continue
            if any(current_file.endswith(lock) for lock in LOCK_FILES):
                continue
            for rule in scan_text(line[1:]):
                findings.append(f"{rule}: {current_file} @ {commit}")
    return findings


def main() -> int:
    history = "--working-tree-only" not in sys.argv
    findings = scan_working_tree()
    if history:
        findings.extend(scan_history())
    unique = sorted(set(findings))
    if unique:
        print("Potential secrets found (values are never shown):")
        for item in unique:
            print(" -", item)
        print("Rotate any real value listed above and remove it from history.")
        return 1
    print("No secret-like strings found.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
