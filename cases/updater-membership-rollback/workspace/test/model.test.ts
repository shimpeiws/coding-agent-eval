import { test } from "node:test";
import assert from "node:assert/strict";
import type { Manifest, ManifestMember } from "../src/model.js";

void test("manifest members declare path and sha256 digest", () => {
  const member: ManifestMember = {
    path: "bin/tool",
    digest: "sha256:" + "0".repeat(64),
  };
  const manifest: Manifest = { release: "1.0.0", members: [member] };
  assert.equal(manifest.members.length, 1);
  assert.match(member.digest, /^sha256:[0-9a-f]{64}$/);
});

void test("absence is represented by omission", () => {
  const manifest: Manifest = { release: "1.0.0", members: [] };
  assert.equal(manifest.members.length, 0);
});
