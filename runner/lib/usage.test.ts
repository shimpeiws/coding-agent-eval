import assert from "node:assert/strict";
import { test } from "node:test";
import { canonicalizeCost, canonicalizeUsage } from "./usage.js";

test("canonical usage maps claude-code fields and drops the deprecated alias", () => {
  const usage = canonicalizeUsage({
    input_tokens: 120,
    output_tokens: 34,
    cache_creation_input_tokens: 12,
    cache_read_input_tokens: 56,
    cache_write_input_tokens: 12,
    reasoning_output_tokens: 7,
  });
  assert.equal(usage.observed, true);
  assert.equal(usage.input_tokens, 120);
  assert.equal(usage.output_tokens, 34);
  assert.equal(usage.cache_write_input_tokens, 12);
  assert.equal(usage.cache_read_input_tokens, 56);
  assert.equal(usage.reasoning_output_tokens, 7);
  // The alias repeats the cache-write quantity — counted once, never summed.
  assert.deepEqual(usage.dropped_aliases, ["cache_creation_input_tokens"]);
  assert.deepEqual(usage.unmapped, {});
});

test("canonical usage maps codex fields and drops cached_input_tokens", () => {
  const usage = canonicalizeUsage({
    input_tokens: 200,
    output_tokens: 80,
    cached_input_tokens: 44,
    cache_read_input_tokens: 44,
  });
  assert.equal(usage.cache_read_input_tokens, 44);
  assert.equal(usage.cache_write_input_tokens, null);
  assert.equal(usage.reasoning_output_tokens, null);
  assert.deepEqual(usage.dropped_aliases, ["cached_input_tokens"]);
});

test("alias without its canonical sibling is promoted, not lost", () => {
  // An adapter emitting only the alias must not lose the quantity entirely:
  // the value is promoted into the canonical key while the alias is still
  // recorded as dropped so consumers never double-count both (#38 review).
  const usage = canonicalizeUsage({ input_tokens: 5, cached_input_tokens: 9 });
  assert.equal(usage.cache_read_input_tokens, 9);
  assert.deepEqual(usage.dropped_aliases, ["cached_input_tokens"]);
});

test("an alias never overrides an explicitly reported canonical value", () => {
  const usage = canonicalizeUsage({ cache_read_input_tokens: 44, cached_input_tokens: 9 });
  assert.equal(usage.cache_read_input_tokens, 44);
  assert.deepEqual(usage.dropped_aliases, ["cached_input_tokens"]);
});

test("unmapped runtime-specific keys are preserved, not lost", () => {
  const usage = canonicalizeUsage({ input_tokens: 1, server_tool_use_tokens: 3 });
  assert.deepEqual(usage.unmapped, { server_tool_use_tokens: 3 });
});

test("absent or empty usage is unobserved, never zero-filled", () => {
  for (const usage of [canonicalizeUsage(undefined), canonicalizeUsage({})]) {
    assert.equal(usage.observed, false);
    assert.equal(usage.input_tokens, null);
    assert.equal(usage.output_tokens, null);
    assert.equal(usage.cache_read_input_tokens, null);
  }
});

test("absent cost is unknown — null fields, kind absent, never zero", () => {
  for (const cost of [canonicalizeCost(null), canonicalizeCost(undefined)]) {
    assert.equal(cost.kind, "absent");
    assert.equal(cost.amount, null);
    assert.equal(cost.currency, null);
    assert.equal(cost.source, null);
    assert.equal(cost.estimate, null);
  }
});

test("reported cost keeps amount, currency, and source", () => {
  const cost = canonicalizeCost({ amount: 0.0042, currency: "USD", source: "runtime" });
  assert.equal(cost.kind, "reported");
  assert.equal(cost.amount, 0.0042);
  assert.equal(cost.currency, "USD");
  assert.equal(cost.source, "runtime");
});

test("a malformed trace cost is absent — never 'reported' with non-numeric fields", () => {
  for (const malformed of [
    { amount: "0.0042", currency: "USD" },
    { amount: null, currency: "USD" },
    { amount: 1.5 },
    { amount: Number.NaN, currency: "USD" },
    "junk",
    5,
  ]) {
    const cost = canonicalizeCost(malformed);
    assert.equal(cost.kind, "absent", JSON.stringify(malformed));
    assert.equal(cost.amount, null);
    assert.equal(cost.currency, null);
  }
});

test("a canonical usage key with a non-numeric value is preserved as unmapped, not zero-filled", () => {
  const usage = canonicalizeUsage({ input_tokens: "120", output_tokens: 5 });
  assert.equal(usage.observed, true);
  assert.equal(usage.input_tokens, null, "a string must never land in the canonical field");
  assert.equal(usage.output_tokens, 5);
  assert.equal(usage.unmapped["input_tokens"], "120", "the raw value is preserved, not lost");
});
