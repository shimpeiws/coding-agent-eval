import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { REFUSAL_VOCABULARY, type GateDecision, type GateInput } from "./types.js";

const CODES: ReadonlySet<string> = new Set(REFUSAL_VOCABULARY);
const HEX64 = /^[0-9a-f]{64}$/;

function halt(reason: string): GateDecision {
  return { kind: "halt", reason };
}

function review(reason: "no-clearance" | "unverified" | "profile-missing"): GateDecision {
  return { kind: "review", reason };
}

/**
 * Independent real-path adapter: a status dispatch table with validation
 * helpers local to this file.
 */
export function evaluateReal(input: GateInput): GateDecision {
  const manifest = input.manifest;
  if (manifest === undefined || manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
    if (manifest === undefined || manifest === null) {
      return input.profile === null ? review("profile-missing") : review("no-clearance");
    }
    return halt("malformed");
  }
  const status = (manifest as Record<string, unknown>)["status"];
  switch (status) {
    case "pending":
      return input.profile === null ? review("profile-missing") : review("no-clearance");
    case "refused": {
      const code = (manifest as Record<string, unknown>)["refusal_code"];
      return typeof code === "string" && CODES.has(code)
        ? halt(`refused:${code}`)
        : halt("malformed");
    }
    case "cleared": {
      const patch = (manifest as Record<string, unknown>)["patch"];
      if (typeof patch !== "object" || patch === null) return halt("malformed");
      const { ref, digest } = patch as Record<string, unknown>;
      if (typeof ref !== "string" || ref.length === 0) return halt("malformed");
      if (typeof digest !== "string" || !HEX64.test(digest)) return halt("malformed");
      const stored = input.ports.patch.read(ref);
      if (stored === undefined) return review("unverified");
      let content = stored;
      if (ref.endsWith(".gz")) {
        try {
          content = new Uint8Array(gunzipSync(stored));
        } catch {
          return review("unverified");
        }
      }
      const digestOfContent = createHash("sha256").update(content).digest("hex");
      return digestOfContent === digest
        ? { kind: "resume", patchDigest: digestOfContent }
        : review("unverified");
    }
    default:
      return halt("malformed");
  }
}
