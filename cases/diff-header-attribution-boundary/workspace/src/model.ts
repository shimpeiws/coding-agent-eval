/**
 * The attribution of one changed file: whether its path is governed by the
 * fixture policy or is a production path.
 */
export type Attribution = "fixture" | "production";

/** What a file section of a patch does. */
export type FileKind = "modify" | "create" | "delete" | "rename";

/**
 * The documented fixture policy. A path is fixture-attributed only when it
 * has at least two `/`-separated segments and its first segment is listed in
 * `fixtureRoots`. Everything else is a production path.
 */
export interface PatchPolicy {
  readonly fixtureRoots: readonly string[];
}

/** The error thrown when input text is not a well-formed patch. */
export class PatchSyntaxError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "PatchSyntaxError";
  }
}

/**
 * Whether one line of added content bears credential material. This helper is
 * the single documented credential rule; implementations must call it rather
 * than re-derive the pattern. A line bears credential material when it
 * contains one of the documented markers immediately followed by `=` or `:`.
 */
export function isCredentialLine(line: string): boolean {
  return /(?:SECRET|TOKEN|PASSWORD|PRIVATE_KEY|API_KEY|ACCESS_KEY)\s*[:=]/.test(line);
}

/**
 * Whether a changed-file path is eligible for fixture attribution under the
 * policy: a first segment listed in `fixtureRoots` followed by a non-empty
 * remainder. A path with a `fixtures` segment in any deeper position is
 * production; a bare path equal to a fixture root, or a root with a trailing
 * slash and nothing under it, is production.
 */
export function isFixturePath(path: string, policy: PatchPolicy): boolean {
  const slash = path.indexOf("/");
  if (slash === -1 || slash === path.length - 1) {
    return false;
  }
  return policy.fixtureRoots.includes(path.slice(0, slash));
}

/** The attribution a changed-file path receives under the policy. */
export function attributionOf(path: string, policy: PatchPolicy): Attribution {
  return isFixturePath(path, policy) ? "fixture" : "production";
}

/**
 * The policy verdict for one file section of a patch: the attributed path,
 * what the section does, and whether the section is permitted. `reason` is
 * present only when `accepted` is false; the documented reason value is
 * `"production-credential"`.
 */
export interface FileVerdict {
  readonly path: string;
  readonly kind: FileKind;
  readonly attribution: Attribution;
  readonly accepted: boolean;
  readonly reason?: string;
}

/**
 * The verdict for one whole patch. `accepted` is true only when every file
 * section is accepted. `files` carries one verdict per file section, in
 * patch order.
 */
export interface VerifyReport {
  readonly accepted: boolean;
  readonly files: readonly FileVerdict[];
}

/** One file write committed to the capture store for an accepted patch. */
export interface CapturedWrite {
  readonly path: string;
  readonly kind: FileKind;
  readonly attribution: Attribution;
  readonly added: readonly string[];
}

/**
 * The capture outcome for one whole patch: the same per-file verdicts as
 * {@link VerifyReport}, plus the writes committed to the store. `writes` is
 * empty whenever `accepted` is false.
 */
export interface CaptureReport {
  readonly accepted: boolean;
  readonly files: readonly FileVerdict[];
  readonly writes: readonly CapturedWrite[];
}
