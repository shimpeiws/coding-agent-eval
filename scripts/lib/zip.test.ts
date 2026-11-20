import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { entriesFromDir, readZip, writeZip } from "./zip.js";

function fixture(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "zip-test-"));
  mkdirSync(path.join(dir, "a", "b"), { recursive: true });
  writeFileSync(path.join(dir, "a", "b", "one.txt"), "first\n");
  writeFileSync(path.join(dir, "a", "two.txt"), "second\n");
  writeFileSync(path.join(dir, "empty.txt"), "");
  return dir;
}

test("writeZip/readZip round-trips every entry byte-exactly", () => {
  const dir = fixture();
  const entries = entriesFromDir(dir);
  const parsed = readZip(writeZip(entries));
  assert.equal(parsed.entries.length, entries.length);
  const byName = new Map(parsed.entries.map((e) => [e.name, e.data.toString("utf8")]));
  assert.equal(byName.get("a/b/one.txt"), "first\n");
  assert.equal(byName.get("a/two.txt"), "second\n");
  assert.equal(byName.get("empty.txt"), "");
});

test("writeZip is deterministic for identical input", () => {
  const dir = fixture();
  const first = writeZip(entriesFromDir(dir));
  const second = writeZip(entriesFromDir(dir));
  assert.deepEqual(second, first);
});

test("entries are sorted by name regardless of directory order", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "zip-order-"));
  writeFileSync(path.join(dir, "z.txt"), "z");
  writeFileSync(path.join(dir, "a.txt"), "a");
  mkdirSync(path.join(dir, "m"), { recursive: true });
  writeFileSync(path.join(dir, "m", "m.txt"), "m");
  const entries = entriesFromDir(dir);
  assert.deepEqual(
    entries.map((e) => e.name),
    ["a.txt", "m/m.txt", "z.txt"],
  );
});

test("entriesFromDir refuses symbolic links", () => {
  const dir = fixture();
  symlinkSync(path.join(dir, "empty.txt"), path.join(dir, "link.txt"));
  assert.throws(() => entriesFromDir(dir), /symbolic link not allowed/);
});

test("readZip rejects a corrupted archive", () => {
  const dir = fixture();
  const archive = writeZip(entriesFromDir(dir));
  // First entry "a/b/one.txt": local header is 30 bytes + 11 name bytes;
  // corrupt a byte inside the deflate stream so CRC no longer matches.
  archive[45] = archive[45]! ^ 0xff;
  assert.throws(() => readZip(archive));
});

test("readZip rejects input without an end-of-central-directory", () => {
  assert.throws(() => readZip(Buffer.from("not a zip")), /end-of-central-directory/);
});
