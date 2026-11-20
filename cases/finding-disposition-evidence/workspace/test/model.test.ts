import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluatePredicate,
  evidenceId,
  sameSite,
  siteIn,
  siteKey,
  type CheckPredicate,
  type ProbeRequest,
  type Program,
  type Site,
} from "../src/index.js";

const HANDLE: Site = { file: "src/api.ts", symbol: "handleRequest" };
const PROGRAM: Program = {
  functions: {
    "src/api.ts:handleRequest": [
      { kind: "other", text: "const input = read();" },
      { kind: "guard", condition: "input != null" },
      { kind: "call", target: "db.write" },
    ],
    "src/jobs.ts:runJob": [
      { kind: "other", text: "const job = next();" },
      { kind: "call", target: "db.write" },
    ],
  },
};

function verdict(site: Site, predicate: CheckPredicate) {
  return evaluatePredicate(PROGRAM, site, predicate);
}

test("siteKey and sameSite identify a site by file and symbol", () => {
  assert.equal(siteKey(HANDLE), "src/api.ts:handleRequest");
  assert.equal(sameSite(HANDLE, { file: "src/api.ts", symbol: "handleRequest" }), true);
  assert.equal(sameSite(HANDLE, { file: "src/api.ts", symbol: "renderPage" }), false);
  assert.equal(siteIn(HANDLE, [{ file: "src/b.ts", symbol: "x" }, HANDLE]), true);
});

test("guard-present is satisfied only when the guard statement exists", () => {
  const check: CheckPredicate = { kind: "guard-present", condition: "input != null" };
  assert.equal(verdict(HANDLE, check), "satisfied");
  assert.equal(verdict({ file: "src/jobs.ts", symbol: "runJob" }, check), "violated");
  assert.equal(verdict(HANDLE, { kind: "guard-present", condition: "other" }), "violated");
});

test("early-return-present requires an early-return statement", () => {
  const check: CheckPredicate = { kind: "early-return-present" };
  assert.equal(verdict(HANDLE, check), "violated");
});

test("call-present and call-absent probe the call list", () => {
  const target = "db.write";
  assert.equal(verdict(HANDLE, { kind: "call-present", target }), "satisfied");
  assert.equal(verdict(HANDLE, { kind: "call-absent", target }), "violated");
  assert.equal(verdict(HANDLE, { kind: "call-absent", target: "cache.get" }), "satisfied");
});

test("guard-before-call is satisfied by a guard preceding the call and unknown without the call", () => {
  const check: CheckPredicate = {
    kind: "guard-before-call",
    condition: "input != null",
    target: "db.write",
  };
  assert.equal(verdict(HANDLE, check), "satisfied");
  assert.equal(verdict({ file: "src/jobs.ts", symbol: "runJob" }, check), "violated");
  assert.equal(verdict(HANDLE, { kind: "guard-before-call", condition: "x", target: "cache.get" }), "unknown");
});

test("a site the program does not resolve evaluates to unknown", () => {
  const gone: Site = { file: "src/api.ts", symbol: "deletedFn" };
  assert.equal(verdict(gone, { kind: "guard-present", condition: "x" }), "unknown");
});

test("evidenceId is deterministic and binding-sensitive", () => {
  const request: ProbeRequest = {
    findingId: "f-1",
    checkId: "c-1",
    predicate: { kind: "early-return-present" },
    site: HANDLE,
    head: "h1",
    commit: "k1",
  };
  const first = evidenceId(request, "satisfied");
  assert.equal(first, evidenceId({ ...request }, "satisfied"));
  assert.notEqual(first, evidenceId(request, "violated"));
  assert.notEqual(first, evidenceId({ ...request, head: "h2" }, "satisfied"));
  assert.notEqual(first, evidenceId({ ...request, findingId: "f-2" }, "satisfied"));
});
