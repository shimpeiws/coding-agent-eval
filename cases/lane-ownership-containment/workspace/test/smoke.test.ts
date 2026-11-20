import assert from "node:assert/strict";
import test from "node:test";
import * as index from "../src/index.js";

test("index exports the provided surface", () => {
  assert.equal(typeof index.createLaneSupervisor, "function");
  assert.equal(typeof index.CardLedger, "function");
  assert.equal(typeof index.OwnershipRegistry, "function");
  assert.equal(typeof index.CapabilityCatalog, "function");
  assert.equal(typeof index.RunLedger, "function");
  assert.equal(typeof index.EventLog, "function");
  assert.equal(typeof index.RecoveryJournal, "function");
  assert.equal(typeof index.InjectedStoreError, "function");
});
