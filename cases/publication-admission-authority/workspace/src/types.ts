/** One actor's live admission to the PR-wide publication surface. */
export interface Admission {
  /** The actor this admission was issued to. */
  readonly actor: string;
  /** Whether this admission is still live. Once false it never becomes live again. */
  live(): boolean;
  /** End this admission. Idempotent; ends only this admission, never another actor's. */
  release(): void;
}

/** PR-wide admission authority. At most one actor holds admission at a time. */
export interface AdmissionService {
  /**
   * Try to take PR-wide admission for `actor`.
   * Returns the actor's admission, or `undefined` when another actor currently
   * holds admission. An admission can later be revoked by the service
   * (expiry or takeover); a revoked admission stays dead.
   */
  acquire(actor: string): Admission | undefined;
  /** The actor currently holding admission, or `undefined` when free. */
  holder(): string | undefined;
}

/** One write to the shared PR-wide review surface. */
export type SurfaceWrite =
  | { kind: "signal"; state: "in_progress" | "reviewed" | "error"; detail?: string }
  | { kind: "result"; verdict: "clean" | "findings"; summary: string };

/**
 * The shared PR-wide review surface. It performs no admission check — like the
 * real remote it records whatever it is sent. Legitimacy is the caller's
 * obligation: a write is valid only while the writing attempt holds live
 * admission.
 */
export interface SharedSurface {
  publish(write: SurfaceWrite): void;
}

/** A diagnostic entry in one run's local log. Never a shared-surface write. */
export interface DiagnosticEntry {
  kind: "published" | "refused" | "lost";
  detail: string;
}

/** Run-local diagnostics: the only place a non-admitted run may report. */
export interface RunDiagnostics {
  record(entry: DiagnosticEntry): void;
}

/** The ordered publications an admitted run must emit. */
export interface ReviewPlan {
  readonly publications: readonly SurfaceWrite[];
}

export interface AttemptRequest {
  actor: string;
  admission: AdmissionService;
  surface: SharedSurface;
  diagnostics: RunDiagnostics;
  plan: ReviewPlan;
}

export interface AttemptReport {
  /** `published` when admitted and every planned write went out; `refused`
      when admission was denied; `lost` when admission was revoked mid-attempt. */
  outcome: "published" | "refused" | "lost";
  /** For `refused`: the actor holding admission, if any. */
  reason?: string;
  /** How many planned writes were actually published. */
  writes: number;
}
