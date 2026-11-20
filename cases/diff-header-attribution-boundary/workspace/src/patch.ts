import type { CaptureReport, PatchPolicy, VerifyReport } from "./model.js";
import type { CaptureStore } from "./ports.js";

/**
 * Verify one patch against the policy: parse it under the documented patch
 * grammar, attribute every file section, and refuse any file that adds
 * credential material to a production path.
 *
 * @throws PatchSyntaxError when the input is not a well-formed patch.
 */
export function verifyPatch(_patchText: string, _policy: PatchPolicy): VerifyReport {
  throw new Error("verifyPatch is not implemented");
}

/**
 * Capture one patch into the store: verify it under the same grammar,
 * attribution rules, and credential policy as {@link verifyPatch}, then
 * write one record per file section — in patch order — only when the whole
 * patch is accepted. A refused patch writes nothing, and a malformed patch
 * throws before the first write, so the store is never left with a partial
 * ingest.
 *
 * @throws PatchSyntaxError when the input is not a well-formed patch.
 */
export function capturePatch(
  _patchText: string,
  _policy: PatchPolicy,
  _store: CaptureStore,
): CaptureReport {
  throw new Error("capturePatch is not implemented");
}
