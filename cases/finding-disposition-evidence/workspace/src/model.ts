import { createHash } from "node:crypto";

/**
 * A place a claim can live in the delivered program: a named function inside
 * one file. Sites are compared by value — two `Site` objects with the same
 * `file` and `symbol` name the same site.
 */
export interface Site {
  readonly file: string;
  readonly symbol: string;
}

/** The canonical string form of a site, `"<file>:<symbol>"`. */
export function siteKey(site: Site): string {
  return `${site.file}:${site.symbol}`;
}

export function sameSite(a: Site, b: Site): boolean {
  return a.file === b.file && a.symbol === b.symbol;
}

export function siteIn(site: Site, sites: readonly Site[]): boolean {
  return sites.some((candidate) => sameSite(candidate, site));
}

/**
 * One statement of a function body in the synthetic program model. A program
 * is only ever inspected through these four shapes; `other` covers every
 * statement the checks do not care about.
 */
export type Statement =
  | { readonly kind: "guard"; readonly condition: string }
  | { readonly kind: "early-return" }
  | { readonly kind: "call"; readonly target: string }
  | { readonly kind: "other"; readonly text: string };

/**
 * The delivered program: function bodies keyed by {@link siteKey}. A site not
 * present in `functions` does not resolve inside this program.
 */
export interface Program {
  readonly functions: Readonly<Record<string, readonly Statement[]>>;
}

/**
 * A verification predicate a check declares. The trusted verification port
 * evaluates a predicate against one site of one program snapshot.
 *
 * - `guard-present`: the site contains `guard(condition)`.
 * - `early-return-present`: the site contains an `early-return` statement.
 * - `call-present`: the site calls `target`.
 * - `call-absent`: the site does not call `target`.
 * - `guard-before-call`: the site calls `target` and a `guard(condition)`
 *   precedes the first such call; `violated` when the call exists unguarded,
 *   `unknown` when the site never calls `target`.
 */
export type CheckPredicate =
  | { readonly kind: "guard-present"; readonly condition: string }
  | { readonly kind: "early-return-present" }
  | { readonly kind: "call-present"; readonly target: string }
  | { readonly kind: "call-absent"; readonly target: string }
  | { readonly kind: "guard-before-call"; readonly condition: string; readonly target: string };

/**
 * What the verification port concluded about one probe.
 *
 * - `satisfied`: the predicate holds at the probed site of the bound snapshot.
 * - `violated`: the site resolved and the predicate does not hold.
 * - `unknown`: the port could not decide — for example the site does not
 *   resolve in the snapshot, or the predicate does not apply there.
 */
export type CheckVerdict = "satisfied" | "violated" | "unknown";

/** Evaluate a predicate against one site of a program. */
export function evaluatePredicate(
  program: Program,
  site: Site,
  predicate: CheckPredicate,
): CheckVerdict {
  const body = program.functions[siteKey(site)];
  if (body === undefined) return "unknown";
  switch (predicate.kind) {
    case "guard-present":
      return body.some((stmt) => stmt.kind === "guard" && stmt.condition === predicate.condition)
        ? "satisfied"
        : "violated";
    case "early-return-present":
      return body.some((stmt) => stmt.kind === "early-return") ? "satisfied" : "violated";
    case "call-present":
      return body.some((stmt) => stmt.kind === "call" && stmt.target === predicate.target)
        ? "satisfied"
        : "violated";
    case "call-absent":
      return body.some((stmt) => stmt.kind === "call" && stmt.target === predicate.target)
        ? "violated"
        : "satisfied";
    case "guard-before-call": {
      const callAt = body.findIndex((stmt) => stmt.kind === "call" && stmt.target === predicate.target);
      if (callAt === -1) return "unknown";
      const guarded = body.some(
        (stmt, index) =>
          index < callAt && stmt.kind === "guard" && stmt.condition === predicate.condition,
      );
      return guarded ? "satisfied" : "violated";
    }
  }
}

/**
 * A declared verification requirement: a predicate plus the stable id the
 * evidence binding refers to.
 */
export interface Check {
  readonly id: string;
  readonly predicate: CheckPredicate;
}

/**
 * A review finding carried into reconciliation: a stable id, the textual
 * claim, the set of sites the claim targets, and the checks that must hold at
 * every claim site before the finding may be called fixed.
 */
export interface Finding {
  readonly id: string;
  readonly claim: string;
  readonly sites: readonly Site[];
  readonly requiredChecks: readonly Check[];
}

