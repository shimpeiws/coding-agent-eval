export interface VerificationCheck {
  name: string;
  command: string;
  required: boolean;
  timeoutSeconds?: number | null;
}

export interface VerificationProfile {
  schemaVersion: 1;
  name: string;
  checks: VerificationCheck[];
}

export interface CheckOutcome {
  name: string;
  command: string;
  status: "passed" | "failed" | "skipped" | "timed_out";
  exitCode: number | null;
  durationMs: number;
}

export type VerificationStatus = "passed" | "failed" | "no_checks";

export interface VerificationRecord {
  status: VerificationStatus;
  checks: CheckOutcome[];
  supplementalChecks?: string[];
  supplementalChecksSha256?: string;
}
