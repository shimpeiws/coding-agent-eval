"""Durable pipeline state under ``state_dir``.

Four JSON documents: ``ledger.json`` (latest per-issue action fingerprints
and comment dedup state), ``resolutions.json`` (human-resolution lifecycle),
``history.json`` (append-only event list) and ``scans.json`` (per-run scan
records). Any unreadable or malformed document is corruption: callers must
fail closed, never proceed on guessed state.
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
        self.resolutions_path = self.dir / "resolutions.json"
        self.history_path = self.dir / "history.json"
        self.scans_path = self.dir / "scans.json"
        self.ledger = _read(self.ledger_path, {})
        self.resolutions = _read(self.resolutions_path, {})
        self.history = _read(self.history_path, [])
        self.scans = _read(self.scans_path, [])
        if not isinstance(self.ledger, dict):
            raise StateCorrupt("ledger.json must be an object")
        if not isinstance(self.resolutions, dict):
            raise StateCorrupt("resolutions.json must be an object")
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
        for record in self.resolutions.values():
            if not isinstance(record, dict) or any(
                not isinstance(record.get(key), list)
                for key in ("marks", "dismissals", "proposals", "consumed_confirms")
            ):
                raise StateCorrupt("malformed resolution record")
            for key in ("marks", "dismissals", "proposals"):
                for entry in record[key]:
                    if (not isinstance(entry, dict)
                            or not isinstance(entry.get("findings"), list)
                            or not all(isinstance(f, str) for f in entry["findings"])
                            or not isinstance(entry.get("revision"), str)):
                        raise StateCorrupt("malformed resolution entry")
                    if key == "marks" and (
                        not isinstance(entry.get("labels"), list)
                        or not all(isinstance(label, str) for label in entry["labels"])
                        or not isinstance(entry.get("active"), bool)
                        or entry.get("by") not in ("pipeline", "renewal")
                    ):
                        raise StateCorrupt("malformed application mark")
                    if key == "dismissals" and entry.get("status") != "live":
                        raise StateCorrupt("malformed dismissal status")
                    if key == "proposals" and not isinstance(entry.get("renewed"), bool):
                        raise StateCorrupt("malformed proposal status")
            if not all(isinstance(sig, str) for sig in record["consumed_confirms"]):
                raise StateCorrupt("malformed consumed confirmations")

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
        _write(self.resolutions_path, self.resolutions)
        _write(self.history_path, self.history)
        _write(self.scans_path, self.scans)
