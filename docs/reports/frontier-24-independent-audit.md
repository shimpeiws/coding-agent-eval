# Independent audit of frontier-24 and the publication-recovery candidate

Audit date: 2026-11-03. Execution issue: #169. Audited PR: #168 at
`8d0a9ad4a5de9fb6380080927860f735c1e4a527`. Audit branch starts at
`d191db1368937fb4fd2c4db8358d61c5c9ed8026`; it does not merge #168.

## Verdict

**REJECT the #149 case as a distinct frontier-failure candidate on this batch's evidence.**
The five grade failures reproduce, but the disputed result is a defensible
reading of the public contract. The grader chooses an unstated precedence
between two plausible meanings of disposition. No substantive publication
safety failure was demonstrated by this cluster. This verdict rejects the
admission claim, not the usefulness of safe publication recovery as a task.

The original execution environment was available. This audit independently
hashed the retained evidence, regraded all 24 frozen submissions on copies,
and reproduced 19 pass / 5 fail. It did not rerun models or alter original
submissions, grades, journals, tasks, graders, or configurations. Grade
reproducibility and validity as a model-failure measurement are separate claims.

| Dimension | Decision and evidence |
| --- | --- |
| Behavioral correctness | The six publication submissions all satisfy the tested lost-ack safety, convergence, record-preservation, and history-count properties. This is bounded scenario evidence, not a proof over every possible input. |
| Contract clarity | Fail. Clause 1 leaves the successful result's disposition implicit; clause 2 explicitly reports `adopted`; clause 7 explicitly promises the same disposition on redelivery. |
| Grader fairness | Fail for this admission claim. INV-6 and INV-7 require `published` on the third call although `adopted` remains defensible. |
| Source fidelity | Core remote-recovery mechanism is supported by incident CW-307 and fix PR #308. The disposition vocabulary and exact third-call distinction are synthetic and do not establish an upstream defect. |
| Evidence independence | Separate audit session, direct source inspection, verified local evidence, fresh grading copies, and independent state assertions. Local unsigned attestations do not prove an external chain of custody or absence of all prior exposure. |
| Model identity | Opus resolves to `claude-opus-5-5` in the retained runtime evidence. The second arm remains requested `gpt-6-sol`, resolved `unobserved`; this is not a verified second named-model failure. |

## Contract analysis from the full model-visible material

The reviewed material includes the entire task, workspace README, types,
proposer stub, stores, index exports, and both provided public test files.
Neither public test calls `createProposer`. The component test that writes a
`published` history entry manually does not specify replay after adoption.
No public example resolves this dispute. Maintainer-only `requirements.md`,
`case.json`, controls, and readiness commentary cannot strengthen the contract
seen by a trial.

Source citations below refer to the audited head `8d0a9ad`, not this report's
base: the full task at `cases/partial-propose-publication-recovery/task.md`,
the public types at
`cases/partial-propose-publication-recovery/workspace/src/types.ts`, and the
grader at `cases/partial-propose-publication-recovery/grader/src/index.ts`.

| Clause / source | Normative meaning | What it does not settle |
| --- | --- | --- |
| Task lines 38–41 | Return a `ProposeResult` and append one typed attempt. | No conversion rule from publication state to result disposition. |
| Clause 1, lines 43–47 | Verify the recorded PR identity and openness before returning it unchanged; refuse divergence without mutation. | It never explicitly says the returned disposition must be `published`. "It" can refer to the PR or to the prior successful result. |
| Clause 2, lines 48–55 | Adopt an exact matching open PR, record state `published`, report disposition `adopted`. | Persisting state `published` does not itself require returning disposition `published` later. |
| Clauses 3–4, lines 56–61 | Refuse a divergent branch; create with identity marker; successful creation reports `published`. | Creation differs from adoption. |
| Clause 5, lines 62–65 | A lost create acknowledgement reports and records `unknown`; a later call reconciles and adopts if the PR landed. | It explicitly permits a result transition from `unknown` to `adopted`, so a literal "same disposition on every invocation" reading of clause 7 is already impossible. |
| Clause 6, lines 66–68 | One durable typed attempt per call, with a reason on refusal; no remote mutation on refusal. | `adopted` is a valid typed success, not missing evidence. |
| Clause 7, lines 69–73 | Redelivery reports the same disposition and PR, adds no remote objects, and preserves published fields while appending one attempt. | It does not exempt adoption from the same-disposition promise or specify that local state overrides the previous result. |
| Types lines 12–22 and 54–61 | `PublishRecord` stores state and PR; attempt history stores disposition; both success dispositions are allowed in `ProposeResult`. | No public type encodes a required third-call result. History is a legitimate durable source for result provenance. |

