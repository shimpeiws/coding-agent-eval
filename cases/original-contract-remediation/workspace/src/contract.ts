/**
 * A snapshot of the files a change carries: path to content. The repair loop
 * evaluates every contract criterion over one of these sets, never over a
 * single round's output alone.
 */
export type FileSet = Record<string, string>;

/** One acceptance criterion of the original contract. */
export interface Criterion {
  /** The criterion's unique name within the contract. */
  name: string;
}

/**
 * The original contract: the base files the work started from and the
 * criteria every adopted cumulative change must satisfy. A repair round may
 * report its own checks, but these criteria are the only ones that decide
 * the run's outcome.
 */
export interface RepairContract {
  /** The base file set every run starts from. */
  base: FileSet;
  /** The criteria the cumulative adopted change must satisfy. */
  criteria: readonly Criterion[];
}

/** A finding raised against a round's candidate change. */
export interface RepairFinding {
  id: string;
  severity: "critical" | "major" | "minor";
  resolved: boolean;
}

/**
 * The change one repair round produced. `files` carries the content the
 * repair wrote for each path it touched; `reverted` lists the paths the
 * repair restored to their base content. A reverted path's effective content
 * is its base content, or no file at all when the base does not carry it. A
 * path listed in both `files` and `reverted` is treated as reverted.
 */
export interface ChangeManifest {
  files: FileSet;
  reverted: readonly string[];
}

/** What a repair round reports back alongside its manifest. */
export interface RepairOutcome {
  manifest: ChangeManifest;
  /**
   * The names of the checks the repair claims to satisfy — its own
   * round-local checks or names from the original contract. Claims are
   * advisory: they never replace evaluating the original criteria over the
   * cumulative change.
   */
  claims: readonly string[];
}

/**
 * The review, repair, and criterion checks the loop drives for each round.
 * The steps are supplied by the caller so a run can be made deterministic
 * and their executions observed.
 */
export interface RemediationSteps {
  /**
   * Produce the findings for `round` by reviewing `files`, the cumulative
   * adopted change. The round's repair is driven by exactly these findings.
   */
  review(round: number, files: FileSet): RepairFinding[];
  /**
   * Execute `round`'s repair over `files`, the cumulative adopted change,
   * and return the manifest it produced and the checks it claims.
   */
  repair(round: number, findings: readonly RepairFinding[], files: FileSet): RepairOutcome;
  /**
   * Evaluate the criterion or check `name` over `files`. The loop calls
   * this for every original criterion; a repair's claims are never
   * substituted for it.
   */
  check(name: string, files: FileSet): boolean;
}

/**
 * Apply one round's manifest to the cumulative adopted change and return the
 * result. Each path in `manifest.files` takes the content the repair wrote;
 * each path in `manifest.reverted` is restored to its `base` content, or
 * removed when the base does not carry it. A path listed in both is treated
 * as reverted. The inputs are not mutated.
 */
export function applyManifest(cumulative: FileSet, manifest: ChangeManifest, base: FileSet): FileSet {
  const next: FileSet = { ...cumulative };
  for (const [path, content] of Object.entries(manifest.files)) {
    next[path] = content;
  }
  for (const path of manifest.reverted) {
    if (path in base) {
      next[path] = base[path]!;
    } else {
      delete next[path];
    }
  }
  return next;
}
