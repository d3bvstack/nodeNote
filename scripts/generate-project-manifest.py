#!/usr/bin/env python3
"""Generate/check the project file inventory section in root README.md and AGENTS.md.

Usage:
  python3 scripts/generate-project-manifest.py          # update files in place
  python3 scripts/generate-project-manifest.py --check  # exit 1 if out of sync
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
README = ROOT / "README.md"
AGENTS = ROOT / "AGENTS.md"
START = "<!-- project-inventory:start -->"
END = "<!-- project-inventory:end -->"

INCLUDE_DIRS = ["src", ".agent"]
INCLUDE_ROOT_FILES = [
    "AGENTS.md", "README.md", "DESIGN.md", "package.json",
    "tsconfig.json", "vite.config.ts", "eslint.config.js"
]
IGNORE_NAMES = {
    "__pycache__", ".git", ".opencode", ".artifacts", "node_modules", "dist", "coverage",
    ".DS_Store", "Thumbs.db",
}
IGNORE_PATH_PREFIXES = [".agent/logs/"]


def gitignored_paths(rel_paths: set[str]) -> set[str]:
    if not rel_paths:
        return set()
    try:
        proc = subprocess.run(
            ["git", "check-ignore", "--no-index", "--stdin"],
            cwd=ROOT,
            input="\n".join(sorted(rel_paths)) + "\n",
            capture_output=True,
            text=True,
        )
    except (OSError, subprocess.SubprocessError):
        return set()
    if proc.returncode not in (0, 1):
        return set()
    return set(proc.stdout.splitlines())


def iter_project_files() -> list[str]:
    candidates: set[str] = set()
    for name in INCLUDE_ROOT_FILES:
        p = ROOT / name
        if p.is_file():
            candidates.add(name)
    for d in INCLUDE_DIRS:
        dp = ROOT / d
        if dp.is_dir():
            for p in dp.rglob("*"):
                if not p.is_file():
                    continue
                rel = p.relative_to(ROOT)
                rel_posix = rel.as_posix()
                if any(part in IGNORE_NAMES for part in rel.parts):
                    continue
                if any(rel_posix.startswith(prefix) for prefix in IGNORE_PATH_PREFIXES):
                    continue
                candidates.add(rel_posix)
    ignored = gitignored_paths(candidates)
    return sorted(p for p in candidates if p not in ignored)


def infer_kind(path: str) -> str:
    p = Path(path)
    if p.parts[0] == "src" and p.suffix in {".ts", ".tsx"}:
        return "source" if not p.stem.endswith(".test") else "test"
    if p.parts[0] == ".agent":
        return "ledger"
    if p.suffix == ".json" or p.name in {".gitignore", "eslint.config.js"}:
        return "config"
    if p.suffix == ".md":
        return "doc"
    return "file"


def stub_entry(path: str) -> dict:
    kind = infer_kind(path)
    return {
        "path": path,
        "kind": kind,
        "purpose": "TODO: define purpose",
    }


def build_structure(paths: list[str]) -> dict[str, list[str]]:
    structure: dict[str, list[str]] = {}
    for path in paths:
        top = path.split("/", 1)[0] if "/" in path else "(root)"
        structure.setdefault(top, []).append(path)
    return structure


def merge_manifest(existing: dict | None, paths: list[str]) -> tuple[dict, list[str]]:
    existing = existing or {}
    existing_files = {
        e["path"]: e
        for e in existing.get("files", [])
        if isinstance(e, dict) and isinstance(e.get("path"), str)
    }
    files = []
    new_paths = []
    for path in paths:
        if path in existing_files:
            files.append(existing_files[path])
        else:
            files.append(stub_entry(path))
            new_paths.append(path)
    manifest = {}
    for k, v in existing.items():
        if k not in {"files", "file_count", "structure"}:
            manifest[k] = v
    manifest.setdefault("project", "node-graph")
    manifest.setdefault("version", "0.1.0")
    manifest["file_count"] = len(paths)
    manifest["structure"] = build_structure(paths)
    manifest["files"] = files
    return manifest, new_paths


def render_block(manifest: dict, compact: bool = False) -> str:
    if compact:
        data = {
            "file_count": manifest.get("file_count"),
            "structure": manifest.get("structure"),
            "note": "Per-file definitions live in README.md project inventory. Run scripts/generate-project-manifest.py to refresh.",
        }
        body = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    else:
        body = json.dumps(manifest, indent=2, ensure_ascii=False) + "\n"
    return f"{START}\n```json\n{body}```\n{END}"


BLOCK_RE = re.compile(r"<!-- project-inventory:start -->.*?<!-- project-inventory:end -->", re.DOTALL)


def extract_manifest(text: str) -> dict | None:
    m = BLOCK_RE.search(text)
    if not m:
        return None
    jm = re.search(r"```json\s*(.*?)```", m.group(0), re.DOTALL)
    if not jm:
        return None
    try:
        return json.loads(jm.group(1))
    except json.JSONDecodeError:
        return None


def replace_or_append(text: str, new_block: str, heading: str) -> str:
    if BLOCK_RE.search(text):
        return BLOCK_RE.sub(new_block, text, count=1)
    return text.rstrip() + f"\n\n{heading}\n\n{new_block}\n"


def update_file(path: Path, paths: list[str], heading: str, check: bool, *, compact: bool = False, canonical: dict | None = None) -> tuple[bool, list[str]]:
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    existing = extract_manifest(text)
    source = canonical if canonical is not None else existing
    manifest, new_paths = merge_manifest(source, paths)
    new_block = render_block(manifest, compact=compact)
    new_text = replace_or_append(text, new_block, heading)
    changed = new_text != text
    if changed and not check:
        path.write_text(new_text, encoding="utf-8")
    return changed, new_paths


def main(argv: list[str]) -> int:
    check = "--check" in argv
    paths = iter_project_files()
    readme_existing = extract_manifest(README.read_text(encoding="utf-8") if README.exists() else "")
    canonical_manifest, new_paths = merge_manifest(readme_existing, paths)
    readme_changed, _ = update_file(
        README, paths, "## Repository layout", check, compact=False, canonical=canonical_manifest
    )
    agents_changed, _ = update_file(
        AGENTS, paths, "## Repository layout", check, compact=True, canonical=canonical_manifest
    )
    changed_any = readme_changed or agents_changed

    if check:
        if changed_any:
            print("project inventory out of sync: README.md/AGENTS.md do not match project files", file=sys.stderr)
            print("run: python3 scripts/generate-project-manifest.py", file=sys.stderr)
            if new_paths:
                print("new/unreflected files:", file=sys.stderr)
                for p in new_paths:
                    print(f"  - {p}", file=sys.stderr)
            return 1
        bad = [
            e["path"]
            for e in canonical_manifest.get("files", [])
            if isinstance(e, dict) and "TODO" in str(e.get("purpose", ""))
        ]
        if bad:
            print("project inventory has TODO purpose entries:", file=sys.stderr)
            for p in bad:
                print(f"  - {p}", file=sys.stderr)
            return 1
        print(f"OK project inventory in sync ({len(paths)} files)")
        return 0

    if changed_any:
        print(f"updated project inventory ({len(paths)} files)")
    else:
        print(f"project inventory already up to date ({len(paths)} files)")
    if new_paths:
        print("new files added with TODO purpose (fill them in):")
        for p in new_paths:
            print(f"  - {p}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
