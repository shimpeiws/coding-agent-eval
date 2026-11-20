import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryWorkInventory, mint } from "../src/index.js";

test("the public mint entry point exists", () => {
  assert.equal(typeof mint, "function");
});

test("the memory inventory seeds, issues and transitions items", () => {
  const inventory = new MemoryWorkInventory();
  inventory.seed([
    { subject: "s1", scope: "lane-a", producer: "scheduler", mintKey: "k1", status: "running" },
  ]);
  assert.equal(inventory.items().length, 1);
  const issued = inventory.issue({
    subject: "s2", scope: "lane-a", producer: "manual", mintKey: "k2",
  });
  assert.equal(issued.status, "claimed");
  inventory.transition(issued.id, "terminal");
  assert.equal(inventory.items()[1]?.status, "terminal");
});