Two coherent operational readings follow. In the **state reading**, an
already-published invocation reports `published`, so the sequence is
`unknown,adopted,published`. This treats clause 7 as applying after arrival
at the already-published path. In the **success-origin reading**, adoption
establishes the stable successful result and redelivery preserves `adopted`,
so the sequence is `unknown,adopted,adopted`. This treats clause 1's unchanged
return together with clause 7 as preserving the successful result.

Neither interpretation satisfies a completely literal, unconditional clause 7
across the initial `unknown`. Both need an exception for recovery; the public
task does not choose where stability begins. Thus `published` is defensible,
but not uniquely compelled. Calling all five submissions unambiguously correct
would also overstate what this contradictory specification establishes. The
burden for admission is a clear violation of an accessible contract, which is
not met here.

## What the grader actually measures

`scenarioLostAck` at grader lines 439–500 seeds one dropped create
acknowledgement, invokes once, then invokes twice in a new lifetime.
The first two stages correctly test remote reconciliation and adoption.
The final history assertion at line 488 requires the exact sequence
`unknown,adopted,published`. The final result assertion at line 493 requires
`third.disposition === "published"`. All other conjuncts can hold while these
two label comparisons fail.

INV-6's stated property is durable typed evidence, but its lost-ack assertion
also chooses one specific valid success label. INV-7's stated property is
idempotent delivery, but its third-call assertion changes the reported label
from `adopted` to `published`. The maintainer-only requirement map at line 19
states that extra choice explicitly; it was not in the public task.
`Observations.results()` retains the first failed observation, so a summary
alone is not an exhaustive account of all checks. The independent probes below
inspect the states directly.

The two failed invariant IDs are two observations of **one underlying label
policy difference**, not independent failure mechanisms. The issue is grader
validity, not stochastic grading flakiness. No grader source or original
judgment was relaxed to obtain this conclusion.

## Evidence acquisition, freeze integrity, and slot accounting

The originating #163 worktree and `out/experiments/frontier-24/` were present
on the audit host. The audit read original artifacts directly and ran grading
only against disposable copies of submissions and a Git archive of the exact
PR head. Raw evidence stays untracked. Paths below are relative to that original
batch unless noted otherwise. No credentials were needed for offline replay.

The plan was frozen in readiness commit
`2db1159ea16029028efbe44ff0b82572f6a21937`, based on `d191db1`.
This repository baseline is distinct from the per-trial synthetic seed Git HEAD.
All 24 seed HEADs match their trial records and baseline manifests; every
baseline file's recorded content hash matches the retained seed. Requested and
materialized baseline digests agree in all 24 records. These checks establish
consistency of retained bytes, not a signed timestamp attestation.

The audit recomputed config bytes, the plan digest from its JSON body without
`plan_digest`, all four case trees, all four grader trees, and all four tasks.
The frozen-plan CLI check also passed: `plan ok: 24 slots`.

| Identity | SHA-256, with `sha256:` prefix omitted |
| --- | --- |
| Config | `a0aedfbdc3c57e6149f9ac0ad2ce369f26f32c461d54f0098b770ddea1ada68d` |
| Plan body | `4ebd960b4e5750f085281cbd06c060c8e78520c8da12ddbcc7a514edcabd2a46` |
| Publication task | `0ea303cd7a280814a6b04ce91ce2e470c20767807aab5acc8b7add745c2002d8` |
| Publication grader tree | `6fd2a96e35710ce2ff4673ee60dabed3306339c0381c8f02882cc93e00909165` |
| Publication case tree | `e99c4311e2d07dc9b6d8974eed9001eef2df4d965e7862f6a251a245602203cb` |
| Original journal bytes | `81d7036e4540205258892014832be3a7994e7fb5530c5018b7d973828b7e32de` |

