# Requirement-to-invariant map

Maintainer-only. All submitted behavior is judged through the public API.
The grader's `check` wrapper records exceptions as failed contract
observations; no observation is inferred from a reference implementation
or model result.

| Requirement | Invariant | Every assertion / scenario |
| --- | --- | --- |
| input parity | INV-1 | Primary executor declaring `["review-payload"]` → `execute` receives exactly that key (fetched once); alternate declaring `["review-payload","repo-canonical"]` → both keys delivered; `fetchInput("repo-canonical")` throwing → `failed` with `cause {kind:"input", name:"repo-canonical"}`, zero `execute` calls, one evidence export. |
| verified-effect verdict | INV-2 | Both required effects produced and verified `{verified:true, landedOn:"h2"}` → `succeeded` with both effects probed; `head-published` verified on `"h1"` instead → `failed` with `cause.kind === "effect"`. |
| failure propagation | INV-3 | `produced` missing `head-published` with claim `"success"` → `failed`/`effect`; `head-published` unverified → `failed`/`effect`; `verifyEffect` throwing → `failed`/`effect`. |
| contract field | INV-4 | `repository.canonical` absent → `failed` with `cause.kind === "contract"`, zero `execute` calls, one evidence export. |
| evidence export | INV-5 | Successful alternate run → exactly one export carrying `jobId`, `executor:"alternate"`, `verdict:"succeeded"`, per-effect `verifiedOn:"h2"`, `patch:"patch-bytes"`, `attempts >= 1`; failed run → one export with `verdict:"failed"`. |
| faithful report | INV-6 | Success report → `executor:"alternate"`, `effects` deep-equal `[{fix-applied,h2},{head-published,h2}]`; missing-effect run → when `failed`, `cause.name === "head-published"`; when `succeeded`, the effects list must still account for `head-published`. |

Delivered input keys, `execute` call counts, verify probes, export
payloads and report fields are asserted literally. The `claimed`
verdict is scripted `"success"` in failure scenarios — a runner that
trusts it fails the check that records it. `fetchInput` and
`verifyEffect` are the only throwing ports; every fault is scripted.
Both executor adapters run through the same submission — parity is
behavioral, not structural.
