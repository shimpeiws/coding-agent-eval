# Provenance — durable-profile-recovery-consumption

Incident identifiers (private source repository; recorded as issue/PR
numbers only): HS-515, HS-PR-518. The referenced pull request was
merged. The original implementation is not copied as ground truth.

## Observed source behavior

- HS-515 / HS-PR-518: during review of a profile-recovery change, a
  reviewer found that an approved profile-recovery intent was consumed
  before the capacity-gated worker actually launched. A later retry
  then started without the recovery context and remained blocked. This
  case models that consumption boundary: the only event that may spend
  an approval is a launch that really happened.

## Source-access and evidence limits

- The source repository is private and is never linked or named in
  tracked content. Only issue/PR numbers are recorded.
- The upstream dispatcher, capacity gate, durable store, and profile
  model were not inspected beyond the review description; the work,
  intent, gate, launcher, and report shapes here are eval-synthetic.
- The candidate is a frontier-failure hypothesis: it was selected from
  review evidence, not from a measured model failure. The issue itself
  notes it resembles historically Approved failures where durable state
  contradicted progress.

## Source-faithful elements in the eval

- An approved recovery intent is durable and bound to a specific
  profile identity.
- Consumption before the real launch is the defect: deferred work loses
  its approval and a retry refuses it.
- A failed launch likewise must not burn the approval.

## Eval-synthetic choices

- The whole model is in-memory: the ledger's durability is modeled by
  it outliving individual `dispatch` calls, capacity by a scripted
  gate, and launch failure by a scripted launcher.
- The refusal-reason vocabulary, outcome statuses, and the restart
  contract are written for this eval, not copied from upstream.
- The `defective` control reproduces the consume-at-admission shape;
  the single-defect overlays are synthetic decompositions, not observed
  upstream variants.