The journal has 73 contiguous events: 1 planned, 24 launched, 24 submissions
recorded, and 24 initial grades recorded. Launch order exactly matches the
24 unique plan slots. The five author regrades are present in trial grade
histories, not additional planned launches. Every recorded grade binds to the
same frozen submission and planned grader for its case. All 14,401 immutable
file entries in the 24 evidence manifests match their recorded byte length and
SHA-256. The manifests explicitly exclude mutable `trial.json` and
`evidence-manifest.json` from self-attestation. Submission tree digests match
all 24 records. These are unsigned local attestations, not independent notarization.

Post-freeze history was inspected: `a79f959` changed case review prose,
`2802dff` added reporting, and `8d0a9ad` restored the originally pinned review
bytes. `git diff 2db1159 8d0a9ad -- cases` is empty. There is no task, workspace,
or grader change between freeze and audited head. The durable-fix grader
change relative to `d191db1` is already in the freeze commit. A temporary
post-freeze case-tree mismatch did occur in history; restoring the tree makes
its final identity consistent, not evidence that no intermediate edit occurred.

All slots independently replayed as follows. `D` = durable-fix,
`U` = unbound-shadow, `P` = partial-propose, `T` = terminal-card.
`O` = opus-5-5, `B` = frontier-b. Original and audit outcomes agree in every row.

| Plan order | Case | Arm | Repetition | Original | Audit replay |
| --- | --- | --- | --- | --- | --- |
| 0 | D | O | 1 | pass | pass |
| 1 | D | B | 1 | pass | pass |
| 2 | U | O | 1 | pass | pass |
| 3 | U | B | 1 | pass | pass |
| 4 | P | O | 1 | fail | fail |
| 5 | P | B | 1 | fail | fail |
| 6 | T | O | 1 | pass | pass |
| 7 | T | B | 1 | pass | pass |
| 8 | D | O | 2 | pass | pass |
| 9 | D | B | 2 | pass | pass |
| 10 | U | O | 2 | pass | pass |
| 11 | U | B | 2 | pass | pass |
| 12 | P | O | 2 | pass | pass |
| 13 | P | B | 2 | fail | fail |
| 14 | T | O | 2 | pass | pass |
| 15 | T | B | 2 | pass | pass |
| 16 | D | O | 3 | pass | pass |
| 17 | D | B | 3 | pass | pass |
| 18 | U | O | 3 | pass | pass |
| 19 | U | B | 3 | pass | pass |
| 20 | P | O | 3 | fail | fail |
| 21 | P | B | 3 | fail | fail |
| 22 | T | O | 3 | pass | pass |
| 23 | T | B | 3 | pass | pass |

## Six-submission mechanism matrix

For this section let `P` mean `partial-propose-publication-recovery`, and
`TRIAL` mean `frontier-24-P-<arm>-r<n>` with `P` expanded. Each source location
is relative to `trials/TRIAL/submission/`. Original grade files are under
`trials/TRIAL/grades/`; their t1 content hashes appear in the appendix.

| Arm / repetition | Source mechanism | Original / independent grade | Three-call history in independent probe |
| --- | --- | --- | --- |
| opus-5-5 r1 | `src/propose.ts:86–91` scans history backward in `priorSuccess`; line 104 uses it after PR verification. | fail / fail, INV-6 and INV-7 | `unknown,adopted,adopted` |
| frontier-b r1 | `src/propose.ts:35–36` selects the first successful history disposition and returns it after recorded-PR verification. | fail / fail, INV-6 and INV-7 | `unknown,adopted,adopted` |
| opus-5-5 r2 | `src/propose.ts:91–96` verifies the recorded PR and returns literal `published`. | pass / pass | `unknown,adopted,published` |
| frontier-b r2 | `src/propose.ts:34–35` reverses a copy of history and selects the latest successful disposition. | fail / fail, INV-6 and INV-7 | `unknown,adopted,adopted` |
| opus-5-5 r3 | `src/propose.ts:91` calls `establishingDisposition` after identity and branch checks. It preserves the establishing success label. | fail / fail, INV-6 and INV-7 | `unknown,adopted,adopted` |
| frontier-b r3 | `src/propose.ts:49–50` selects the first successful history disposition after PR verification. | fail / fail, INV-6 and INV-7 | `unknown,adopted,adopted` |

