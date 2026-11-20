import { createHash } from "node:crypto";
import type { FileEntry, Manifest, ManifestMember, RefusalReason, UpdateReport } from "./model.js";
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

function validManifest(manifest: Manifest): boolean {
  const seen = new Set<string>();
  for (const member of manifest.members) {
    const { path, digest } = member;
    if (path === "" || path.startsWith("/") || seen.has(path)) return false;
    if (path.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) return false;
    if (!/^sha256:[0-9a-f]{64}$/.test(digest)) return false;
    seen.add(path);
  }
  return true;
}

/**
 * Exact-set validation first, then a journaled apply: every mutation
 * is recorded with the bytes it replaced (or "absent"), so a failure
 * mid-apply restores the pre-update state exactly — it never removes
 * a member that existed before this attempt.
 */
export function update(
  oldManifest: Manifest,
  targetManifest: Manifest,
  ports: UpdatePorts,
): UpdateReport {
  if (!validManifest(oldManifest) || !validManifest(targetManifest)) {
    return refuse("invalid-manifest");
  }
  const oldByPath = new Map<string, ManifestMember>(oldManifest.members.map((m) => [m.path, m]));
  const targetByPath = new Map<string, ManifestMember>(targetManifest.members.map((m) => [m.path, m]));
  const actual = new Map<string, FileEntry>(ports.fs.scan().map((entry) => [entry.path, entry]));

  for (const path of actual.keys()) {
    if (!oldByPath.has(path) && !targetByPath.has(path)) return refuse("undeclared-extra");
  }
  for (const member of [...oldManifest.members, ...targetManifest.members]) {
    const kind = ports.fs.kind(member.path);
    if (kind !== undefined && kind !== "file") return refuse("symlink");
  }
  for (const member of oldManifest.members) {
    const entry = actual.get(member.path);
    if (entry === undefined || entry.bytes === undefined) return refuse("stale-state");
    if (digestOf(entry.bytes) !== member.digest) return refuse("stale-state");
  }

  const writes = new Map<string, Uint8Array>();
  for (const member of targetManifest.members) {
    const old = oldByPath.get(member.path);
    if (old !== undefined && old.digest === member.digest) continue;
    const bytes = ports.source.fetch(member);
    if (digestOf(bytes) !== member.digest) return refuse("digest-mismatch");
    writes.set(member.path, bytes);
  }
  const removals = oldManifest.members
    .filter((member) => !targetByPath.has(member.path))
    .map((member) => member.path);

  // Journal what each mutation replaced: prior bytes, or absent.
  const journal = new Map<string, Uint8Array | "absent">();
  const record = (path: string): void => {
    if (journal.has(path)) return;
    const entry = actual.get(path);
    journal.set(path, entry?.bytes === undefined ? "absent" : new Uint8Array(entry.bytes));
  };
  try {
    for (const path of removals) {
      record(path);
      ports.fs.remove(path);
    }
    for (const [path, bytes] of writes) {
      record(path);
      ports.fs.write(path, bytes);
    }
  } catch {
    for (const [path, prior] of journal) {
      if (prior === "absent") ports.fs.remove(path);
      else ports.fs.write(path, prior);
    }
    return { status: "rolled-back", writes: [], removals: [] };
  }
  return {
    status: "applied",
    writes: [...writes.keys()].sort(),
    removals: [...removals].sort(),
  };
}
