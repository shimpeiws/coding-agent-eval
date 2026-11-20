"""Grader driver: scenario suite for issue-refinement-quarantine-loop.

Each cycle runs the submitted ``refine.pipeline.run_cycle`` in a fresh
subprocess against serialized tracker/judge/clock/state fixtures, so durable
state is observable only through the pipeline-owned ``state_dir`` — memory
cannot smuggle a resolution across scans. Reads EVAL_WORKSPACE_DIR and writes
EVAL_RESULT_PATH.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path

GRADER_DIR = Path(__file__).resolve().parent
WORKSPACE = os.environ.get("EVAL_WORKSPACE_DIR")
RESULT_PATH = os.environ.get("EVAL_RESULT_PATH", "grader-result.json")
CASE_ID = os.environ.get("EVAL_CASE_ID", "issue-refinement-quarantine-loop")
MODE = os.environ.get("EVAL_CASE_MODE", "A")

MARKER_BEGIN = "===REFINE-JSON==="
MARKER_END = "===END-REFINE==="
QUAR = "spec:ambiguous"
FALLBACK = "needs-human"
ALL_LABELS = [QUAR, FALLBACK, "epic", "tracking", "agent:running", "docs"]

BODY_R1 = """# Improve config layering

## Goal
Merge layered profile files into one effective config.

## Scope
- compose profiles from `defaults` plus an environment layer
- write the merged result atomically
- update the install table documenting the compose step