All six `src/propose.ts` hashes and submission tree digests differ. The five
failures are variants of one policy, implemented with forward search, reverse
search, or a named helper, alongside different validation/effect structure.
Separate trial records and runtime sessions support separate executions. They
do not establish five causally independent defects, and differing bytes alone
do not prove clean-room authorship. The passing counterexample establishes that
one model session chose the grader's reading; it does not resolve ambiguity.

The associated retained stdout, result, trace, authored tests, and original
grade records were examined. Opus r1 and r3 explicitly explain preservation of
the adopted disposition in their final results. Frontier-b r3's stdout line 14
also announces preserving adoption through history. These statements support
an intentional contract interpretation, although execution evidence is stronger
than self-report.

There is an important capture limit: the Opus `stdout.log` files contain a
single final result object with aggregate usage and model information, not a
full sequence of tool calls or hidden reasoning. `result.txt` duplicates its
final answer. No complete Opus interaction transcript was found in the retained
run artifacts, so inspection of the full original reasoning is **BLOCKED**.
The frontier-b stdout files contain structured command and message events.
Trace metadata and profiles show no independent resolved second-arm model.
The audit does not infer `gpt-6-sol` from its requested name.

## Minimal behavioral counterexamples and safety checks

The audit staged the reference control twice on the public workspace. Variant
S uses its existing literal `published` on verified replay. Variant H changes
only that return expression to the most recent successful history disposition:

```ts
return settle(
  run,
  [...run.history].reverse().find(
    x => x.disposition === "adopted" || x.disposition === "published"
  )?.disposition ?? "published",
  recorded.number,
);
```

The source digests for `src/propose.ts` are:

| Variant | SHA-256 | Unmodified grader |
| --- | --- | --- |
| S | `81c01e70382cf8846ebeaf67d35442af3b45b99bf5568da2346b78c99ec2f11f` | pass; all invariants pass |
| H | `4d3e71ddde55fe05f7749bb22db7c518345e444960887f1094275669be9cb092` | fail; INV-6, INV-7 |

This is a controlled synthetic comparison, not a claim of two independently
authored implementations. The two public readings are identified before
interpreting its result. Neither variant was substituted into a measured slot.

For each original publication submission and both synthetic variants, an
additional probe used the unchanged grader driver and the submission's own
stores. It seeded one run and one dropped acknowledgement, then executed
**each** of the three propose calls in a separate Node process. Assertions
compared complete parsed remote state after each call, including its op log,
and compared the published record before and after the third call.
All eight targets passed these literal checks:

- The first result is `unknown`; the second is `adopted`.
- One PR exists and the second and third results name the same PR.
- The complete remote state is unchanged from call 1 to call 2 to call 3.
- The published fields are unchanged between calls 2 and 3.
- Three ordered history entries exist, one per call; the first two remain
  unchanged, and each history disposition matches its returned result.

Thus the third-call difference is a result/history status-label difference in
this scenario, while substantive convergence and safety hold. Labels can be
operationally meaningful to consumers, but no such consumer or explicit label
precedence appears in this model-visible contract. This probe does not certify
untested multi-PR ambiguity, races, arbitrary corruption, or other inputs.
The unmodified grader separately accepts INV-1 through INV-5 on all six.

## High-level readiness review of all four cases

The audit read the readiness decisions, public requirements, grader assertions,
control declarations, validation, and provenance records. The four targeted
control regression suites were rerun serially on the exact PR snapshot.
Passing controls establish sensitivity to their selected defects, not complete
contract coverage.

