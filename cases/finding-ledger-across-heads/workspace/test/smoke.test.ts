import assert from "node:assert/strict";
import { test } from "node:test";
import { concernKey, concernMarker } from "../src/index.js";

test("concernKey is deterministic for the same finding", () => {
  const finding = {
    claim: "the retry counter is not reset",
    anchor: { path: "src/a.ts", line: 5, text: "retry();" },
  };
  assert.equal(concernKey(finding), concernKey({ ...finding }));
});

test("concernKey ignores the anchor line number", () => {
  const claim = "the retry counter is not reset";
  const path = "src/a.ts";
  const text = "retry();";
  const before = concernKey({ claim, anchor: { path, line: 5, text } });
  const moved = concernKey({ claim, anchor: { path, line: 8, text } });
  assert.equal(before, moved);
});

test("concernMarker embeds the concern key", () => {
  assert.equal(concernMarker("abc123"), "<!-- concern:abc123 -->");
});
