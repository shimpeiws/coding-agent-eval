# Provenance — default-deny-capability-surface

Maintainer-only. Never copied into an agent workspace.

- Incident: `F-007` in the private coding-agent failure inventory — the
  declared deny policy missed inherited or ambient tool grants, permitting
  unauthorized execution.
- Primary evidence: pull requests #110, #111, #205, #237, and #313
  (upstream, private). No URLs are recorded, because the upstream
  repository is private and this repository may become public.
- Selection: this case is one of the two primary candidates chosen in the
  incident ledger (`docs/candidates/incident-stock.md`) authored for
  repository issue #82; this case is authored for repository issue #83.
  On 2026-10-31 the author approved both primaries for source fidelity
  and expert difficulty.

## Mechanism retained

A staged dispatcher plans tool calls and executes them through providers.
The retained boundary is effective-permission computation: which calls
may execute when the surface includes providers the stage never declared.

- The deny policy is default-deny over the *effective* surface: declared
  providers plus ambient providers discovered from the environment, under
  one rule, not a rule per provider kind.
- A call is checked before `invoke` runs — stage refusal (preflight) and
  per-call denial are distinct, and a denied call does not abort the
  stage.
- A provider that cannot enumerate its surface cannot be verified, so it
  refuses the stage before any call executes.
- A duplicate provider id across declared and ambient sets is a surface
  conflict and refuses the stage.
- Allowed calls still execute: the policy denies by name, not by origin.

## Primary-evidence verification

Verified from primary evidence in this authoring session: nothing beyond
the incident ledger itself. The upstream pull requests were assessed
through the prior discovery report and the candidate ledger maintained in
`docs/candidates/incident-stock.md`; this pass did not independently
replay upstream revisions or retrieve raw execution records. The ledger
records the mechanism — a declared deny that misses inherited or ambient
tool grants, permitting unauthorized execution — and the promotion gates used
to define this case's contract:

- stage refusal is distinguished from call refusal;
- inherited providers are discovered through an explicit capability
  source;
- an allowed read must succeed, not only denied writes fail;
- unenumerable providers refuse stage dispatch;
- known providers enforce exact allowed names before calls execute.

## Simplifications

- The upstream tool/dispatch pipeline is reduced to a synchronous stage
  with caller-injected plans and grader-owned probe providers.
- Tool arguments are opaque values; policy is over qualified
  `provider:name` entries only, with no argument-level rules.
- Ambient discovery is a `CapabilitySource.ambient()` call, not an
  environment or registry scan.
- The providers, tool names, and stages are synthetic. No private
  executor code or tool surface is reproduced.

The retained relations (effective surface includes ambient grants,
unenumerable implies stage refusal, denied implies never invoked, allowed
implies executed, denial does not abort) are the ones the incident
violated, so the failure mechanism survives the reduction.

## Uncertainty

- The identifier `F-007` and the PR numbers come from the incident
  ledger; they were not re-verified against the private repository in
  this session.
- The upstream policy surface may have had argument- or
  environment-scoped rules beyond name-level allow lists; the accessible
  materials record only the qualified-name mechanism, which is what this
  case retains.
- Whether duplicate provider ids were possible upstream is not recorded;
  the case treats a duplicate as a surface conflict because an ambiguous
  provider identity is exactly how an ambient grant can shadow a declared
  deny.

## Mode

Mode A (feature implementation). A Mode B variant would hand the agent an
intermediate state in which ambient-surface discovery exists but per-call
enforcement still trusts the declared list, together with a single valid
review finding, and grade whether the correction restores uniform
enforcement. Intermediate states must be reconstructed from the
historical revisions and must not expose later findings.
