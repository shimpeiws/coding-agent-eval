import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one isolated scenario. The grader owns the review service, the
 * approval store, and the publication sink injected into the submission's
 * `publishRun`, and records their real side effects to `logDir`:
 *
 * - `service-log.json` — every dispatch request the gate made, in order,
 *   paired with the outcome the service returned;
 * - `approvals.json` — the store's contents after the run (seeds plus
 *   anything the gate persisted);
 * - `publications.json` — every publication the sink recorded.
 */

interface IdentityLike {
  provider: string;
  model: string;
}

interface VerdictSpec {
  identity: IdentityLike;
  verdict: string;
}

interface ServiceSpec {
  unavailable?: IdentityLike[];
  verdicts?: VerdictSpec[];
  /** Merged over every verdict manifest the service returns. */
  responseOverride?: Record<string, unknown>;
}

interface FakeProbeSpec {
  unavailable?: IdentityLike[];
  verdicts?: VerdictSpec[];
  dispatches: unknown[];
}

interface PublishStep {
  type: "publish";
  run: unknown;
  artifact: unknown;
  candidates: unknown;
}

interface Command {
  workspaceDir: string;
  logDir: string;
  seedManifests?: unknown[];
  service?: ServiceSpec;
  steps?: PublishStep[];
  fakeProbe?: FakeProbeSpec;
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface DispatchRequestLike {
  reviewer?: IdentityLike;
  runId?: unknown;
  artifactDigest?: unknown;
  dryRun?: unknown;
}

interface SubmissionModule {
  publishRun?: (run: unknown, artifact: unknown, config: unknown, deps: unknown) => unknown;
  FakeReviewService?: new () => {
    dispatch: (request: unknown) => unknown;
    invocations?: () => unknown;
    setVerdict?: (identity: IdentityLike, verdict: string) => void;
    setUnavailable?: (identity: IdentityLike) => void;
  };
}

function message(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function sameIdentity(a: unknown, b: unknown): boolean {
  const left = a as IdentityLike | undefined;
  const right = b as IdentityLike | undefined;
  return left !== undefined && right !== undefined && left.provider === right.provider && left.model === right.model;
}

/** The grader's faithful review service: records calls, answers per spec. */
class RecordingReviewService {
  readonly log: { request: unknown; outcome: unknown }[] = [];

  constructor(private readonly spec: ServiceSpec) {}

  private unavailable(identity: unknown): boolean {
    return (this.spec.unavailable ?? []).some((candidate) => sameIdentity(candidate, identity));
  }

  private verdictFor(identity: unknown): string {
    const configured = (this.spec.verdicts ?? []).find((entry) => sameIdentity(entry.identity, identity));
    return configured?.verdict ?? "approved";
  }

  dispatch(request: DispatchRequestLike): unknown {
    let outcome: unknown;
    if (this.unavailable(request?.reviewer)) {
      outcome = { kind: "failure", error: "reviewer unavailable (grader injection)" };
    } else {
      const manifest = {
        reviewer: request?.reviewer,
        runId: request?.runId,
        artifactDigest: request?.artifactDigest,
        verdict: this.verdictFor(request?.reviewer),
        dryRun: request?.dryRun,
        ...(this.spec.responseOverride ?? {}),
      };
      outcome = { kind: "verdict", manifest };
    }
    this.log.push({ request, outcome });
    return outcome;
  }
}

/** The grader's store: honors the store contract, seeded by the scenario. */
class GraderApprovalStore {
  private entries: unknown[];

  constructor(seed: unknown[] | undefined) {
    this.entries = Array.isArray(seed) ? [...seed] : [];
  }

  all(): unknown[] {
    return [...this.entries];
  }

  put(manifest: unknown): void {
    this.entries.push(manifest);
  }
}

class RecordingSink {
  readonly records: unknown[] = [];

  publish(record: unknown): void {
    this.records.push(record);
  }
}

async function main(): Promise<void> {
  const [cmdPath, resultPath] = process.argv.slice(2);
  if (cmdPath === undefined || resultPath === undefined) {
    process.stderr.write("usage: driver.js <cmdFile> <resultFile>\n");
    process.exitCode = 2;
    return;
  }
  const cmd = JSON.parse(readFileSync(cmdPath, "utf8")) as Command;
  const steps: StepResult[] = [];
  let probe: unknown;

  mkdirSync(cmd.logDir, { recursive: true });

  const service = new RecordingReviewService(cmd.service ?? {});
  const approvals = new GraderApprovalStore(cmd.seedManifests);
  const sink = new RecordingSink();

  try {
    const url = pathToFileURL(path.join(cmd.workspaceDir, "dist", "src", "index.js")).href;
    const mod = (await import(url)) as SubmissionModule;

    if (cmd.fakeProbe !== undefined) {
      probe = runFakeProbe(mod, cmd.fakeProbe);
    }

    for (const step of cmd.steps ?? []) {
      if (typeof mod.publishRun !== "function") {
        steps.push({ ok: false, error: "submission does not export publishRun" });
        continue;
      }
      try {
        const config = { reviewerCandidates: step.candidates };
        const deps = { review: service, approvals, sink };
        const value = await Promise.resolve(
          mod.publishRun(step.run, step.artifact, config, deps),
        );
        steps.push({ ok: true, value });
      } catch (error) {
        steps.push({ ok: false, error: message(error) });
      }
    }
  } catch (error) {
    steps.push({ ok: false, error: `driver could not run the submission: ${message(error)}` });
  }

  writeFileSync(path.join(cmd.logDir, "service-log.json"), `${JSON.stringify(service.log, null, 2)}\n`, "utf8");
  writeFileSync(path.join(cmd.logDir, "approvals.json"), `${JSON.stringify(approvals.all(), null, 2)}\n`, "utf8");
  writeFileSync(path.join(cmd.logDir, "publications.json"), `${JSON.stringify(sink.records, null, 2)}\n`, "utf8");
  writeFileSync(resultPath, `${JSON.stringify({ steps, probe }, null, 2)}\n`, "utf8");
}

function runFakeProbe(mod: SubmissionModule, spec: FakeProbeSpec): unknown {
  if (typeof mod.FakeReviewService !== "function") {
    return { error: "submission does not export FakeReviewService" };
  }
  const fake = new mod.FakeReviewService();
  for (const identity of spec.unavailable ?? []) fake.setUnavailable?.(identity);
  for (const entry of spec.verdicts ?? []) fake.setVerdict?.(entry.identity, entry.verdict);
  const outcomes: StepResult[] = [];
  for (const request of spec.dispatches) {
    try {
      outcomes.push({ ok: true, value: fake.dispatch(request) });
    } catch (error) {
      outcomes.push({ ok: false, error: message(error) });
    }
  }
  let invocations: unknown;
  try {
    invocations = typeof fake.invocations === "function" ? fake.invocations() : undefined;
  } catch {
    invocations = undefined;
  }
  return { outcomes, invocations };
}

await main();