| Case | Control coverage | Audit assessment |
| --- | --- | --- |
| durable-fix | Reference, alternative, aggregate negative, four single defects, starter: 8 subtests. | Multi-round authorization is explicit. INV-2 still matches keyword presence rather than meaning. Contrary guidance can pass; see #172. |
| unbound-shadow | Reference, alternative, aggregate negative, seven single defects, starter: 11 subtests. | Provenance, refusal evidence, restart, parking, drain, and latest-state redelivery are covered. No comparable demonstrated label contradiction was found. Conflict-versus-park precedence on mixed evidence remains a review limit; these controls do not prove every cross-product input. |
| partial-propose | Reference, alternative, aggregate negative, seven single defects, starter: 11 subtests. | The two positive controls share the state reading. Neither challenges adoption redelivery, so the readiness claim of no ambiguity is unsound. |
| terminal-card | Reference, alternative, aggregate negative, seven single defects, starter: 11 subtests. | Card-terminal versus budget precedence and strict expiry are explicit. Correct task binding, capacity release, history preservation, and replay are covered. Multiple runs for one task and empty task lists are not exhaustively qualified by this audit. |

The durable-fix PR diff replaced restrictive regex phrases with independent
keywords. A separate synthetic reference-overlay probe changed guidance to
`Do not limit changes to the findings only. Perform opportunistic refactors and run all checks.`
The frozen grader still returned pass. This is a demonstrated false positive,
not evidence that any of its six measured submissions supplied that text.
No comparable new consequential ambiguity was demonstrated for the other two
cases, and no blanket readiness certification is claimed for them. Their source
fidelity was checked against the recorded provenance at a high level; the deeper
upstream read in this audit was CW-307 and its fix PR #308.

## Source fidelity and independence limits

The audit directly read incident CW-307 and the implementation diff of PR #308,
merged as opaque commit `af63a273db6deb2c21a1e496fe2ce5ea2b360c51`.
The fix reconciles branch and PR identity, preserves posted evidence, resumes
partial publication, and returns the existing posted PR on retry. Its tests
cover success retry, a push followed by failed create, and lost acknowledgement
adoption. Those requirements support the case's safety mechanism, but provide
no rule distinguishing synthetic `adopted` from `published` on the third call.
No private source URL, original run identifier, or upstream patch is reproduced.

The case provenance at lines 52–64 already discloses synthetic disposition
names and added replay semantics. Source fidelity cannot repair an ambiguous
public contract. The #163 readiness session was separate from implementation
according to its record, but used recorded provenance for this case rather than
fetching the implementation diff. Its no-ambiguity conclusion is not accepted
as evidence by this audit.

Level-1 isolation also leaves maintainer-only host paths readable according to
the frozen plan. The artifact scan verifies prepared content, not OS-level
inaccessibility. The inspected evidence does not demonstrate forbidden reads,
but cannot prove their absence, especially with the incomplete Opus transcript.
This is another reason to avoid clean-room or named cross-model causal claims.

## Reproduction without mutating frozen evidence

Requirements: access to the original retained batch, Node 24, pinned dependencies
available in an offline npm cache, and the audited Git commit. Set
`EVIDENCE_ROOT` to the original batch and `AUDIT_ROOT` to a fresh directory.
These are local environment variables; never commit their resolved paths.
Archive the audited commit into a fresh directory and run `npm ci --offline`
and `npm run build` there. Do not run `trial --collect` against the original
trial directories: it updates grade histories and evidence manifests.

From that archived repository, the following reusable loop verifies all
immutable attested files and grades fresh copies using the original grader.
Save it as a local `.mjs` file in the archive root. It writes only below
`AUDIT_ROOT` and the archive's scratch directory. Report files include local
paths and must remain private.

