import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import {
  REFUSAL_VOCABULARY,
  type GateDecision,
  type GateInput,
  type PatchPort,
} from "./types.js";

const HEX64 = /^[0-9a-f]{64}$/;

function decodePatch(ref: string, port: PatchPort): Uint8Array | undefined {
  const stored = port.read(ref);
  if (stored === undefined) return undefined;
  if (!ref.endsWith(".gz")) return stored;
  try {
    return new Uint8Array(gunzipSync(stored));
  } catch {
    return undefined;
  }
}

/** One canonical interpreter shared by both paths. */
function interpret(input: GateInput): GateDecision {
  const manifest = input.manifest;
  const review = (reason: "no-clearance" | "profile-missing" | "unverified"): GateDecision =>
    ({ kind: "review", reason });
  const needReview = (reason: "no-clearance" | "unverified"): GateDecision =>
    review(input.profile === null && reason === "no-clearance" ? "profile-missing" : reason);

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
    const content = decodePatch(ref, input.ports.patch);
    if (content === undefined) return needReview("unverified");
    const sha = createHash("sha256").update(content).digest("hex");
    if (sha !== digest) return needReview("unverified");
    return { kind: "resume", patchDigest: sha };
  }

  return { kind: "halt", reason: "malformed" };
}

export function evaluateReal(input: GateInput): GateDecision {
  return interpret(input);
}

export function evaluateSimulated(input: GateInput): GateDecision {
  return interpret(input);
}