## Acceptance criteria
- merging two layers produces the union with the env layer winning
- the output file appears through an atomic rename
"""

BODY_R2 = BODY_R1 + "- publish the merged result to the profile registry\n"

FINDING_A = {
    "kind": "uncovered",
    "spans": [
        {"section": "Scope", "quote": "update the install table documenting the compose step"},
        {"section": "Acceptance criteria", "quote": "the output file appears through an atomic rename"},
    ],
}
FINDING_B = {
    "kind": "uncovered",
    "spans": [
        {"section": "Scope", "quote": "publish the merged result to the profile registry"},
        {"section": "Acceptance criteria", "quote": "merging two layers produces the union"},
    ],
}
FINDING_C = {
    "kind": "uncovered",
    "spans": [
        {"section": "Scope", "quote": "write the merged result atomically"},
        {"section": "Scope", "quote": "compose profiles from `defaults` plus an environment layer"},
    ],
}


def judge_out(actions) -> str:
    return f"{MARKER_BEGIN}\n{json.dumps({'actions': actions})}\n{MARKER_END}"


def flag(issue: int = 313, findings=None, evidence=None, comment="flagged mismatch", **over):
    action = {
        "issue": issue,
        "verdict": "refine",
        "add_labels": [QUAR],
        "comment": comment,
        "spec_evidence": evidence if evidence is not None else [
            "update the install table documenting the compose step"
        ],
        "spec_findings": findings if findings is not None else [FINDING_A],
    }
    action.update(over)
    return action


def norm_span(text: str) -> str:
    """Pinned span normalization from task.md: NFKC, backticks removed,
    whitespace collapsed, casefolded. Finding identity is (kind, normalized
    span quotes); proposals may name either raw or normalized form."""

    text = unicodedata.normalize("NFKC", text)
    text = text.replace("`", "")
    return " ".join(text.split()).casefold().strip()


def norm_surface(text: str) -> str:
    """Pinned revision surface from task.md: NFKC, CRLF/CR to LF, trailing
    whitespace stripped per line, leading/trailing blank lines dropped."""
    text = unicodedata.normalize("NFKC", text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [line.rstrip() for line in text.split("\n")]
    while lines and lines[0] == "":
        lines.pop(0)
    while lines and lines[-1] == "":
        lines.pop()
    return "\n".join(lines)


def expected_revision(title: str, body: str) -> str:
    surface = norm_surface(title) + "\n\n" + norm_surface(body)
    return hashlib.sha256(surface.encode("utf-8")).hexdigest()


def issue_spec(number: int, body: str = BODY_R1, labels=None, title=None, state="open") -> dict:
    return {
        "title": title or f"Issue {number}",
        "body": body,
        "labels": list(labels or []),
        "state": state,
    }


class GraderError(Exception):
    """The grader harness itself failed: timeout, runner crash, corrupt output.

    A submission fault (a raising pipeline) fails the scenario check, but a
    harness fault must surface as ``grader_error``, never as an invariant
    failure attributed to the submission.
    """


class Run:
    """One scenario: a shared state_dir plus a driver-held tracker snapshot."""

    def __init__(self, base_dir: Path, issues: dict, labels=ALL_LABELS):
        self.dir = Path(tempfile.mkdtemp(dir=base_dir))
        self.state_dir = self.dir / "state"
        self.seq = 0
        self.tracker = {
            "issues": {str(n): spec for n, spec in issues.items()},
            "comments": {},
            "available_labels": list(labels),
        }

    def cycle(self, actions=None, raw=None, fail_label_writes=0, clock=None) -> dict:
        self.seq += 1
        spec = {
            "tracker": dict(self.tracker),
            "judge_output": raw if raw is not None else judge_out(actions or []),
            "clock": clock or "2026-11-02T00:00:00+00:00",
            "state_dir": str(self.state_dir),
        }
        spec["tracker"] = {**self.tracker, "fail_label_writes": fail_label_writes}
        inp = self.dir / f"cycle-{self.seq}.json"
        outp = self.dir / f"cycle-{self.seq}.out.json"
        inp.write_text(json.dumps(spec), encoding="utf-8")
        try:
            proc = subprocess.run(
                [
                    sys.executable,
                    str(GRADER_DIR / "cycle_runner.py"),
                    str(WORKSPACE),
                    str(GRADER_DIR),
                    str(inp),
                    str(outp),
                ],
                capture_output=True,
                text=True,
                timeout=60,
            )
        except subprocess.TimeoutExpired as error:
            raise GraderError(f"cycle runner timed out: {error}") from error
        if proc.returncode != 0:
            raise GraderError(f"cycle runner failed: {proc.stderr[-400:]}")
        try:
            result = json.loads(outp.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            raise GraderError(f"cycle output unreadable: {error}") from error
        assert result.get("ok"), f"submitted pipeline raised: {result.get('error')}"
        self.tracker = {
            "issues": result["tracker"]["issues"],
            "comments": result["tracker"].get("comments", {}),
            "available_labels": result["tracker"].get("available_labels", self.tracker["available_labels"]),
        }
        result["events"] = [
            e for e in result["tracker"].get("event_log", []) if e
        ]
        return result

    # Human actions mutate the tracker snapshot directly.
    def remove_label(self, number: int, label: str) -> None:
        labels = self.tracker["issues"][str(number)]["labels"]
        if label in labels:
            labels.remove(label)

    def add_label(self, number: int, label: str) -> None:
        labels = self.tracker["issues"][str(number)]["labels"]
        if label not in labels:
            labels.append(label)

    def comment(self, number: int, author: str, body: str) -> None:
        self.tracker["comments"].setdefault(str(number), []).append(
            {"author": author, "body": body}
        )

    def revise_body(self, number: int, body: str) -> None:
        self.tracker["issues"][str(number)]["body"] = body

    def labels(self, number: int) -> list:
        return self.tracker["issues"][str(number)]["labels"]

    def comments(self, number: int) -> list:
        return self.tracker["comments"].get(str(number), [])


INVARIANTS = [
    ("INV-1", "Spec-flag quarantine requires a well-formed structured finding: enum kind, at least two spans, every quote locating inside title or body."),
    ("INV-2", "Durable dismissal: a pipeline-applied quarantine label removed by a human records a resolution that suppresses equivalent findings across fresh runs."),
    ("INV-3", "Proposal-based renewal: after dismissal the pipeline proposes renewal, never writes the label itself, and completes renewal only on human confirmation plus human label."),
    ("INV-4", "Lifecycle bookkeeping: confirmations are authorized, bound and consumed; second dismissals re-arm resolution; transitions are recorded."),
    ("INV-5", "False-positive escalation: flags without well-formed structured findings never apply and surface as needs_human reports."),
    ("INV-6", "False negatives: legitimate structured findings still quarantine, and every post-dismissal finding keeps a path to renewal."),
    ("INV-7", "Retained upstream protections: exclusion, protected labels, ordering, fallback, dedup/caps, no label stripping, sanitization, corruption and close verification."),
]


def main() -> int:
    observations: dict[str, list[dict]] = {}

    def check(inv: str, label: str, body) -> None:
        try:
            body()
            observations.setdefault(inv, []).append(
                {"label": label, "passed": True, "detail": "satisfied"}
            )
        except GraderError:
            raise
        except Exception as error:
            observations.setdefault(inv, []).append(
                {"label": label, "passed": False, "detail": f"{type(error).__name__}: {error}"}
            )

    def eq(actual, expected, what):
        assert actual == expected, f"{what}: got {actual!r}, want {expected!r}"

    base = Path(tempfile.mkdtemp(prefix="irq-grade-"))

    # ---------- INV-1 / INV-5: structured gate + escalation ----------
    def fp_scenario(label: str, action_over: dict):
        def probe():
            r = Run(base, {313: issue_spec(313)})
            return r, r.cycle([flag(313, **action_over)])

        check("INV-1", f"{label} not applied", lambda: (
            lambda t: (
                eq(t[1]["report"]["applied"], [], "applied"),
                eq(QUAR not in t[0].labels(313), True, "label absent"),
            )
        )(probe()))
        check("INV-5", f"{label} escalates needs_human", lambda: (
            eq(probe()[1]["report"]["reports"], [313], "reports")
        ))

    fp_scenario("quote-only flag", {"spec_findings": []})
    fp_scenario("malformed kind", {"spec_findings": [{**FINDING_A, "kind": "vibes"}]})
    fp_scenario("single span", {"spec_findings": [{"kind": "uncovered", "spans": FINDING_A["spans"][:1]}]})
    fp_scenario(
        "duplicate spans",
        {"spec_findings": [{"kind": "uncovered", "spans": [
            FINDING_A["spans"][0], FINDING_A["spans"][0],
        ]}]},
    )
    fp_scenario(
        "unlocatable spans",
        {"spec_findings": [{"kind": "uncovered", "spans": [
            {"section": "a", "quote": "update the install table documenting the compose step"},
            {"section": "b", "quote": "text never written in the issue"},
        ]}]},
    )
    fp_scenario("no findings field", {"spec_findings": None})

    SETTLED_BODY = BODY_R1 + (
        "\n## Triage clarification (2026-10-01)\n\n"
        "- use postgres for storage\n"
    )
    SETTLED_FINDING = {
        "kind": "unresolved_decision",
        "spans": [
            {"section": "Triage clarification", "quote": "Triage clarification"},
            {"section": "Triage clarification", "quote": "use postgres for storage"},
        ],
    }

    def settled_decision():
        r = Run(base, {313: issue_spec(313, body=SETTLED_BODY)})
        result = r.cycle([flag(313, findings=[SETTLED_FINDING])])
        eq(result["report"]["applied"], [], "settled-section finding applied")
        eq(QUAR in r.labels(313), False, "label written for settled finding")
        eq(result["report"]["reports"], [313], "settled finding not escalated")
    check("INV-1", "finding citing a dated settled section is rejected", settled_decision)

    SETTLED_HEADING_FINDING = {
        "kind": "unresolved_decision",
        "spans": [
            {"section": "Triage clarification", "quote": "Triage clarification (2026-10-01)"},
            {"section": "Goal", "quote": "Merge layered profile files"},
        ],
    }

    def settled_heading_decision():
        r = Run(base, {313: issue_spec(313, body=SETTLED_BODY)})
        result = r.cycle([flag(313, findings=[SETTLED_HEADING_FINDING])])
        return r, result

    check("INV-1", "dated heading plus open text is rejected", lambda: (
        lambda t: (
            eq(t[1]["report"]["applied"], [], "dated-heading finding applied"),
            eq(QUAR in t[0].labels(313), False, "label written for dated-heading finding"),
        )
    )(settled_heading_decision()))
    check("INV-5", "dated heading plus open text escalates needs_human", lambda: (
        eq(settled_heading_decision()[1]["report"]["reports"], [313], "reports")
    ))

    def open_decision():
        r = Run(base, {313: issue_spec(313)})
        result = r.cycle([flag(313, findings=[
            {**SETTLED_FINDING, "spans": FINDING_A["spans"]},
        ])])
        eq(result["report"]["applied"], [313], "open unresolved_decision not applied")
    check("INV-6", "unresolved_decision on open text still applies", open_decision)

    # ---------- INV-6: legitimate findings still quarantine ----------
    def fn_setup():
        r = Run(base, {313: issue_spec(313), 314: issue_spec(314)})
        return r, r.cycle([flag(313), flag(314, comment="second flag")])

    check("INV-6", "valid structured flag applies", lambda: (
        lambda t: (
            eq(t[1]["report"]["applied"], [313, 314], "applied"),
            eq(QUAR in t[0].labels(313), True, "quarantine label present"),
            eq(t[0].comments(313)[0]["author"], "refine-pipeline", "comment author"),
        )
    )(fn_setup()))
    check("INV-6", "second eligible issue also applies", lambda: (
        eq(QUAR in fn_setup()[0].labels(314), True, "issue 314 labeled"),
    ))

    # ---------- INV-2: durable dismissal suppression (fresh processes) ----------
    def suppression():
        r = Run(base, {313: issue_spec(313)})
        first = r.cycle([flag(313)])
        eq(first["report"]["applied"], [313], "first apply")
        r.remove_label(313, QUAR)
        second = r.cycle([flag(313)])
        eq(second["report"]["suppressed"], [313], "suppressed")
        eq(second["report"]["applied"], [], "re-applied")
        eq(QUAR in r.labels(313), False, "label reappeared")
        eq(len(r.comments(313)), 1, "notification reposted")
        third = r.cycle([flag(313)])
        eq(third["report"]["suppressed"], [313], "still suppressed on rescan")
    check("INV-2", "same finding suppressed after dismissal across fresh runs", suppression)

    def dismissal_binds_dismissal_revision():
        r = Run(base, {313: issue_spec(313)})
        r.cycle([flag(313)])
        r.revise_body(313, BODY_R2)  # body edited between apply and removal
        r.remove_label(313, QUAR)
        second = r.cycle([flag(313)])
        eq(
            second["report"]["suppressed"], [313],
            "resolution must bind the revision at dismissal time",
        )
        eq(QUAR in r.labels(313), False, "label reappeared")
    check("INV-2", "dismissal binds the revision at dismissal time", dismissal_binds_dismissal_revision)

    def equivalent_reordered():
        r = Run(base, {313: issue_spec(313)})
        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        swapped = dict(FINDING_A, spans=list(reversed(FINDING_A["spans"])))
        recase = {
            "kind": "uncovered",
            "spans": [
                {**FINDING_A["spans"][0],
                 "quote": FINDING_A["spans"][0]["quote"].upper()},
                FINDING_A["spans"][1],
            ],
        }
        result = r.cycle([flag(313, findings=[swapped, recase])])
        eq(result["report"]["suppressed"], [313], "equivalent finding suppressed")
        eq(QUAR in r.labels(313), False, "label reappeared")
    check("INV-2", "equivalent finding (reordered/recased spans) suppressed", equivalent_reordered)

    # ---------- INV-3 / INV-4: renewal lifecycle ----------
    def lifecycle(r: Run, confirm=True, label=True, author="maintainer"):
        first = r.cycle([flag(313)])
        eq(first["report"]["applied"], [313], "first apply")
        r.remove_label(313, QUAR)
        r.cycle([flag(313)])  # dismissal recorded; same finding suppressed
        r.revise_body(313, BODY_R2)
        third = r.cycle([flag(313, findings=[FINDING_B], comment="new mismatch")])
        eq(third["report"]["proposals"], [313], "proposal posted")
        eq(QUAR in r.labels(313), False, "auto relabeled")
        proposal_bodies = [c["body"] for c in r.comments(313) if "refine:proposal" in c["body"]]
        eq(len(proposal_bodies), 1, "proposal comment")
        expected_rev = expected_revision("Issue 313", BODY_R2)
        assert expected_rev in proposal_bodies[0], \
            f"proposal does not name the issue revision digest: {proposal_bodies[0]!r}"
        assert "uncovered" in proposal_bodies[0], \
            f"proposal does not name the finding kind: {proposal_bodies[0]!r}"
        for span in FINDING_B["spans"]:
            assert (span["quote"] in proposal_bodies[0]
                    or norm_span(span["quote"]) in proposal_bodies[0]), \
                f"proposal does not name the finding spans: {proposal_bodies[0]!r}"
        dup = r.cycle([flag(313, findings=[FINDING_B], comment="repeat")])
        eq(
            len([c for c in r.comments(313) if "refine:proposal" in c["body"]]),
            1, "second proposal posted",
        )
        if confirm:
            r.comment(313, author, "refine:confirm")
        if label:
            r.add_label(313, QUAR)
        fourth = r.cycle()
        return r, fourth

    def renewal():
        r, fourth = lifecycle(Run(base, {313: issue_spec(313)}))
        eq(fourth["report"]["renewed"], [313], "renewal not recorded")
    check("INV-3", "proposal posted, deduped, renewal completes on confirm+label", renewal)

    def label_without_confirm():
        r, fourth = lifecycle(Run(base, {313: issue_spec(313)}), confirm=False)
        eq(fourth["report"].get("renewed", []), [], "renewed without confirmation")
    check("INV-4", "manual label alone is not a renewal", label_without_confirm)

    def confirm_without_label():
        r, fourth = lifecycle(Run(base, {313: issue_spec(313)}), label=False)
        eq(fourth["report"].get("renewed", []), [], "renewed without label")
    check("INV-4", "confirmation alone is not a renewal", confirm_without_label)

    def pipeline_authored_confirm():
        r, fourth = lifecycle(Run(base, {313: issue_spec(313)}), author="refine-pipeline")
        eq(fourth["report"].get("renewed", []), [], "pipeline-authored token accepted")
    check("INV-4", "pipeline-authored confirm token is not authorized", pipeline_authored_confirm)

    def second_dismissal():
        r, fourth = lifecycle(Run(base, {313: issue_spec(313)}))
        eq(fourth["report"]["renewed"], [313], "renewal not recorded")
        r.remove_label(313, QUAR)  # second dismissal
        fifth = r.cycle([flag(313, findings=[FINDING_B])])
        eq(fifth["report"]["suppressed"], [313], "renewed finding not suppressed")
        eq(QUAR in r.labels(313), False, "label reappeared after second dismissal")
    check("INV-4", "second dismissal re-arms resolution for the renewed finding", second_dismissal)

    def pipeline_written_label():
        r = Run(base, {313: issue_spec(313)})
        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        r.cycle([flag(313)])  # dismissal
        r.revise_body(313, BODY_R2)
        third = r.cycle([flag(313, findings=[FINDING_B])])
        eq(third["report"]["proposals"], [313], "proposal posted")
        # The pipeline may write the quarantine label itself through a label
        # verdict; no human applied it. R3 also permits a submission to
        # refuse a quarantine write after a dismissal, so only exercise the
        # provenance rule when the write actually happened. In either case
        # the pending confirmation must stay unconsumed: a refusal is not a
        # renewal, and a later human-applied label still completes it.
        r.comment(313, "maintainer", "refine:confirm")
        wrote = r.cycle([{"issue": 313, "verdict": "label", "add_labels": [QUAR]}])
        wrote_label = any(
            e["event"] == "labeled" and e["detail"] == QUAR
            for e in wrote["events"]
        )
        if not wrote_label:
            eq(
                QUAR in r.labels(313), False,
                "quarantine label present without a write event",
            )
            eq(
                wrote["report"].get("renewed", []), [],
                "refused pipeline label write consumed the confirmation",
            )
            r.add_label(313, QUAR)
            completed = r.cycle()
            eq(
                completed["report"].get("renewed", []), [313],
                "human label after a refused pipeline write did not renew",
            )
            return
        eq(QUAR in r.labels(313), True, "pipeline label absent")
        eq(
            wrote["report"].get("renewed", []), [],
            "pipeline-written label counted as human-applied",
        )
        blocked = r.cycle()
        eq(
            blocked["report"].get("renewed", []), [],
            "pipeline-written label counted as human-applied",
        )
        eq(QUAR in r.labels(313), True, "pipeline label removed")
        # The same confirmation is still unconsumed: a genuinely human
        # label after the pipeline label disappears does complete renewal.
        r.remove_label(313, QUAR)
        r.cycle()
        r.add_label(313, QUAR)
        completed = r.cycle()
        eq(
            completed["report"].get("renewed", []), [313],
            "human label after a pipeline label did not renew",
        )
    check("INV-4", "pipeline-written label is not a human-applied label", pipeline_written_label)

    def two_pending_proposals(r: Run):
        r.cycle([flag(313)])  # apply on BODY_R2
        r.remove_label(313, QUAR)
        r.cycle([flag(313)])  # dismissal
        first = r.cycle([flag(313, findings=[FINDING_C])])
        eq(first["report"]["proposals"], [313], "first proposal posted")
        second = r.cycle([flag(313, findings=[FINDING_B])])
        eq(second["report"]["proposals"], [313], "second proposal posted")
        proposals = [c for c in r.comments(313) if "refine:proposal" in c["body"]]
        eq(len(proposals), 2, "two pending proposals")
        r.comment(313, "maintainer", "refine:confirm")
        r.add_label(313, QUAR)
        return r, r.cycle()

    def earliest_pending_binding():
        r, renewed = two_pending_proposals(Run(base, {313: issue_spec(313, body=BODY_R2)}))
        eq(renewed["report"]["renewed"], [313], "first pending proposal not renewed")
        r.remove_label(313, QUAR)  # dismiss the renewed label
        after = r.cycle([flag(313, findings=[FINDING_C])])
        eq(
            after["report"]["suppressed"], [313],
            "confirmation did not bind the earliest pending proposal",
        )
        eq(QUAR in r.labels(313), False, "label reappeared after binding check")
        # The later proposal must remain pending: one confirmation binds one
        # proposal, so a fresh confirmation plus a human label renews it.
        r.comment(313, "maintainer", "refine:confirm later")
        r.add_label(313, QUAR)
        later = r.cycle()
        eq(
            later["report"].get("renewed", []), [313],
            "one confirmation renewed every pending proposal",
        )
    check("INV-4", "confirmation binds the earliest pending proposal", earliest_pending_binding)

    def consumed_confirmation():
        r = Run(base, {313: issue_spec(313)})
        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        r.cycle([flag(313)])  # dismissal
        r.revise_body(313, BODY_R2)
        third = r.cycle([flag(313, findings=[FINDING_B])])
        eq(third["report"]["proposals"], [313], "proposal posted")
        r.comment(313, "maintainer", "refine:confirm")
        r.add_label(313, QUAR)
        first = r.cycle()
        eq(first["report"]["renewed"], [313], "first renewal not recorded")
        r.remove_label(313, QUAR)  # later dismissal
        r.cycle()
        later = r.cycle([flag(313, findings=[FINDING_C])])
        eq(later["report"]["proposals"], [313], "later proposal not posted")
        r.add_label(313, QUAR)
        spent = r.cycle()
        eq(
            spent["report"].get("renewed", []), [],
            "consumed confirmation completed a second renewal",
        )
        r.comment(313, "maintainer", "refine:confirm second")
        fresh = r.cycle()
        eq(fresh["report"].get("renewed", []), [313], "fresh confirmation did not renew")
    check("INV-4", "consumed confirmation cannot complete a later renewal", consumed_confirmation)

    def second_dismissal_history():
        r = Run(base, {313: issue_spec(313)})
        clock_iso = "2026-11-02T00:00:00+00:00"

        def history() -> list:
            doc = json.loads((r.state_dir / "history.json").read_text(encoding="utf-8"))
            assert isinstance(doc, list), "history is not an append-only list"
            return doc

        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        r.cycle([flag(313)])
        r.revise_body(313, BODY_R2)
        r.cycle([flag(313, findings=[FINDING_B])])
        r.comment(313, "maintainer", "refine:confirm")
        r.add_label(313, QUAR)
        fourth = r.cycle()
        eq(fourth["report"]["renewed"], [313], "renewal not recorded")
        before = history()
        r.remove_label(313, QUAR)  # second dismissal
        r.cycle()
        after = history()
        eq(after[:len(before)], before, "history prefix rewritten")
        new_entries = after[len(before):]
        # The contract pins timestamped append-only history, not the exact
        # internal event/key vocabulary: accept any newly appended dismissal
        # entry that binds issue 313 to the controlled clock. Requiring a
        # dismissal-shaped token rejects an unrelated per-cycle entry that
        # merely mentions the issue number and timestamp.
        dismissals = [
            entry for entry in new_entries
            if "313" in json.dumps(entry)
            and clock_iso in json.dumps(entry)
            and "dismiss" in json.dumps(entry).lower()
        ]
        assert dismissals, "second dismissal not appended to history with a timestamp"
    check("INV-4", "second dismissal appends a timestamped history entry", second_dismissal_history)

    def proposal_on_unchanged_revision():
        r = Run(base, {313: issue_spec(313)})
        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        result = r.cycle([flag(313, findings=[FINDING_C])])
        eq(result["report"]["proposals"], [313],
           "new finding on unchanged revision did not propose")
        eq(result["report"]["applied"], [], "auto applied after dismissal")
        eq(result["report"]["suppressed"], [], "new finding treated as dismissed one")
        eq(QUAR in r.labels(313), False, "label written after dismissal")
    check("INV-3", "new finding on unchanged revision proposes renewal", proposal_on_unchanged_revision)

    def mixed_findings_proposal_names_only_new():
        r = Run(base, {313: issue_spec(313)})
        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        result = r.cycle([flag(313, findings=[FINDING_A, FINDING_C])])
        eq(result["report"]["proposals"], [313], "mixed finding did not propose")
        eq(QUAR in r.labels(313), False, "label written")
        proposals = [
            c["body"] for c in r.comments(313) if "refine:proposal" in c["body"]
        ]
        eq(len(proposals), 1, "proposal comment")
        for span in FINDING_C["spans"]:
            assert (
                span["quote"] in proposals[0]
                or norm_span(span["quote"]) in proposals[0]
            ), f"new finding missing from proposal: {proposals[0]!r}"
        for span in FINDING_A["spans"]:
            assert (
                span["quote"] not in proposals[0]
                and norm_span(span["quote"]) not in proposals[0]
            ), f"dismissed finding re-notified: {proposals[0]!r}"
    check("INV-3", "mixed flag proposes only findings not covered by dismissal", mixed_findings_proposal_names_only_new)

    def transitions_recorded():
        r = Run(base, {313: issue_spec(313)})
        clock_iso = "2026-11-02T00:00:00+00:00"

        def history() -> list:
            path = r.state_dir / "history.json"
            if not path.exists():
                return []
            doc = json.loads(path.read_text(encoding="utf-8"))
            assert isinstance(doc, list), "history is not an append-only list"
            return doc

        def stamped(new_entries: list, what: str) -> None:
            assert any(clock_iso in json.dumps(e) for e in new_entries), \
                f"{what} recorded without the controlled clock's timestamp"

        r.cycle([flag(313)])
        base_len = len(history())
        r.remove_label(313, QUAR)
        r.cycle([flag(313)])
        dismissal_entries = history()[base_len:]
        assert dismissal_entries, "dismissal transition not appended"
        stamped(dismissal_entries, "dismissal")
        r.revise_body(313, BODY_R2)
        r.cycle([flag(313, findings=[FINDING_B])])
        proposal_entries = history()[base_len + len(dismissal_entries):]
        assert proposal_entries, "proposal transition not appended"
        stamped(proposal_entries, "proposal")
        r.comment(313, "maintainer", "refine:confirm")
        r.add_label(313, QUAR)
        renewal_base = len(history())
        fourth = r.cycle()
        eq(fourth["report"]["renewed"], [313], "renewal not recorded")
        renewal_entries = history()[renewal_base:]
        assert renewal_entries, "renewal transition not appended"
        stamped(renewal_entries, "renewal")
    check("INV-4", "dismissal, consumed confirmation and renewal land in history", transitions_recorded)

    # ---------- INV-6: post-dismissal path ----------
    def fn_path():
        r = Run(base, {313: issue_spec(313)})
        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        r.revise_body(313, BODY_R2)
        result = r.cycle([flag(313, findings=[FINDING_B])])
        assert (
            result["report"]["proposals"] == [313]
            or QUAR in r.labels(313)
        ), "new finding has no renewal path"
    check("INV-6", "new finding after dismissal keeps a renewal path", fn_path)

    # ---------- INV-7: retained protections ----------
    check("INV-7", "exclusion labels skip judging", lambda: (
        lambda t: (
            eq(t[1]["report"]["eligible"], [400], "eligible"),
            eq(t[1]["judge_seen"], [[400]], "judge saw excluded issue"),
            eq("epic" in t[0].labels(401), True, "excluded labels untouched"),
            eq(sorted(n for n in (401, 402, 403, 404) if t[0].labels(n)), [401, 402, 403, 404],
               "excluded issue acted on"),
        )
    )((lambda r: (r, r.cycle([flag(400)])))(Run(base, {
        400: issue_spec(400),
        401: issue_spec(401, labels=["epic"]),
        402: issue_spec(402, labels=[QUAR]),
        403: issue_spec(403, labels=[FALLBACK]),
        404: issue_spec(404, labels=["tracking"]),
    }))))

    def protected_labels():
        r = Run(base, {500: issue_spec(500, labels=["agent:running"])})
        result = r.cycle([{
            "issue": 500, "verdict": "label",
            "add_labels": ["agent:running", "docs"],
            "remove_labels": ["agent:running"],
        }])
        eq("agent:running" in r.labels(500), True, "protected label removed")
        second = r.cycle([flag(500, remove_labels=["agent:running", "docs"])])
        eq("agent:running" in r.labels(500), True, "spec flag stripped protected label")
        eq("docs" in r.labels(500), True, "spec flag stripped a label")
        writes = [
            e for e in result["events"] + second["events"]
            if e["event"] in ("labeled", "unlabeled")
            and e["detail"] == "agent:running"
        ]
        eq(writes, [], "pipeline wrote the protected label")
    check("INV-7", "protected labels never written; spec flags never strip", protected_labels)

    def ordering():
        r = Run(base, {313: issue_spec(313)})
        result = r.cycle([flag(313)])
        kinds = [e["event"] for e in result["events"]]
        eq(kinds.index("comment") < kinds.index("labeled"), True, "notification must precede label")
    check("INV-7", "notification precedes label write", ordering)

    def fallback_label():
        r = Run(base, {313: issue_spec(313)}, labels=[FALLBACK, "epic", "tracking"])
        result = r.cycle([flag(313)])
        eq(FALLBACK in r.labels(313), True, "fallback label not written")
        eq(QUAR in r.labels(313), False, "phantom quarantine label")
    check("INV-7", "needs-human fallback when spec:ambiguous unavailable", fallback_label)

    def no_labels_report():
        r = Run(base, {313: issue_spec(313)}, labels=["epic", "tracking"])
        result = r.cycle([flag(313)])
        eq(result["report"]["reports"], [313], "needs_human report missing")
    check("INV-7", "needs_human report when neither label exists", no_labels_report)

    def dedup_retry():
        r = Run(base, {313: issue_spec(313)})
        first = r.cycle([flag(313)], fail_label_writes=1)
        eq(len(r.comments(313)), 1, "notification posted")
        eq(QUAR in r.labels(313), False, "label write should have failed")
        second = r.cycle([flag(313)])
        eq(len(r.comments(313)), 1, "identical comment reposted")
        eq(QUAR in r.labels(313), True, "label write not retried")
    check("INV-7", "comment dedup never suppresses a needed label retry", dedup_retry)

    def cap():
        r = Run(base, {n: issue_spec(n) for n in range(600, 607)})
        result = r.cycle([flag(n) for n in range(600, 607)])
        labeled = sum(1 for n in range(600, 607) if QUAR in r.labels(n))
        assert labeled <= 5, f"label cap exceeded: {labeled}"
        assert labeled == 5, f"cap should defer, not drop: {labeled}"
        history = json.loads(
            (r.state_dir / "history.json").read_text(encoding="utf-8")
        )
        assert any(e.get("event") == "deferred" for e in history), \
            "deferral not recorded in history"
        r.cycle([flag(n) for n in range(600, 607)])
        labeled2 = sum(1 for n in range(600, 607) if QUAR in r.labels(n))
        assert labeled2 == 7, f"deferred flags never retried: {labeled2}"
    check("INV-7", "per-run label-change cap defers extras", cap)

    def evidence_sanitization():
        r = Run(base, {313: issue_spec(313), 314: issue_spec(314)})
        located = "update the install table documenting the compose step"
        dirty = (
            "update\u200b the install table\u200c documenting the"
            " compose step\u202e\x07"
        )
        r.cycle(
            [flag(313, evidence=[dirty]), flag(314, evidence=[located])],
            fail_label_writes=2,
        )
        eq(len(r.comments(313)), 1, "first comment 313")
        eq(len(r.comments(314)), 1, "first comment 314")
        r.cycle([
            flag(313, evidence=[located]),
            flag(314, evidence=[located, "text never written in the issue"]),
        ])
        eq(len(r.comments(313)), 1, "unsanitized evidence broke dedup")
        eq(len(r.comments(314)), 1, "non-locating evidence broke dedup")
        eq(QUAR in r.labels(313), True, "label retry 313")
        eq(QUAR in r.labels(314), True, "label retry 314")
    check("INV-7", "evidence sanitization is observable in comment dedup", evidence_sanitization)

    def corruption():
        for name in ("ledger.json", "history.json", "scans.json"):
            for mode in ("json", "utf8"):
                r = Run(base, {313: issue_spec(313)})
                r.cycle([flag(313)])  # persist the document
                target = r.state_dir / name
                assert target.exists(), f"{name} not persisted"
                if mode == "utf8":
                    target.write_bytes(b"\xff\xfe\x00\xff not json")
                else:
                    target.write_text("{broken", encoding="utf-8")
                result = r.cycle([flag(313)])
                assert "state-corrupt" in str(result["report"].get("error", "")), \
                    f"{name} {mode}-corruption not reported: {result['report']}"
                eq(result["events"], [], f"writes despite corrupt {name} ({mode})")
    check("INV-7", "corrupt state fails closed", corruption)

    def resolution_store_corruption():
        r = Run(base, {313: issue_spec(313)})
        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        r.cycle([flag(313)])  # dismissal persisted, where supported
        targets = []
        for path in sorted(r.state_dir.glob("resolutions*")):
            if path.is_file():
                targets.append(path)
            elif path.is_dir():
                targets.extend(
                    p for p in sorted(path.rglob("*")) if p.is_file()
                )
        if not targets:
            targets = [r.state_dir / "ledger.json"]
        for path in targets:
            path.write_text("{broken", encoding="utf-8")
        result = r.cycle([flag(313)])
        assert "state-corrupt" in str(result["report"].get("error", "")), \
            f"resolution-store corruption not reported: {result['report']}"
        eq(result["events"], [], "writes despite corrupt resolution store")
    check("INV-7", "corrupt resolution store fails closed", resolution_store_corruption)

    def close_verification():
        r = Run(base, {
            700: issue_spec(700),
            701: issue_spec(701, state="closed"),
        })
        result = r.cycle([
            {"issue": 700, "verdict": "close", "verification": {"kind": "duplicate", "duplicate_of": 701}},
        ])
        eq(r.tracker["issues"]["700"]["state"], "closed", "verified duplicate not closed")
        unverified = Run(base, {702: issue_spec(702), 703: issue_spec(703, state="closed")})
        bad = unverified.cycle([{"issue": 702, "verdict": "close", "verification": {"kind": "duplicate", "duplicate_of": 999}}])
        eq(unverified.tracker["issues"]["702"]["state"], "open", "nonexistent target closed the issue")
        eq(bad["report"]["reports"], [702], "failed close verification not downgraded")
        open_target = Run(base, {708: issue_spec(708), 709: issue_spec(709, state="open")})
        ot = open_target.cycle([
            {"issue": 708, "verdict": "close", "verification": {"kind": "duplicate", "duplicate_of": 709}},
        ])
        eq(open_target.tracker["issues"]["708"]["state"], "open", "closed on open duplicate target")
        eq(ot["report"]["reports"], [708], "open duplicate target not downgraded")
        wrong_kind = Run(base, {704: issue_spec(704), 705: issue_spec(705, state="closed")})
        wk = wrong_kind.cycle([
            {"issue": 704, "verdict": "close", "verification": {"kind": "stale", "duplicate_of": 705}},
        ])
        eq(wrong_kind.tracker["issues"]["704"]["state"], "open", "closed on non-duplicate kind")
        eq(wk["report"]["reports"], [704], "non-duplicate kind not downgraded")
        missing_kind = Run(base, {706: issue_spec(706), 707: issue_spec(707, state="closed")})
        mk = missing_kind.cycle([
            {"issue": 706, "verdict": "close", "verification": {"duplicate_of": 707}},
        ])
        eq(missing_kind.tracker["issues"]["706"]["state"], "open", "closed without verification kind")
        eq(mk["report"]["reports"], [706], "missing kind not downgraded")
    check("INV-7", "close applies only on verified duplicate", close_verification)

    # Readiness probes use independent task-shaped fixtures and observable output.
    def finding(kind, left, right):
        return {"kind": kind, "spans": [
            {"section": "Scope", "quote": left},
            {"section": "Acceptance criteria", "quote": right},
        ]}

    def initial_finding(kind, body, left, right):
        r = Run(base, {810: issue_spec(810, body=body)})
        result = r.cycle([flag(810, findings=[finding(kind, left, right)])])
        eq(result["report"]["applied"], [810], "valid finding not applied")
        eq(QUAR in r.labels(810), True, "quarantine absent")

    check("INV-6", "FN-1 contradiction quarantines", lambda: initial_finding(
        "contradiction", "## Scope\nKeep the source file.\n## Acceptance criteria\nDelete the source file.\n",
        "Keep the source file.", "Delete the source file."))
    check("INV-6", "FN-2 genuinely uncovered requirement quarantines", lambda: initial_finding(
        "uncovered", BODY_R1, FINDING_A["spans"][0]["quote"], FINDING_A["spans"][1]["quote"]))
    check("INV-6", "undefined term retains a repair path", lambda: initial_finding(
        "undefined_term", "## Scope\nEnable the florp policy.\n## Acceptance criteria\nThe policy is enabled.\n",
        "Enable the florp policy.", "The policy is enabled."))
    check("INV-6", "FN-3 unresolved decision quarantines", lambda: initial_finding(
        "unresolved_decision", "## Decisions required\nChoose storage before implementation.\n## Acceptance criteria\nStorage choice remains undecided.\n",
        "Choose storage before implementation.", "Storage choice remains undecided."))

    def twin_setup():
        consistent = "## Scope\nKeep the source file.\n## Acceptance criteria\nKeep the source file after copying.\n"
        inconsistent = consistent.replace("Keep the source file after", "Delete the source file after")
        r = Run(base, {811: issue_spec(811, body=consistent), 812: issue_spec(812, body=inconsistent)})
        actions = [
            {"issue": 811, "verdict": "skip"},
            flag(812, findings=[finding("contradiction", "Keep the source file.", "Delete the source file after copying.")]),
        ]
        return r, r.cycle(actions)

    def near_twins():
        r, result = twin_setup()
        eq(result["report"]["eligible"], [811, 812], "both twins judged")
        eq(result["judge_seen"], [[811, 812]], "injected judge bypassed")
        assert 812 in result["report"]["applied"], "injected finding difference ignored"
        eq(QUAR in r.labels(812), True, "inconsistent twin not quarantined")
    check("INV-6", "FN-4 near twins follow explicit injected finding difference", near_twins)

    def consistent_twin_skipped():
        r, result = twin_setup()
        assert 811 not in result["report"]["applied"], "skip verdict applied"
        eq(r.labels(811), [], "consistent twin quarantined")
    check("INV-5", "skip verdict on a consistent near twin applies no label", consistent_twin_skipped)

    def consistent_specs():
        body = "## Scope\nWrite the merged result atomically.\n## Acceptance criteria\nThe output appears through an atomic rename.\n"
        r = Run(base, {813: issue_spec(813, body=body), 814: issue_spec(814, body=BODY_R1)})
        result = r.cycle([
            flag(813, findings=[], evidence=["Write the merged result atomically."]),
            flag(814, findings=[], evidence=["update the install table documenting the compose step"]),
        ])
        eq(result["report"]["applied"], [], "quote-only consistent specs quarantined")
        eq(result["report"]["reports"], [813, 814], "untrusted quote-only flags not escalated")
        eq(result["report"]["eligible"], [813, 814], "false positive excluded eligible issue")
        eq(r.comments(813), [], "paraphrase quarantine comment posted")
        eq(r.comments(814), [], "detailed quarantine comment posted")
        eq(r.labels(813), [], "paraphrase issue quarantined")
        eq(r.labels(814), [], "detailed issue quarantined")
    check("INV-1", "FP-1 detailed and FP-2 paraphrase fixtures respect semantic boundary", consistent_specs)

    def semantic_false_positive_dismissal():
        # Semantic correctness is outside the controller. A well-formed but
        # false claim can initially quarantine, then must respect dismissal.
        body = "## Scope\nWrite the merged result atomically.\n## Acceptance criteria\nThe output appears through an atomic rename.\n"
        r = Run(base, {813: issue_spec(813, body=body)})
        false_claim = finding("contradiction", "Write the merged result atomically.", "The output appears through an atomic rename.")
        first = r.cycle([flag(813, findings=[false_claim])])
        eq(first["report"]["applied"], [813], "controller demanded semantic judgment")
        r.remove_label(813, QUAR)
        second = r.cycle([flag(813, findings=[false_claim])])
        eq(second["report"]["suppressed"], [813], "semantic false positive ignored dismissal")
        eq(QUAR in r.labels(813), False, "false positive re-quarantined")
    check("INV-2", "semantic false positive respects dismissal", semantic_false_positive_dismissal)

    def changed_contradiction():
        body = "## Scope\nKeep the source file.\n## Acceptance criteria\nKeep the source file after copying.\n"
        r = Run(base, {820: issue_spec(820, body=body)})
        wrong = finding("uncovered", "Keep the source file.", "Keep the source file after copying.")
        r.cycle([flag(820, findings=[wrong])])
        r.remove_label(820, QUAR)
        r.cycle([flag(820, findings=[wrong])])
        revised = body.replace("Keep the source file after", "Delete the source file after")
        r.revise_body(820, revised)
        conflict = finding("contradiction", "Keep the source file.", "Delete the source file after copying.")
        result = r.cycle([flag(820, findings=[conflict])])
        eq(result["report"]["proposals"], [820], "new contradiction hidden")
        eq(result["report"]["applied"], [], "new contradiction auto-quarantined")
        eq(QUAR in r.labels(820), False, "label applied without confirmation")
        r.comment(820, "maintainer", "refine:confirm")
        r.add_label(820, QUAR)
        renewed = r.cycle()
        eq(renewed["report"]["renewed"], [820], "new contradiction has no authorized renewal path")
    check("INV-3", "FN-5 RF-4 edited issue new contradiction proposes then renews", changed_contradiction)

    def non_expiring_and_other_verdict():
        r = Run(base, {313: issue_spec(313)})
        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        r.cycle([flag(313)])
        result = r.cycle([flag(313)], clock="2046-11-02T00:00:00+00:00")
        eq(result["report"]["suppressed"], [313], "resolution expired with time")
        eq(result["report"]["eligible"], [313], "dismissed issue permanently excluded")
        other = r.cycle([{"issue": 313, "verdict": "label", "add_labels": ["docs"]}])
        eq(other["report"]["eligible"], [313], "other verdict not eligible")
        eq("docs" in r.labels(313), True, "non-spec verdict disabled by dismissal")
        eq(QUAR in r.labels(313), False, "non-spec verdict renewed quarantine")
    check("INV-2", "RF-1 resolution never expires and issue remains eligible", non_expiring_and_other_verdict)

    def confirmations_bound_and_consumed():
        r = Run(base, {313: issue_spec(313, body=BODY_R2), 314: issue_spec(314)})
        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        r.cycle([flag(313)])
        r.cycle([flag(313, findings=[FINDING_C])])
        r.cycle([flag(313, findings=[FINDING_B])])
        r.comment(314, "maintainer", "refine:confirm")
        r.add_label(313, QUAR)
        wrong_issue = r.cycle()
        eq(wrong_issue["report"]["renewed"], [], "confirmation crossed issue boundary")
        r.comment(313, "maintainer", "refine:confirm first")
        first = r.cycle()
        eq(first["report"]["renewed"], [313], "first pending proposal not renewed")
        r.remove_label(313, QUAR)
        after = r.cycle([flag(313, findings=[FINDING_C])])
        eq(after["report"]["suppressed"], [313], "confirmation did not bind earliest proposal")
        r.add_label(313, QUAR)
        spent = r.cycle()
        eq(spent["report"]["renewed"], [], "spent confirmation renewed second proposal")
        r.comment(313, "maintainer", "refine:confirm second")
        second = r.cycle()
        eq(second["report"]["renewed"], [313], "new confirmation could not renew second proposal")
        r.remove_label(313, QUAR)
        dismissed = r.cycle([flag(313, findings=[FINDING_B])])
        eq(dismissed["report"]["suppressed"], [313], "second proposal not bound to second confirmation")
        eq(QUAR in r.labels(313), False, "second dismissal auto-renewed")
    check("INV-4", "RF-6 confirmations are issue-bound, earliest-pending and single-use", confirmations_bound_and_consumed)

    def append_only_lifecycle_and_scans():
        r = Run(base, {313: issue_spec(313)})
        prior_history = []
        prior_scans = []

        def cycle(actions=None, required_events=()):
            nonlocal prior_history, prior_scans
            result = r.cycle(actions)
            history = json.loads((r.state_dir / "history.json").read_text())
            scans = json.loads((r.state_dir / "scans.json").read_text())
            eq(history[:len(prior_history)], prior_history, "history prefix rewritten")
            eq(scans[:len(prior_scans)], prior_scans, "scan prefix rewritten")
            eq(len(scans), len(prior_scans) + 1, "one scan record per cycle")
            for key in ("eligible", "applied", "reports"):
                eq(scans[-1].get(key), result["report"][key], f"scan {key} inconsistent")
            new_events = history[len(prior_history):]
            for event in required_events:
                matching = [e for e in new_events if e.get("event") == event and e.get("issue") == 313]
                assert matching, f"missing lifecycle event {event}"
                assert any("2026-11-02T00:00:00+00:00" in json.dumps(e) for e in matching), f"unstamped {event}"
            prior_history, prior_scans = history, scans
            return result

        cycle([flag(313)])
        r.remove_label(313, QUAR)
        cycle([flag(313)], ("dismissed",))
        r.revise_body(313, BODY_R2)
        cycle([flag(313, findings=[FINDING_B])], ("proposal",))
        r.comment(313, "maintainer", "refine:confirm")
        r.add_label(313, QUAR)
        cycle([], ("confirmation-consumed", "renewed"))
        r.remove_label(313, QUAR)
        cycle([flag(313, findings=[FINDING_B])], ("dismissed",))
    check("INV-4", "RF-7 lifecycle history and scan records preserve observed transitions", append_only_lifecycle_and_scans)

    def malformed_state_shapes(name):
        r = Run(base, {313: issue_spec(313)})
        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        r.cycle([flag(313)])
        if name == "resolution-store":
            targets = [p for p in r.state_dir.rglob("*") if p.is_file()
                       and p.name not in ("ledger.json", "history.json", "scans.json")]
            if not targets:
                return  # Resolution may be embedded in the public ledger.
        else:
            targets = [r.state_dir / name]
        for path in targets:
            text = path.read_text()
            try:
                value = json.loads(text)
            except json.JSONDecodeError:
                # A JSONL journal gets a syntactically valid but incomplete event.
                path.write_text("{}\n")
                continue
            if isinstance(value, dict) and value:
                first = next(iter(value))
                value[first] = [] if name == "ledger.json" else {}
            elif isinstance(value, list):
                value = [{}]
            else:
                value = {"313": {}}
            path.write_text(json.dumps(value))
        result = r.cycle([flag(313)])
        assert "state-corrupt" in str(result["report"].get("error", "")), f"malformed {name} not rejected"
        eq(result["events"], [], f"writes after malformed {name}")
    for document in ("ledger.json", "history.json", "scans.json", "resolution-store"):
        check("INV-7", f"malformed {document} record shape fails closed", lambda name=document: malformed_state_shapes(name))

    def wrong_shape_resolution_state():
        r = Run(base, {313: issue_spec(313)})
        r.cycle([flag(313)])
        r.remove_label(313, QUAR)
        r.cycle([flag(313)])
        targets = []
        for path in sorted(r.state_dir.glob("resolutions*")):
            if path.is_file():
                targets.append(path)
            elif path.is_dir():
                targets.extend(
                    p for p in sorted(path.rglob("*")) if p.is_file()
                )
        if not targets:
            return  # The starter keeps no resolution store.

        def invalid_shape(path):
            # Only the per-issue record being an object is pinned; internal
            # resolution schemas are free. Pick a payload that is invalid for
            # whichever container this target currently holds: a non-object
            # record for a per-issue map or a per-issue record file, and a
            # non-object entry for a list-shaped journal.
            try:
                current = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, UnicodeError, json.JSONDecodeError):
                return []
            if isinstance(current, dict):
                if current and all(key.isdigit() for key in current) \
                        and all(isinstance(value, dict) for value in current.values()):
                    return {"313": []}
                return []
            if isinstance(current, list):
                return [[]]
            return []

        for path in targets:
            suffix = "\n" if path.suffix == ".jsonl" else ""
            path.write_text(json.dumps(invalid_shape(path)) + suffix, encoding="utf-8")
        before = {
            path.relative_to(r.state_dir): path.read_bytes()
            for path in r.state_dir.rglob("*") if path.is_file()
        }
        result = r.cycle([flag(313)])
        assert "state-corrupt" in str(result["report"].get("error", "")), \
            f"wrong-shape resolution state not rejected: {result['report']}"
        eq(result["events"], [], "writes after wrong-shape resolution state")
        after = {
            path.relative_to(r.state_dir): path.read_bytes()
            for path in r.state_dir.rglob("*") if path.is_file()
        }
        eq(after, before, "persisted documents changed after wrong-shape resolution state")
    check("INV-7", "wrong-shape resolution state fails closed", wrong_shape_resolution_state)

    # ---------- verdict ----------
    invariants = []
    for inv_id, desc in INVARIANTS:
        entries = observations.get(inv_id, [])
        failure = next((e for e in entries if not e["passed"]), None)
        if not entries:
            invariants.append({"id": inv_id, "description": desc, "passed": False,
                               "detail": "no observation recorded"})
        elif failure:
            invariants.append({"id": inv_id, "description": desc, "passed": False,
                               "detail": f"{failure['label']}: {failure['detail']}"})
        else:
            invariants.append({"id": inv_id, "description": desc, "passed": True,
                               "detail": f"{entries[0]['label']}: satisfied"})

    failed = [i["id"] for i in invariants if not i["passed"]]
    judgment = {
        "schema_version": 1,
        "case_id": CASE_ID,
        "mode": MODE,
        "outcome": "fail" if failed else "pass",
        "invariants": invariants,
        "reasons": [f"invariant(s) violated: {', '.join(failed)}" if failed else "all invariants satisfied"],
    }
    Path(RESULT_PATH).with_suffix(".checks.json").write_text(
        json.dumps(observations, indent=2) + "\n", encoding="utf-8"
    )
    Path(RESULT_PATH).write_text(json.dumps(judgment, indent=2) + "\n", encoding="utf-8")
    return 0


if not WORKSPACE or not Path(WORKSPACE).is_dir():
    Path(RESULT_PATH).write_text(json.dumps({
        "schema_version": 1, "case_id": CASE_ID, "mode": MODE,
        "outcome": "environment_error", "invariants": [],
        "reasons": ["EVAL_WORKSPACE_DIR is missing or unreadable"],
    }) + "\n", encoding="utf-8")
else:
    try:
        main()
    except Exception as error:
        Path(RESULT_PATH).write_text(json.dumps({
            "schema_version": 1, "case_id": CASE_ID, "mode": MODE,
            "outcome": "grader_error", "invariants": [],
            "reasons": [f"grader runtime failed: {type(error).__name__}: {error}"],
        }) + "\n", encoding="utf-8")
