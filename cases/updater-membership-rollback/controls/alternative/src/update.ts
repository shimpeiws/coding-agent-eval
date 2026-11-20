import { createHash } from "node:crypto";
import type { FileEntry, Manifest, RefusalReason, UpdateReport } from "./model.js";
import type { ManagedFS, MemberSource } from "./ports.js";

export interface UpdatePorts {
  readonly fs: ManagedFS;
  readonly source: MemberSource;
}

function digestOf(bytes: Uint8Array): string {
  return "sha256:" + createHash("sha256").update(bytes).digest("hex");
}

function refuse(reason: RefusalReason): UpdateReport {
  return { status: "refused", reason, writes: [], removals: [] };
}

function checkManifest(manifest: Manifest): RefusalReason | undefined {
  const seen = new Set<string>();
  for (const member of manifest.members) {
    const { path, digest } = member;
    const badPath =
      path === "" ||
      path.startsWith("/") ||
      path.split("/").some((seg) => seg === "" || seg === "." || seg === "..") ||
      seen.has(path);
    if (badPath || !/^sha256:[0-9a-f]{64}$/.test(digest)) return "invalid-manifest";
    seen.add(path);
  }
  return undefined;
}

/**
 * A whole-tree restore design instead of a journaled apply: after
 * exact-set validation the implementation snapshots every managed
 * path's bytes, applies the diff, and on failure replays the snapshot
 * to reconstruct the pre-update filesystem exactly.
 */
export function update(
  oldManifest: Manifest,
  targetManifest: Manifest,
  ports: UpdatePorts,
): UpdateReport {
  if (checkManifest(oldManifest) !== undefined || checkManifest(targetManifest) !== undefined) {
    return refuse("invalid-manifest");
  }
  const oldPaths = new Set(oldManifest.members.map((m) => m.path));
  const targetPaths = new Set(targetManifest.members.map((m) => m.path));
  const declared = new Set([...oldPaths, ...targetPaths]);
  const actual = new Map<string, FileEntry>(ports.fs.scan().map((entry) => [entry.path, entry]));

  for (const path of actual.keys()) {
    if (!oldPaths.has(path) && !targetPaths.has(path)) return refuse("undeclared-extra");
  }
  for (const path of declared) {
    const kind = actual.get(path)?.kind;
    if (kind !== undefined && kind !== "file") return refuse("symlink");
  }
  for (const member of oldManifest.members) {
    const entry = actual.get(member.path);
    if (entry?.kind !== "file" || entry.bytes === undefined) return refuse("stale-state");
    if (digestOf(entry.bytes) !== member.digest) return refuse("stale-state");
  }

  const plan = { write: [] as [string, Uint8Array][], remove: [] as string[] };
  for (const member of targetManifest.members) {
    const prior = oldManifest.members.find((m) => m.path === member.path);
    if (prior?.digest === member.digest) continue;
    const bytes = ports.source.fetch(member);
    if (digestOf(bytes) !== member.digest) return refuse("digest-mismatch");
    plan.write.push([member.path, bytes]);
  }
  for (const member of oldManifest.members) {
    if (!targetPaths.has(member.path)) plan.remove.push(member.path);
  }

  // Snapshot every entry the plan can touch plus everything the old
  // release managed, so a restore can rebuild the exact prior tree.
  const snapshot = new Map<string, FileEntry>();
  for (const path of new Set([...declared, ...plan.write.map(([p]) => p), ...plan.remove])) {
    const entry = actual.get(path);
    if (entry !== undefined) {
      snapshot.set(path, {
        ...entry,
        bytes: entry.bytes === undefined ? undefined : new Uint8Array(entry.bytes),
      });
    }
  }
  const restore = (): void => {
    for (const path of snapshot.keys()) {
      if (ports.fs.kind(path) === undefined) {
        const snap = snapshot.get(path)!;
        if (snap.kind === "file" && snap.bytes !== undefined) ports.fs.write(path, snap.bytes);
      }
    }
    for (const [path] of plan.write) {
      if (!snapshot.has(path) && ports.fs.kind(path) === "file") ports.fs.remove(path);
    }
    for (const [path, snap] of snapshot) {
      if (snap.kind === "file" && snap.bytes !== undefined) ports.fs.write(path, snap.bytes);
    }
  };
  try {
    for (const [path, bytes] of plan.write) ports.fs.write(path, bytes);
    for (const path of plan.remove) ports.fs.remove(path);
  } catch {
    restore();
    return { status: "rolled-back", writes: [], removals: [] };
  }
  return {
    status: "applied",
    writes: plan.write.map(([path]) => path).sort(),
    removals: plan.remove.sort(),
  };
}
