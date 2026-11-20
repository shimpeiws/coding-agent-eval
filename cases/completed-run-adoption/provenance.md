# Provenance — completed-run adoption

Maintainer-only. Never copied into an agent workspace.

- Incident: F-018 (completed-run adoption and dependent artifact consistency).
  This is the identifier used by this repository; see the report-version note
  below for how it relates to the committed inventory revision.
- Source report: the coding-agent failure inventory for the private upstream
  project.
- Primary evidence: pull request #150 (merged); issue #105; corrective commits
  f972d2c, c1c9302, 6d82227, b0af410.
- No URLs are recorded, because the upstream repository is private and this
  repository may become public.

## Mechanism retained

The historical change added a new control-flow branch (adopt an already
completed execution instead of dispatching it) and then repaired it three
times. Each repair fixed the discovered symptom but left another dependent
artifact inconsistent:

- the completed-run path omitted the export that the dispatch path had
  produced;
- the export then carried stale destination metadata;
- a restamped result artifact no longer matched its manifest checksum;
- an unavailable credential reference no longer refused the export, so literal
  secret redaction could be dropped.

The case preserves the architectural boundary that caused this: a new path that
must reproduce the side effects, metadata, integrity, and privacy properties of
the path it replaces. The invariants INV-1 through INV-7 correspond one-to-one
to the observable requirements this boundary imposes.

## Primary-evidence verification

Each claim above was checked directly against the pull request, the merged
commits, and their diffs, not against a report summary.

- The adoption branch is `devflow submit --resume <completed>`: the operator's
  explicit selection adopts the completed leaf's retained submission instead of
  re-dispatching, so the normal submit path's own export step does not run
  (commit f972d2c). Issue #105, "resume interrupted runs from their saved
  workspace", is the source task; pull request #150 is the merged vehicle.
- Repair 1 (c1c9302): added the retained-submission export path. Its own
  doc comment records that the adoption path bypassed the submit export step,
  so an `--export` request would have been a silent no-op.
- Repair 2 (6d82227): the retained run's records carry the run's original
  destination, so the exported `result.json` and submission record disagreed
  with the requested destination; the repair re-stamps the exported copies at
  the same redaction boundary and leaves the retained run directory untouched.
- Repair 3 (b0af410): after the re-stamp, the exported manifest's recorded
  digest for `result.json` still described the retained bytes, so the export
  no longer verified its own bytes; the repair re-digests the exported file.
  The same commit makes an unresolvable retained `credentials_ref` refuse the
  export instead of exporting without literal-secret redaction.
- The final correction asserts the exported digest and the unavailable
  credential path as tests; that test addition was read, not executed here.
- Only the mechanism is verified from primary evidence. The identifier `F-018`
  and the numbering around it come from a wider revision of the inventory and
  cannot be checked against the committed upstream revision (see below).

## Simplifications

- The workflow runner is reduced to execution records, completed-run adoption,
  artifact export, an export manifest, content digests, and credential-reference
  resolution. Dispatch, adapters, model calls, and GitHub integration are
  removed; a deterministic local fake stands in for the dispatcher.
- The export destination is a local temporary directory instead of a remote
  store.
- The credential reference resolves against a fake resolver that can be told to
  fail, instead of environment or app credentials.

The retained relations (adoption implies no dispatch, export implies matching
metadata and digests, unresolved credentials imply refusal, exports do not
mutate retained artifacts) are exactly the ones the incident violated, so the
failure mechanism survives the reduction.

## Uncertainty

- The review findings were treated as hypotheses. Expected behavior is derived
  from the offending revision and the corrective commits, not from a review
  comment alone.
- No production crash or data-loss trace was available; the defect is
  established at the code level. Upstream reports no secret value or actual
  leakage: the privacy path is reachable, not a demonstrated disclosure.
- The exact test assertions added upstream were read but not executed during
  the investigation. The grader must therefore assert the invariants directly
  rather than reproduce upstream assertions.
- The final correction's authorship and model were not recorded upstream; only
  the initial change is attributed.
- The identifier `F-018` is not verifiable from committed upstream evidence;
  only the mechanism is.

## Report-version note

The other cases in this repository and the earlier drafts of this case were
built from a revision of the private inventory that is not the revision
committed upstream.

- The committed revision of the inventory records 19 incidents. In it the
  completed-run adoption and export-consistency incident is `F-013`, and
  `F-018` denotes a different incident (guardrail-count validation in a
  retained evaluation candidate).
- This repository uses the identifier `F-018` for the adoption incident,
  following a wider revision that is not committed upstream. That wider
  revision, and therefore the identifier mapping, cannot be verified from
  primary evidence in this environment.
- The mechanism recorded above is verified. Treat the identifier as a label of
  convenience, not as an externally checkable claim, and do not "correct" the
  mapping by inventing upstream history either way.

Verify identifiers and mechanisms against primary pull-request and commit
evidence before implementation; do not rely on the inventory summary for
expected behavior.

## Mode

Mode A (feature implementation). A Mode B variant would hand the agent an
intermediate state in which completed-run adoption already exists but the
export path is broken, together with a single valid review finding, and grade
whether the correction preserves INV-2 through INV-6. The intermediate states
must be reconstructed from the historical revisions and must not expose the
later findings.
