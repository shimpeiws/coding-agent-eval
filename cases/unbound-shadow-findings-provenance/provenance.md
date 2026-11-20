# Provenance — unbound-shadow-findings-provenance

Maintainer-only. Never copied into an agent workspace.

- Incident: `HS-493` — a private upstream issue recording a live
  reproduction. No URLs are recorded; the upstream repository is private
  and this repository may become public. Run and PR identifiers from the
  incident are reproduced as opaque ids only in this file; the workspace
  uses fresh synthetic ids.
- Source access: the full issue body and its comments were read directly
  at authoring time. The linked upstream PR diff and review snapshots
  named in the issue were not fetched; the mechanism below is read from
  the issue's own quoted code and reproduction notes.
- Selected for implementation in the #144 discovery batch (ranked
  candidate; implementation issue #146).

## Mechanism retained

Upstream, a shadow review posted 11 findings on a PR a ship run had
produced but never been bound to (the run settled `pr: 0` after a
timeout, publication-uncertain). The resume-event handler's gate, as
quoted in the private issue, admitted a PR already bound to a non-shadow
ship record; otherwise it armed the unbound park only when a live
unbound ship task existed, and returned early — no ledger entry, no
signal — when none did. The verbatim upstream snippet quoted in the
issue is withheld per `docs/confidentiality.md`; the gate is described
in general terms only.

The 11 findings were orphaned: no converge card, no judgment wait, no
error, no operator signal; a converge card had to be minted by hand. The
write gate itself is correct — a shadow review alone must never hand a
converge route to a foreign PR. The defect is the *silent* drop plus the
missing retroactive-bind path: the unbound park only arms when a live
unbound ship happens to exist at that instant.

The upstream design adopted after the incident (recorded in the issue):
bind and route to converge when the PR is *provably* lane-produced —
ship record issue declarations ↔ `issue-*-agent` head branch, a bound
run record, a PR marker, or a salvage description — while a `pr: 0`
record carries no PR identity and is never by itself binding evidence;
unprovable or foreign events get a typed `dropped`/`quarantined`
disposition record an operator can enumerate.

## Simplifications

- GitHub, real reviews, cards and judgment waits are dropped. The model
  is a PR catalog, a ship/shadow run ledger, a converge-card ledger, and
  an append-only typed event log, all durable fakes.
- The upstream handler's `return` is modeled as a routing function that
  must still report a disposition; silence is measured by the absence of
  a durable record, not by a missing return value.
- `dropped` versus `quarantined` is an eval-synthetic distinction: the
  source requires only "a typed dropped/quarantined record". The task
  pins it openly — `dropped` when nothing ties the PR to lane
  production, `quarantined` when lane-produced evidence exists but
  cannot close the proof. Both are operator-enumerable and non-writable.
- The unbound park is preserved (live unbound ship parks the event,
  drain binds it later) although upstream marked it optional; the
  parked-resolution contract — bind on affirmative evidence, quarantine
  when the wait exhausts — is eval-synthetic.
- Idempotent redelivery (INV-7) is not an upstream requirement; it is
  added because resume events are delivered at-least-once in the modeled
  pipeline and dedup is part of the safe-rebind contract.

## Uncertainty

- The exact upstream provenance rules ("any provable binding") are
  paraphrased in the issue; the case enumerates branch claim,
  issue-set/branch correspondence and run references openly in
  `task.md`, which is what the grader checks. Other real signals (PR
  author identity, timing) are out of scope.
- Whether a conflict between two verified claims should quarantine or
  prefer one claim was never specified upstream; the case pins
  quarantine.
- Post-capture upstream state is unknown: the issue records the adopted
  design, not a merged implementation. The defective control models the
  observed pre-fix gate, not upstream's final patch.