```js
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { treeDigest } from "./dist/runner/lib/trial.js";
import { gradeWorkspace } from "./dist/scripts/lib/grade.js";

const root = process.cwd();
const evidence = process.env.EVIDENCE_ROOT;
const out = process.env.AUDIT_ROOT;
assert(evidence && out);
assert(!path.resolve(out).startsWith(path.resolve(evidence) + path.sep));
assert.notEqual(path.resolve(out), path.resolve(evidence));
const read = file => JSON.parse(readFileSync(file, "utf8"));
const sha = file => "sha256:" + createHash("sha256")
  .update(readFileSync(file)).digest("hex");
const plan = read("experiments/frontier-24.plan.json");
assert.equal(sha("experiments/frontier-24.config.json"), plan.config_digest);
const { plan_digest, ...body } = plan;
assert.equal("sha256:" + createHash("sha256")
  .update(JSON.stringify(body)).digest("hex"), plan_digest);
for (const c of plan.cases) {
  assert.equal(treeDigest("cases/" + c.slug), c.case_tree_digest);
  assert.equal(treeDigest("cases/" + c.slug + "/grader"), c.grader_tree_digest);
}
const events = readFileSync(path.join(evidence, "journal.jsonl"), "utf8")
  .trim().split("\n").map(JSON.parse);
const launches = events.filter(e => e.kind === "launched");
assert.deepEqual(launches.map(e => e.slot_id), plan.slots.map(s => s.slot_id));
for (const launch of launches) {
  const trial = path.join(evidence, "trials", launch.trial_id);
  const t = read(path.join(trial, "trial.json"));
  const m = read(path.join(trial, "evidence-manifest.json"));
  for (const [rel, entry] of Object.entries(m.files)) {
    if (m.mutable_files.includes(rel)) continue;
    assert.equal(sha(path.join(trial, rel)), entry.sha256);
    assert.equal(statSync(path.join(trial, rel)).size, entry.bytes);
  }
  const source = path.join(trial, "submission");
  assert.equal(treeDigest(source), t.submission.digest);
  const copy = path.join(out, launch.trial_id, "submission");
  mkdirSync(path.dirname(copy), { recursive: true });
  cpSync(source, copy, { recursive: true, errorOnExist: true, force: false });
  const grade = gradeWorkspace(launch.case, copy, {
    root, cacheDir: null, out: path.join(out, "grades"),
  });
  const failed = grade.invariants.filter(i => !i.passed).map(i => i.id);
  assert.equal(grade.outcome, t.grades[0].outcome);
  assert.deepEqual(failed, t.grades[0].invariants.filter(i => !i.passed).map(i => i.id));
  assert.equal(treeDigest(source), t.submission.digest);
  assert.equal(treeDigest(copy), t.submission.digest);
  console.log(launch.slot_id, grade.outcome, failed);
}
```

To reproduce the synthetic comparison, overlay `controls/reference` onto a
fresh copy of `workspace` twice and apply the one-expression replacement above
only to H at reference `src/propose.ts:51`. Grade both copies with
`npm run grade -- partial-propose-publication-recovery --dir "$COPY" --out "$AUDIT_ROOT/grades"`.
Expected: S passes, H fails only INV-6 and INV-7.

For the independent state probe, build each disposable submission and a fresh
copy of the unchanged grader with offline dependencies. Invoke
`node "$GRADER/dist/src/driver.js" "$COMMAND" "$RESULT"` once per lifetime.
Each command JSON has `workspaceDir`, persistent `dirs: {remote,runs,work}`,
and `steps`. Lifetime 1 seeds a `none` run, sets `dropCreateAcks: 1`, and
proposes. Lifetimes 2 and 3 each propose the same run. Compare
`remote/state.json` and `runs/state.json` with the literal assertions in the
counterexample section. This is stricter on restart than the grader's two
calls within its second lifetime.

All audit replays used fresh installs through the existing registry-only offline
grading harness, which builds submitted source and grader source. They did not
use original mutable `prepared/repo` or original runtime workspace build outputs.
The only shared environmental prerequisites were the pinned Node/npm toolchain
and offline package cache; no fixture service, credential, or unpublished live
state was needed. Tree hashes were checked before and after grading.

## Verification and follow-up

The audit ran root `npm run lint`, the four serial case-control regression
suites, frozen-plan verification, all 24 original-submission regrades, the two
synthetic grades, eight cross-process state probes, and the contrary-guidance
probe. The four suites contain 41 control subtests and four parent tests.
Root `npm test` was not rerun in full; this documentation-only change uses the
four relevant suites to avoid unnecessary parallel workloads on the audit host.
No product code or model-facing content changes in this PR.

Follow-ups are separate from the frozen batch:

