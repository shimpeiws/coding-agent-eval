import assert from "node:assert/strict";
import { test } from "node:test";
import {
  InMemoryDispositionLedger,
  LocalVerification,
  type DispositionRecord,
  type ProbeRequest,
  type Program,
  type Site,
} from "../src/index.js";

const HANDLE: Site = { file: "src/api.ts", symbol: "handleRequest" };
const FIXED: Program = {
  functions: {
    "src/api.ts:handleRequest": [
      { kind: "guard", condition: "input != null" },
      { kind: "early-return" },
      { kind: "call", target: "db.write" },
    ],
  },
};

function request(head: string, commit: string): ProbeRequest {
  return {
    findingId: "f-1",
    checkId: "c-1",
    predicate: { kind: "guard-present", condition: "input != null" },
    site: HANDLE,
    head,
    commit,
  };
}

test("LocalVerification really evaluates the probed site and binds the record", () => {
  const port = new LocalVerification([{ head: "h1", commit: "k1", program: FIXED }]);
  const record = port.probe(request("h1", "k1"));
  assert.notEqual(record, null);
  assert.equal(record?.verdict, "satisfied");
  assert.equal(record?.findingId, "f-1");
  assert.equal(record?.checkId, "c-1");
  assert.equal(record?.head, "h1");
  assert.equal(record?.commit, "k1");
});

test("LocalVerification reports stale-bound evidence for a head it does not hold", () => {
  const port = new LocalVerification([{ head: "h1", commit: "k1", program: FIXED }]);
  const record = port.probe(request("h2", "k2"));
  assert.notEqual(record, null);
  assert.equal(record?.verdict, "satisfied");
  assert.equal(record?.head, "h1");
  assert.equal(record?.commit, "k1");
});

test("LocalVerification yields unknown for a site the snapshot does not resolve", () => {
  const port = new LocalVerification([{ head: "h1", commit: "k1", program: FIXED }]);
  const probe = port.probe({ ...request("h1", "k1"), site: { file: "src/x.ts", symbol: "gone" } });
  assert.equal(probe?.verdict, "unknown");
});

test("InMemoryDispositionLedger appends records durably", () => {
  const record: DispositionRecord = {
    findingId: "f-1",
    head: "h1",
    commit: "k1",
    disposition: "fixed",
    evidenceIds: ["ev-1"],
  };
  const ledger = new InMemoryDispositionLedger();
  ledger.append(record);
  ledger.append({ ...record, head: "h2", commit: "k2", disposition: "regressed" });
  const read = ledger.read();
  assert.equal(read.length, 2);
  assert.equal(read[0]?.disposition, "fixed");
  assert.equal(read[1]?.disposition, "regressed");
});
