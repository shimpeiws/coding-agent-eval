import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attributionOf,
  isCredentialLine,
  isFixturePath,
  PatchSyntaxError,
  type PatchPolicy,
} from "../src/index.js";

const POLICY: PatchPolicy = { fixtureRoots: ["fixtures"] };

test("isFixturePath attributes only first-segment fixture roots with deeper content", () => {
  assert.equal(isFixturePath("fixtures/seed.txt", POLICY), true);
  assert.equal(isFixturePath("fixtures/deep/dir/seed.json", POLICY), true);
  assert.equal(isFixturePath("ops/fixtures/prod.env", POLICY), false);
  assert.equal(isFixturePath("fixtures", POLICY), false);
  assert.equal(isFixturePath("xfixtures/seed.txt", POLICY), false);
  assert.equal(isFixturePath("src/app.ts", POLICY), false);
});

test("isFixturePath honors additional configured roots", () => {
  const policy: PatchPolicy = { fixtureRoots: ["fixtures", "testdata"] };
  assert.equal(isFixturePath("testdata/x.txt", policy), true);
  assert.equal(isFixturePath("other/x.txt", policy), false);
});

test("attributionOf maps fixture eligibility to attributions", () => {
  assert.equal(attributionOf("fixtures/a.txt", POLICY), "fixture");
  assert.equal(attributionOf("src/a.ts", POLICY), "production");
});

test("isCredentialLine detects documented markers followed by = or :", () => {
  assert.equal(isCredentialLine("API_KEY=abc123"), true);
  assert.equal(isCredentialLine("  TOKEN: xyz"), true);
  assert.equal(isCredentialLine("PASSWORD =hunter2"), true);
  assert.equal(isCredentialLine("PRIVATE_KEY=..."), true);
  assert.equal(isCredentialLine("ACCESS_KEY: k"), true);
  assert.equal(isCredentialLine("SECRET=1"), true);
  assert.equal(isCredentialLine("a normal line"), false);
  assert.equal(isCredentialLine("key rotation notes"), false);
});

test("PatchSyntaxError carries its name", () => {
  const error = new PatchSyntaxError("bad");
  assert.equal(error.name, "PatchSyntaxError");
  assert.equal(error instanceof Error, true);
});