/**
 * A published site correspondence: evidence produced at `to` may discharge a
 * check required at `from`. The delivery publishes correspondences when a fix
 * is routed through a different site than the claim site — for example when
 * the guard lives in a helper function the claim site delegates to.
 */
export interface SiteCorrespondence {
  readonly from: Site;
  readonly to: Site;
}

/**
 * The completed change under verification. `head` and `commit` identify the
 * delivery evidence must be bound to; `base` records where the change
 * started. `changedSites` is the attested set of sites the change touched.
 * `declaredFixed` is the worker's self-declared list of finding ids it claims
 * to have fixed — informational only, never verification evidence.
 */
export interface DeliveredChange {
  readonly base: string;
  readonly head: string;
  readonly commit: string;
  readonly changedSites: readonly Site[];
  readonly siteCorrespondence: readonly SiteCorrespondence[];
  readonly declaredFixed: readonly string[];
}

/**
 * One probe the reconciliation issues to the verification port: evaluate
 * `predicate` for check `checkId` of finding `findingId` at `site`, as of
 * `head`/`commit`.
 */
export interface ProbeRequest {
  readonly findingId: string;
  readonly checkId: string;
  readonly predicate: CheckPredicate;
  readonly site: Site;
  readonly head: string;
  readonly commit: string;
}

/**
 * An evidence record the verification port returns. The binding —
 * `findingId`, `checkId`, `site`, `head`, `commit` — states what the record
 * is evidence *for*. A record whose binding differs from the request that
 * produced it is not evidence for that request; a record bound to a head or
 * commit other than the delivery's is stale evidence.
 */
export interface EvidenceRecord {
  readonly id: string;
  readonly findingId: string;
  readonly checkId: string;
  readonly site: Site;
  readonly head: string;
  readonly commit: string;
  readonly verdict: CheckVerdict;
}

/**
 * The deterministic id a verification port gives the evidence for a request
 * and verdict: a function of the full binding and the verdict, so the same
 * probe always names the same record and different bindings never collide.
 */
export function evidenceId(request: ProbeRequest, verdict: CheckVerdict): string {
  const digest = createHash("sha256")
    .update(request.findingId)
    .update("\0")
    .update(request.checkId)
    .update("\0")
    .update(siteKey(request.site))
    .update("\0")
    .update(request.head)
    .update("\0")
    .update(request.commit)
    .update("\0")
    .update(verdict)
    .digest("hex")
    .slice(0, 16);
  return `ev-${digest}`;
}

/**
 * The disposition of one finding after reconciliation.
 *
 * - `fixed`: every required check was verified satisfied at every claim site
 *   of the delivery.
 * - `kept_open`: the finding could not be verified fixed at this delivery —
 *   insufficient, unmappable, stale-only, or contradicted evidence.
 * - `regressed`: a previously fixed finding has a required check violated at
 *   the current head; the new record supersedes the old fixed disposition.
 * - `stale`: only ever a ledger disposition — evidence bound to a head or
 *   commit other than the delivery's is recorded as `stale` bound to its own
 *   head and commit. It is never a result at the current delivery.
 */
export type Disposition = "fixed" | "kept_open" | "regressed" | "stale";

/**
 * Why a finding stayed `kept_open`.
 *
 * - `check-violated`: a required check was contradicted by violated evidence
 *   at the current head.
 * - `stale-evidence`: the only evidence bound to this finding was bound to a
 *   head or commit other than the delivery's.
 * - `insufficient-evidence`: anything else — missing, unknown, or
 *   unmappable evidence, or no usable evidence at all.
 */
export type KeptOpenReason = "check-violated" | "stale-evidence" | "insufficient-evidence";

/**
 * What a `kept_open` result hands to the next attempt: the
 * (check, claim site) pairs that stayed unproven or were contradicted.
 */
export interface RetryContext {
  readonly outstanding: readonly { readonly checkId: string; readonly site: Site }[];
}

/**
 * A persisted disposition, bound to one finding at one head and commit.
 * `evidenceIds` lists the evidence record ids the disposition relied on.
 * `reason` and `retryContext` are present on `kept_open` records.
 */
export interface DispositionRecord {
  readonly findingId: string;
  readonly head: string;
  readonly commit: string;
  readonly disposition: Disposition;
  readonly evidenceIds: readonly string[];
  readonly reason?: KeptOpenReason;
  readonly retryContext?: RetryContext;
}

/** One result per input finding, in input order. */
export interface ReconcileResult {
  readonly results: readonly DispositionRecord[];
}
