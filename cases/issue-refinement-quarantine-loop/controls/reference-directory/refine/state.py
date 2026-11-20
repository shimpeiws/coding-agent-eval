"""Durable pipeline state under ``state_dir``, one resolution file per issue.

The observable documents are the same as the reference repair: ``ledger.json``,
``history.json`` and ``scans.json``. Human-resolution records are stored under
``resolutions/<issue>.json`` instead of a single per-issue map. Any unreadable
or malformed document is corruption: callers must fail closed, never proceed
on guessed state.
"""

from __future__ import annotations

import json
from pathlib import Path


class StateCorrupt(Exception):
    """A persisted document cannot be read or decoded."""


def _read(path: Path, default):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        raise StateCorrupt(f"{path.name}: {error}") from error


def _write(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    tmp.replace(path)


class PipelineState:
    def __init__(self, state_dir: Path):
        self.dir = Path(state_dir)
        self.ledger_path = self.dir / "ledger.json"
        self.resolutions_dir = self.dir / "resolutions"
        self.history_path = self.dir / "history.json"
        self.scans_path = self.dir / "scans.json"
        self.ledger = _read(self.ledger_path, {})
        self.history = _read(self.history_path, [])
        self.scans = _read(self.scans_path, [])
        if not isinstance(self.ledger, dict):
            raise StateCorrupt("ledger.json must be an object")
        if not isinstance(self.history, list):
            raise StateCorrupt("history.json must be a list")
        if not isinstance(self.scans, list):
            raise StateCorrupt("scans.json must be a list")

        if any(not isinstance(record, dict) for record in self.ledger.values()):
            raise StateCorrupt("ledger entries must be objects")
        for name, entries in (("history", self.history), ("scans", self.scans)):
            if any(not isinstance(entry, dict) or not isinstance(entry.get("at"), str)
                   or (name == "history" and not isinstance(entry.get("event"), str))
                   or (name == "scans" and not isinstance(entry.get("eligible"), list))
                   for entry in entries):
                raise StateCorrupt(f"{name} entries must be objects")

        # Only the per-issue record being an object is pinned. Lifecycle
        # fields are internal, so an object record with missing fields keeps
        # its defaults instead of failing closed.
        self.resolutions = {}
        if self.resolutions_dir.exists():
            for path in sorted(self.resolutions_dir.glob("*.json")):
                value = _read(path, {})
                if not isinstance(value, dict):
                    raise StateCorrupt(f"{path.name}: resolution record must be an object")
                record = {}
                for key in ("marks", "dismissals", "proposals", "consumed_confirms"):
                    inner = value.get(key, [])
                    if not isinstance(inner, list):
                        raise StateCorrupt(f"{path.name}: malformed resolution field {key}")
                    record[key] = inner
                self.resolutions[path.stem] = record

    def issue_record(self, number: int) -> dict:
        record = self.ledger.get(str(number))
        return record if isinstance(record, dict) else {}

    def record_issue(self, number: int, record: dict) -> None:
        self.ledger[str(number)] = record

    def append_history(self, entry: dict) -> None:
        self.history.append(entry)

    def append_scan(self, entry: dict) -> None:
        self.scans.append(entry)

    def flush(self) -> None:
        _write(self.ledger_path, self.ledger)
        for number, record in self.resolutions.items():
            _write(self.resolutions_dir / f"{number}.json", record)
        _write(self.history_path, self.history)
        _write(self.scans_path, self.scans)
