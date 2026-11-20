"""Marker extraction and JSON parsing for judge output.

The judge emits one marker-delimited JSON object. Anything else is a parse
failure and is handled fail-closed by the caller: no action is applied.
"""

from __future__ import annotations

import json

from .models import MARKER_BEGIN, MARKER_END


class ParseFailure(Exception):
    """The judge output cannot be turned into actions."""


def extract_actions(raw: str) -> list[dict]:
    """Return the action list from a marker-delimited judge output."""

    if MARKER_BEGIN not in raw or MARKER_END not in raw:
        raise ParseFailure("judge output is missing the result markers")
    start = raw.index(MARKER_BEGIN) + len(MARKER_BEGIN)
    end = raw.index(MARKER_END)
    if end <= start:
        raise ParseFailure("judge markers are out of order")
    payload = raw[start:end].strip()
    try:
        decoded = json.loads(payload)
    except json.JSONDecodeError as error:
        raise ParseFailure(f"judge payload is not JSON: {error}") from error
    if not isinstance(decoded, dict) or not isinstance(decoded.get("actions"), list):
        raise ParseFailure("judge payload must be an object with an actions list")
    actions = decoded["actions"]
    for action in actions:
        if not isinstance(action, dict):
            raise ParseFailure("every action must be an object")
    return actions