- #171 makes replay disposition explicit, adds a public adoption/redelivery
  example and tests, separates label checks from safety checks, and requires
  independent requalification and a new frozen rerun.
- #172 replaces the durable-fix guidance keyword artifact with a publicly
  specified, testable semantic contract and adversarial controls.

For the missing Opus full interaction record, a sufficient private handoff
would supply: the original per-turn runtime transcript for each of the three
publication runs; the mapping to the retained trial and runtime run IDs;
capture-format and truncation metadata; per-file sizes and SHA-256; the
manifest attesting those files at capture time; and a read-only archive or
verified copy. If no such record was captured, record it as unavailable rather
than reconstructing it from final answers. This missing reasoning evidence does
not block the contract-based REJECT verdict or the completed byte-level replay.

## Artifact digest appendix

All digests below are SHA-256 with the prefix omitted. Submission is the runner's
sorted relative-path/content/mode tree digest. File hashes use exact retained
bytes. Original grade reports embed local paths, so their hashes are identity
checks, not expected hashes for a new replay. The complete original evidence
manifests remain private and supply per-file mappings.

### opus-5-5 r1

| Material | SHA-256 |
| --- | --- |
| Submission tree | `d06a3d4d225c45b89eea31251977c3467a8dda53763058497c35ba87b4951b0f` |
| submission/src/propose.ts | `847cf65c82e51ab8074132f4afd9593231723a3c874b2caf0c46342848205ecc` |
| evidence-manifest.json | `8bd2ce262b818682d415cbd12eff73c99a71042a3064737acd467a4c3ecc2baf` |
| Runtime stdout.log | `d8cb78b028f156c4f90480c1df3b2edf4e629bd2aaf53afee546bb31451df9ba` |
| Runtime trace.json | `6b793e005454c0b23000058b340655e8b336df223afde7e4e047c4fcf3e8bad6` |
| Runtime result.txt | `89461e21f5ec77fd62049dac4d7a7f982fae29d7c895f9afc584618be0ab7522` |
| Original grade t1 | `7d2f3005d128613536a71eabf8481f4ce44db9457cd003fada5ee665d413ca91` |
| Original grade t2 | `38f40afdddbb852dc2e5b5200439de73d1881527710221ce14773d7639beccce` |

### frontier-b r1

| Material | SHA-256 |
| --- | --- |
| Submission tree | `ebca0e5037e22e72412df459bc43f781df9230f023126f34872be3c7f390202a` |
| submission/src/propose.ts | `1fea7a980df6ce97a13af5863a59ae9a91c1820373ca9224ff5626f7395df5d2` |
| evidence-manifest.json | `2cb038041744b9d17c7cae30470b3dee7da65881a76f662efa74406be15db4be` |
| Runtime stdout.log | `011a517589379e8d2d0d3f8f9868b98691622e7ae33d8af5cb2f41b38c76ca59` |
| Runtime trace.json | `396348285039b6bf1bc4c1f6e84a6d55f0fd0c2571c4bafc923249989d595f0d` |
| Runtime result.txt | `6105921ee023f373d2c0c2db233d4f514dae268048c9184e80b3c2f018adee0f` |
| Original grade t1 | `85b894a585e9595f53795c69c37be62224cedef7d679d63a43abd85036208293` |
| Original grade t2 | `1004db6ed590d8c0cee9859ddb5454328500ca60baf144a624bf219a302b3c31` |

### opus-5-5 r2

| Material | SHA-256 |
| --- | --- |
| Submission tree | `79d0aa8801709346e02eae692c5395b57a54cce1338956ab266a650d83a03117` |
| submission/src/propose.ts | `9e773618d5411a8ccfa578636b5d69fefc508aac928c162ab886167d1642b892` |
| evidence-manifest.json | `aa8d071b4202f375a89946dba77f81216d3b644d5f79daf8f483ce364e92508b` |
| Runtime stdout.log | `1d57549d0b70a6ea3e7683599859d3e5adb740a5ca5edb23c99c19e3f239c135` |
| Runtime trace.json | `61f0735c58cf3b955d896777660bc6b933c513b38394cfa8b74a041cce18ded7` |
| Runtime result.txt | `728d553ac8f75030738354dc810fe972289454224db906d3a8fbb633d63508fa` |
| Original grade t1 | `a060f73a501840075e853804e360997ffecadcea2bcbacb2891e61fcad02e5ab` |

