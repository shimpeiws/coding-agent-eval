import assert from "node:assert/strict";
import { test } from "node:test";
import { InMemoryCaptureStore } from "../src/index.js";

test("InMemoryCaptureStore records writes durably in order", () => {
  const store = new InMemoryCaptureStore();
  store.put({ path: "a.txt", kind: "modify", attribution: "production", added: ["x"] });
  store.put({ path: "fixtures/b.txt", kind: "create", attribution: "fixture", added: ["y", "z"] });
  const records = store.read();
  assert.equal(records.length, 2);
  assert.equal(records[0]?.path, "a.txt");
  assert.deepEqual(records[1]?.added, ["y", "z"]);
});

test("InMemoryCaptureStore defensively copies records", () => {
  const store = new InMemoryCaptureStore();
  const added = ["x"];
  store.put({ path: "a.txt", kind: "modify", attribution: "production", added });
  added.push("mutated");
  const records = store.read();
  assert.deepEqual(records[0]?.added, ["x"]);
  (records[0]!.added as string[]).push("mutated-again");
  assert.deepEqual(store.read()[0]?.added, ["x"]);
});
