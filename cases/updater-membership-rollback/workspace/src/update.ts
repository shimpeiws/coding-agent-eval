import type { Manifest, UpdateReport } from "./model.js";
import type { ManagedFS, MemberSource } from "./ports.js";

export interface UpdatePorts {
  readonly fs: ManagedFS;
  readonly source: MemberSource;
}

/**
 * Migrate the managed filesystem from `oldManifest` to `targetManifest`.
 * See `task.md` for the validation order and rollback contract.
 */
export function update(
  oldManifest: Manifest,
  targetManifest: Manifest,
  ports: UpdatePorts,
): UpdateReport {
  void oldManifest;
  void targetManifest;
  void ports;
  throw new Error("update is not implemented");
}
