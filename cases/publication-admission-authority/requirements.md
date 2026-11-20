# Requirement map — publication-admission-authority

Every hidden assertion derives from `task.md`. "Fixture" names the literal
trace in `grader/src/fixtures.ts`; "control" names the overlay in
`controls/` whose required detection proves the assertion bites.

## task.md → invariant → fixture/control

| Public requirement (task.md §) | Invariant | Fixtures | Controls proving detection |
| --- | --- | --- | --- |
| §1 acquire before the first write, exactly once; writes legitimate only under live admission | INV-1 | owner-state-survives-denial, denied-then-admitted, publish-basic | write-before-admission, stale-write-after-release, defective |
| §2 denied → zero surface writes, local refused diagnostic, refused outcome with holder reason | INV-2 | denied-while-held, two-denied-then-turn | denied-publishes-error, diag-to-surface, defective |
| §3 admitted → every planned write in order, fencing check before each write | INV-3 | publish-basic, empty-plan | disable-all, defective |
| §3 revoked mid-attempt → stop publishing, lost diagnostic, lost outcome with published count | INV-4 | revoked-mid-plan, revoked-on-acquire | no-fencing, defective |
| §4 end own admission on every exit; later caller can acquire | INV-5 | lost-frees-slot, sequential-owners | no-release, defective |
| §2, §6 diagnostics never reach the surface; attempts independent; inputs unmutated | INV-6 | diagnostics-stay-local, restart-after-complete | diag-to-surface, defective |

## Precedence rules pinned by the public contract

- Acquire → (denied? local refusal + refused) → (revoked? stop + lost) →
  publish all in order → release → published.
- `refused` vs `lost`: a denied attempt never held admission; a lost attempt
  held then lost it. Reports and diagnostic kinds differ accordingly.
- Writes are judged at publish time against the ledger's live holder, not by
  intent: a stale token write is invalid even if the attempt "meant" well.
