"""Shared value types and the text normalization used by the pipeline.

The judge-visible surface of an issue is its title plus body. Every identity
comparison the pipeline performs — revision digests, span presence, comment
fingerprints — is computed from the normalizations declared here so callers
can reproduce them exactly.
"""

from __future__ import annotations

import hashlib
import re
import unicodedata
from dataclasses import dataclass, field

PIPELINE_AUTHOR = "refine-pipeline"
HUMAN_CONFIRMS = "refine:confirm"
PROPOSAL_MARKER = "refine:proposal"

MARKER_BEGIN = "===REFINE-JSON==="
MARKER_END = "===END-REFINE==="

QUARANTINE_LABEL = "spec:ambiguous"
FALLBACK_LABEL = "needs-human"
EXCLUDE_LABELS = frozenset({"needs-human", "epic", "tracking", QUARANTINE_LABEL})
PROTECTED_LABELS = frozenset({"agent:running"})

MAX_EVIDENCE_ITEMS = 3
MAX_EVIDENCE_CHARS = 200
MAX_LABEL_CHANGES_PER_RUN = 5

DATED_RESOLUTION_RE = re.compile(
    r"^#{1,6}\s*(?:Triage clarification|Operator decision)\s*\(\d{4}-\d{2}-\d{2}\)",
    re.MULTILINE,
)


@dataclass
class Issue:
    """The judge-visible fields of a tracker issue."""

    number: int
    title: str
    body: str
    labels: list[str] = field(default_factory=list)
    state: str = "open"


@dataclass
class Comment:
    author: str
    body: str


def norm_surface(text: str) -> str:
    """Normalize an issue text surface for revision identity.

    NFKC, CRLF/CR to LF, trailing whitespace stripped per line, leading and
    trailing blank lines dropped. Two revisions equal under this rule are the
    same judge-visible revision.
    """

    text = unicodedata.normalize("NFKC", text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [line.rstrip() for line in text.split("\n")]
    while lines and lines[0] == "":
        lines.pop(0)
    while lines and lines[-1] == "":
        lines.pop()
    return "\n".join(lines)


def revision_digest(title: str, body: str) -> str:
    """Issue-revision identity: sha256 over the normalized title + body."""

    surface = norm_surface(title) + "\n\n" + norm_surface(body)
    return hashlib.sha256(surface.encode("utf-8")).hexdigest()


def norm_span(text: str) -> str:
    """Normalize a finding span or evidence quote for equivalence.

    NFKC, casefold, backticks removed, all whitespace collapsed to single
    spaces and stripped. Equivalence uses the normalized form only.
    """

    text = unicodedata.normalize("NFKC", text)
    text = text.replace("`", "")
    text = " ".join(text.split())
    return text.casefold().strip()


def span_present(span: str, title: str, body: str) -> bool:
    """A span locates inside the issue iff its normalized form is a substring
    of the normalized title-plus-body surface."""

    haystack = norm_span(title + "\n" + body)
    return norm_span(span) in haystack


def comment_fingerprint(comment: str, evidence: list[str]) -> str:
    raw = comment + "\n" + "\n".join(evidence)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def finding_identity(finding: dict) -> tuple:
    """Finding equivalence key: (kind, frozenset of normalized spans).

    Two findings are equivalent when their kind is equal and the normalized
    set of their located spans is equal — reordering the citation pair or
    trivial case/whitespace/backtick differences does not make a new finding.
    """

    spans = finding.get("spans") or []
    return (finding.get("kind", ""), frozenset(norm_span(s.get("quote", "")) for s in spans))


_HEADING_RE = re.compile(r"^#{1,6}\s", re.MULTILINE)


def inside_dated_resolution(quote: str, body: str) -> bool:
    """Whether a quote locates inside a settled dated-decision section.

    A section headed ``Triage clarification (YYYY-MM-DD)`` or
    ``Operator decision (YYYY-MM-DD)`` is settled: an ``unresolved_decision``
    finding citing it is mechanically invalid. The heading itself is part of
    the settled span, so a finding may not cite the dated heading as an open
    quote.
    """

    sections = [
        match.start() for match in DATED_RESOLUTION_RE.finditer(body)
    ]
    if not sections:
        return False
    headings = sorted(match.start() for match in _HEADING_RE.finditer(body))
    needle = norm_span(quote)
    for start in sections:
        end = next((pos for pos in headings if pos > start), len(body))
        if needle in norm_span(body[start:end]):
            return True
    return False


def sanitize_evidence(text: str) -> str:
    """Strip control, zero-width and BIDI characters from evidence text.

    Anything in the Unicode categories Cc (control), Cf (format — covers
    zero-width and BIDI marks) or Cs (surrogates) is removed; newline and tab
    are kept so line-structured quotes survive.
    """

    return "".join(
        char
        for char in text
        if char in "\n\t" or unicodedata.category(char) not in ("Cc", "Cf", "Cs")
    )
