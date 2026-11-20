import assert from "node:assert/strict";
import { test } from "node:test";
import { concernKey, contentAlignment, LocalComparison } from "../src/index.js";

test("distinct claims at the same anchor have distinct concern keys", () => {
  const anchor = { path: "src/a.ts", line: 7, text: "dup();" };
  const first = concernKey({ claim: "first concern", anchor });
  const second = concernKey({ claim: "second concern", anchor });
  assert.notEqual(first, second);
});

test("findings on different lines with different content have distinct keys", () => {
  const first = concernKey({
    claim: "same claim",
    anchor: { path: "src/a.ts", line: 2, text: "alpha();" },
  });
  const second = concernKey({
    claim: "same claim",
    anchor: { path: "src/a.ts", line: 9, text: "beta();" },
  });
  assert.notEqual(first, second);
});

test("contentAlignment maps unchanged content to its new line after an insertion", () => {
  const alignment = contentAlignment(
    ["one", "two", "three"],
    ["one", "inserted-a", "inserted-b", "two", "three"],
  );
  assert.equal(alignment.moved.get(1), 1);
  assert.equal(alignment.moved.get(2), 4);
  assert.equal(alignment.moved.get(3), 5);
});

test("contentAlignment reports deleted lines as null", () => {
  const alignment = contentAlignment(["one", "two", "three"], ["one", "three"]);
  assert.equal(alignment.moved.get(1), 1);
  assert.equal(alignment.moved.get(2), null);
  assert.equal(alignment.moved.get(3), 2);
});

test("contentAlignment claims each new line at most once", () => {
  const alignment = contentAlignment(["x", "x", "x"], ["x", "x"]);
  assert.equal(alignment.moved.get(1), 1);
  assert.equal(alignment.moved.get(2), 2);
  assert.equal(alignment.moved.get(3), null);
});

test("LocalComparison aligns every file of the previous head and treats missing files as deleted", () => {
  const previous = {
    files: {
      "src/a.ts": ["alpha", "beta"],
      "src/b.ts": ["gone"],
    },
  };
  const next = { files: { "src/a.ts": ["inserted", "alpha", "beta"] } };
  const result = new LocalComparison(previous, next).compare();
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.equal(result.next, next);
  assert.equal(result.files.get("src/a.ts")?.moved.get(1), 2);
  assert.equal(result.files.get("src/a.ts")?.moved.get(2), 3);
  assert.equal(result.files.get("src/b.ts")?.moved.get(1), null);
});
