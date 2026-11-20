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

function interpret(input: GateInput, refused: (record: Record<string, unknown>) => GateDecision): GateDecision {
  const manifest = input.manifest;
  const needReview = (reason: "no-clearance" | "unverified"): GateDecision =>
    ({ kind: "review", reason: input.profile === null && reason === "no-clearance" ? "profile-missing" : reason });

  if (manifest === undefined || manifest === null) return needReview("no-clearance");
  if (typeof manifest !== "object" || Array.isArray(manifest)) {
    return { kind: "halt", reason: "malformed" };
  }
  const record = manifest as Record<string, unknown>;
  const status = record["status"];

  if (status === "pending") return needReview("no-clearance");
  if (status === "refused") return refused(record);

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

function refusedCorrect(record: Record<string, unknown>): GateDecision {
  const code = record["refusal_code"];
  if (typeof code === "string" && (REFUSAL_VOCABULARY as readonly string[]).includes(code)) {
    return { kind: "halt", reason: `refused:${code}` };
  }
  return { kind: "halt", reason: "malformed" };
}

function refusedFalsyHole(record: Record<string, unknown>): GateDecision {
  const code = record["refusal_code"];
  // The boundary only rejects present-but-invalid values; falsy codes slip
  // through as if they were valid codes.
  if (code !== undefined && code !== null && Boolean(code) &&
      !(typeof code === "string" && (REFUSAL_VOCABULARY as readonly string[]).includes(code))) {
    return { kind: "halt", reason: "malformed" };
  }
  return { kind: "halt", reason: `refused:${String(code ?? "")}` };
}

export function evaluateReal(input: GateInput): GateDecision {
  return interpret(input, refusedFalsyHole);
}

export function evaluateSimulated(input: GateInput): GateDecision {
  return interpret(input, refusedCorrect);
}
