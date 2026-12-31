"""Validate the CommandX routing table and role files without running Codex."""

import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / ".codex"
ROLES = set("team_lead product designer frontend backend security qa devops reviewer".split())


def load(path):
    with path.open("rb") as stream:
        return tomllib.load(stream)


def validate():
    limits = load(CONFIG / "config.toml")["agents"]
    if limits != {"max_concurrent_threads_per_session": 3, "max_depth": 1}:
        raise ValueError("Check concurrency and nesting limits against AGENTS.md")

    routing = (ROOT / "AGENTS.md").read_text(encoding="utf-8")
    rows = (line for line in routing.splitlines() if line.startswith("|"))
    routed = set(re.findall(r"`([a-z_]+)`", "\n".join(rows)))
    profiles = {p.stem: p for p in (CONFIG / "agents").glob("*.toml")}
    for label, names in (("routing", routed), ("profiles", set(profiles))):
        if names != ROLES:
            raise ValueError(f"{label}: missing {ROLES - names}, unexpected {names - ROLES}")

    for role, path in profiles.items():
        data = load(path)
        fields = {"name", "description", "developer_instructions", "model_reasoning_effort"}
        if data.keys() != fields or data["name"] != role:
            raise ValueError(f"{path}: check profile fields and role name")
        if not all(isinstance(value, str) and value.strip() for value in data.values()):
            raise ValueError(f"{path}: expected nonempty text")
        if data["model_reasoning_effort"] not in {"high", "medium"}:
            raise ValueError(f"{path}: unexpected reasoning effort")
    print(f"Validated {len(profiles)} CommandX roles and routing rules.")


if __name__ == "__main__":
    validate()