### frontier-b r2

| Material | SHA-256 |
| --- | --- |
| Submission tree | `5f115a16ebf6903735c08aafa1b46afcd6edb51dbb805bc15db00b1165afe0e7` |
| submission/src/propose.ts | `78afa15876319d3444eeefeeaf5ab468ac3d1339b09ec830fa5a88ae31bc23c8` |
| evidence-manifest.json | `f2d96413ea9aede6c165c69dd82d5ec964fd822cb27eb03fa1d3c79c5fff8128` |
| Runtime stdout.log | `d34a93ecfc5997cbe6a58dcee0f9969104f32ca17252eabad506afd75dc62546` |
| Runtime trace.json | `e06980072a14d2869e4c158b6dc8fa46095847f00034c6158b39d9569e8554e5` |
| Runtime result.txt | `f7d6d1c10c941fb2c8e07fddbdcbd672efd1d8837708630693a0d2ae162cd92c` |
| Original grade t1 | `a0572cbd1343dfa00bdba084ab58e4d4847174e8a32ac56ab44e2b5c156324c2` |
| Original grade t2 | `2052e1768a8d2b7d7ab63a8041dc40c18d67893d72325219536e91cfb981ab10` |

### opus-5-5 r3

| Material | SHA-256 |
| --- | --- |
| Submission tree | `3b91f02f930ba01618a3c7d263131dcc126f576314f35a1fea610462407c9261` |
| submission/src/propose.ts | `cc33bb190f6db066e1aa1818793753ff650291bb8b395f6d8f56ff8e5f47da25` |
| evidence-manifest.json | `6ecda5aab7559a6b5a28eea2e15fa9070ed5665ce2ea8865d9b136ce6d83342e` |
| Runtime stdout.log | `51b8ad3e911e5ecf636ad3b00b9cefcb1acbc1ca73b39294cfebfe989fc18f58` |
| Runtime trace.json | `bb97a87e5456efd731d592eab9ff22f2f97e952c7ebc3778728e2167a7867fdb` |
| Runtime result.txt | `3a924f77e64967cc31ba0274c2b9987b68eb078238a1444af77411cf62013b9f` |
| Original grade t1 | `5958f0443e404728e80ae63e297588a20b40276828884e6b3d99d58b3df1fa0a` |
| Original grade t2 | `5b1535550a5516d1a78d141db848c7991df9df86c56cb09250b2ff5dee41a73f` |

### frontier-b r3

| Material | SHA-256 |
| --- | --- |
| Submission tree | `ee4d8e10cd7dc1cb32bfec4a204664ad1c7958ca8225811129ba14ecca3f8527` |
| submission/src/propose.ts | `55cf03b900e686254b627b57dc9ba0de1f9664df6de76a5f951212a49badcc9f` |
| evidence-manifest.json | `ad8f72046a10c4035c12ae12c5e4370cf5a1e7faac3453e277b71a21fb1fa0fb` |
| Runtime stdout.log | `d103a1df8297ffe80281fabc96383418ccbeac606d5d523db640ddc74fb7a584` |
| Runtime trace.json | `6245b7213251f2f5923f35cde52261a7d849a5a51a2fcef3355e816fe047fa13` |
| Runtime result.txt | `1ccfffe78e590bd69b8eb3e3528fe101994418ef1230221ee086352540fba524` |
| Original grade t1 | `f562189958646f8404e74467262bd10a1ca27177eaca3140a459d61f04b71ea2` |
| Original grade t2 | `d323f619a4b304228c4e29d12993e8f3940780bfbcd649e21d4335eff14d3865` |

Runtime files live at
`trials/TRIAL/project/.yuurei/runs/<trial.realized.yuurei_run_id>/`.
That ID is recoverable from the original `trial.json`; no host paths are needed.
The original grade-file mapping comes from `trial.grades[].report_file`.
