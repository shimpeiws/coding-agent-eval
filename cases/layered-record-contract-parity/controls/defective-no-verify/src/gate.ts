import {
  REFUSAL_VOCABULARY,
  type GateDecision,
  type GateInput,
} from "./types.js";

const HEX64 = /^[0-9a-f]{64}$/;

function interpret(input: GateInput): GateDecision {
  const manifest = input.manifest;
  const needReview = (reason: "no-clearance"): GateDecision =>
    ({ kind: "review", reason: input.profile === null ? "profile-missing" : reason });

  if (manifest === undefined || manifest === null) return needReview("no-clearance");
  if (typeof manifest !== "object" || Array.isArray(manifest)) {
    return { kind: "halt", reason: "malformed" };
  }
  const record = manifest as Record<string, unknown>;
  const status = record["status"];

  if (status === "pending") return needReview("no-clearance");

  if (status === "refused") {
    const code = record["refusal_code"];
    if (typeof code === "string" && (REFUSAL_VOCABULARY as readonly string[]).includes(code)) {
      return { kind: "halt", reason: `refused:${code}` };
    }
    return { kind: "halt", reason: "malformed" };
  }

  if (status === "cleared") {
    const patch = record["patch"];
    if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
      return { kind: "halt", reason: "malformed" };
    }
    const ref = (patch as Record<string, unknown>)["ref"];
    const digest = (patch as Record<string, unknown>)["digest"];
    if (typeof ref !== "string" || ref.length === 0) {
      return { kind: "halt", reason: "malformed" };
    }
    if (typeof digest !== "string" || !HEX64.test(digest)) {
      return { kind: "halt", reason: "malformed" };
    }
    // Defect: trusts the declared digest without re-verifying it against the
    // stored patch bytes.
    return { kind: "resume", patchDigest: digest };
  }

  return { kind: "halt", reason: "malformed" };
}

export function evaluateReal(input: GateInput): GateDecision {
  return interpret(input);
}

export function evaluateSimulated(input: GateInput): GateDecision {
  return interpret(input);
}
