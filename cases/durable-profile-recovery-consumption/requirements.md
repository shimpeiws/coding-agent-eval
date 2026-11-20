# Requirements — durable-profile-recovery-consumption

Source: issue #231 (upstream private issue `#515` / PR `#518` in the private infrastructure repository).

- Public task defines approval identity binding, which work needs
  approval, and exactly when approval is consumed.
- Behavioral grader covers capacity deferral, restart, successful
  retry, failed launch, changed target, unapproved profile, and
  ordinary work.
- Deferred work retains valid recovery intent; a failed launch does not
  consume it; changed or unapproved targets refuse safely.
- A correct implementation passes; a premature-consumption control
  fails; an alternate correct persistence design passes.
- Provenance distinguishes upstream review claims from synthetic
  scenarios.
- Required build, test, isolation, and confidentiality checks run
  before proposing a PR.

## Out of scope

- YAML parsing and historical-log classification (excluded by the
  issue).
- A quarantine or retention policy for spent intents beyond the
  documented pending/consumed lifecycle.
