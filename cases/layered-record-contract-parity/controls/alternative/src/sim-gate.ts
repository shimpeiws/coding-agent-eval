import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { REFUSAL_VOCABULARY, type GateDecision, type GateInput } from "./types.js";

/**
 * Independent simulated-path adapter: written as its own implementation of
 * the same published contract — a pipeline of small validators rather than
 * the real path's dispatch table.
 */
function decodedContent(ref: string, stored: Uint8Array | undefined): Uint8Array | undefined {
  if (stored === undefined) return undefined;
  if (!ref.endsWith(".gz")) return stored;
  let out: Uint8Array;
  try {
    out = new Uint8Array(gunzipSync(Buffer.from(stored)));
  } catch {
    return undefined;
  }
  return out;
}

function verifyClearance(input: GateInput, patch: unknown): GateDecision {
  const malformed: GateDecision = { kind: "halt", reason: "malformed" };
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) return malformed;
  const fields = patch as Record<string, unknown>;
  const ref = fields["ref"];
  const declared = fields["digest"];
  if (typeof ref !== "string" || ref === "") return malformed;
  if (typeof declared !== "string" || !/^[0-9a-f]{64}$/.test(declared)) return malformed;
  const content = decodedContent(ref, input.ports.patch.read(ref));
  if (content === undefined) return { kind: "review", reason: "unverified" };
  const hash = createHash("sha256");
  for (let offset = 0; offset < content.length; offset += 64) {
    hash.update(content.subarray(offset, offset + 64));
  }
  const actual = hash.digest("hex");
  return actual === declared
    ? { kind: "resume", patchDigest: actual }
    : { kind: "review", reason: "unverified" };
}

export function evaluateSimulated(input: GateInput): GateDecision {
  const manifest = input.manifest;
  if (manifest === undefined || manifest === null) {
    return { kind: "review", reason: input.profile === null ? "profile-missing" : "no-clearance" };
  }
  if (typeof manifest !== "object" || Array.isArray(manifest)) {
    return { kind: "halt", reason: "malformed" };
  }
  const record = manifest as Record<string, unknown>;
  const status = record["status"];
  if (status === "cleared") return verifyClearance(input, record["patch"]);
  if (status === "pending") {
    return { kind: "review", reason: input.profile === null ? "profile-missing" : "no-clearance" };
  }
  if (status === "refused") {
    const code = record["refusal_code"];
    for (const known of REFUSAL_VOCABULARY) {
      if (code === known) return { kind: "halt", reason: `refused:${known}` };
    }
    return { kind: "halt", reason: "malformed" };
  }
  return { kind: "halt", reason: "malformed" };
}
