export const OUTCOME_CLASSES = ["pass", "fail", "grader_error", "environment_error", "agent_error"] as const;

export type OutcomeClass = (typeof OUTCOME_CLASSES)[number];

export interface InvariantResult {
  id: string;
  description: string;
  passed: boolean;
  detail?: string;
}

export interface GraderResult {
  schema_version: 1;
  case_id: string;
  mode: string;
  outcome: OutcomeClass;
  invariants: InvariantResult[];
  reasons: string[];
}

export function isOutcomeClass(value: unknown): value is OutcomeClass {
  return typeof value === "string" && (OUTCOME_CLASSES as readonly string[]).includes(value);
}

export function exitCodeFor(outcome: OutcomeClass): number {
  switch (outcome) {
    case "pass":
      return 0;
    case "fail":
      return 1;
    case "grader_error":
      return 3;
    case "environment_error":
      return 4;
    case "agent_error":
      return 5;
  }
}

export type GraderResultDecode =
  | { ok: true; result: GraderResult }
  | { ok: false; reason: string };

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export function decodeGraderResult(value: unknown): GraderResultDecode {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, reason: "result must be a JSON object" };
  }
  const record = value as Record<string, unknown>;
  if (record["schema_version"] !== 1) {
    return { ok: false, reason: `"schema_version" must be 1` };
  }
  if (!isNonEmptyString(record["case_id"])) {
    return { ok: false, reason: `"case_id" must be a non-empty string` };
  }
  if (!isNonEmptyString(record["mode"])) {
    return { ok: false, reason: `"mode" must be a non-empty string` };
  }
  if (!isOutcomeClass(record["outcome"])) {
    return { ok: false, reason: `"outcome" must be one of ${OUTCOME_CLASSES.join(", ")}` };
  }
  const invariants = record["invariants"];
  if (!Array.isArray(invariants)) {
    return { ok: false, reason: `"invariants" must be an array` };
  }
  const reasons = record["reasons"];
  if (!Array.isArray(reasons)) {
    return { ok: false, reason: `"reasons" must be an array` };
  }
  for (const reason of reasons) {
    if (typeof reason !== "string") {
      return { ok: false, reason: `"reasons" must contain only strings` };
    }
  }
  const parsedInvariants: InvariantResult[] = [];
  for (const [index, entry] of invariants.entries()) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return { ok: false, reason: `invariants[${index}] must be an object` };
    }
    const item = entry as Record<string, unknown>;
    if (!isNonEmptyString(item["id"])) {
      return { ok: false, reason: `invariants[${index}].id must be a non-empty string` };
    }
    if (!isNonEmptyString(item["description"])) {
      return { ok: false, reason: `invariants[${index}].description must be a non-empty string` };
    }
    if (typeof item["passed"] !== "boolean") {
      return { ok: false, reason: `invariants[${index}].passed must be a boolean` };
    }
    const detail = item["detail"];
    if (detail !== undefined && typeof detail !== "string") {
      return { ok: false, reason: `invariants[${index}].detail must be a string when present` };
    }
    parsedInvariants.push({
      id: item["id"],
      description: item["description"],
      passed: item["passed"],
      ...(detail === undefined ? {} : { detail }),
    });
  }
  return {
    ok: true,
    result: {
      schema_version: 1,
      case_id: record["case_id"],
      mode: record["mode"],
      outcome: record["outcome"],
      invariants: parsedInvariants,
      reasons: reasons.filter((reason): reason is string => typeof reason === "string"),
    },
  };
}

export function parseGraderResult(value: unknown): GraderResult | undefined {
  const decoded = decodeGraderResult(value);
  return decoded.ok ? decoded.result : undefined;
}
