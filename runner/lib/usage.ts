/**
 * Canonicalization of yuurei trace usage/cost into the trial record's stable
 * fields. Yuurei 0.3 traces already emit canonical keys plus one deprecated
 * per-adapter alias (`cache_creation_input_tokens` for claude-code,
 * `cached_input_tokens` for codex) carrying the *same* quantity — a consumer
 * that sums keys double-counts the cache traffic, so aliases are dropped and
 * reported, never added. Unmapped keys land in `unmapped` so a new adapter
 * field is preserved rather than lost.
 */

export const CANONICAL_USAGE_KEYS = [
  "input_tokens",
  "output_tokens",
  "cache_write_input_tokens",
  "cache_read_input_tokens",
  "reasoning_output_tokens",
] as const;

/** Deprecated alias -> the canonical key it duplicates (same quantity). */
export const USAGE_ALIASES: Record<string, string> = {
  cache_creation_input_tokens: "cache_write_input_tokens",
  cached_input_tokens: "cache_read_input_tokens",
};

export interface CanonicalUsage {
  /** True when the runtime emitted any usage record at all. */
  observed: boolean;
  input_tokens: number | null;
  output_tokens: number | null;
  cache_write_input_tokens: number | null;
  cache_read_input_tokens: number | null;
  reasoning_output_tokens: number | null;
  /** Alias keys seen and dropped because a canonical key carries the same quantity. */
  dropped_aliases: string[];
  /**
   * Runtime-specific keys — and canonical keys carrying a non-numeric value —
   * preserved verbatim. A malformed canonical value is never zero-filled or
   * dropped; it lands here so the record stays honest about what arrived.
   */
  unmapped: Record<string, unknown>;
}

export function canonicalizeUsage(usage: Record<string, unknown> | undefined): CanonicalUsage {
  const result: CanonicalUsage = {
    observed: usage !== undefined && Object.keys(usage).length > 0,
    input_tokens: null,
    output_tokens: null,
    cache_write_input_tokens: null,
    cache_read_input_tokens: null,
    reasoning_output_tokens: null,
    dropped_aliases: [],
    unmapped: {},
  };
  if (usage === undefined) return result;
  for (const [key, value] of Object.entries(usage)) {
    if ((CANONICAL_USAGE_KEYS as readonly string[]).includes(key)) {
      if (typeof value === "number" || value === null) {
        result[key as (typeof CANONICAL_USAGE_KEYS)[number]] = value;
      } else {
        result.unmapped[key] = value;
      }
    } else if (USAGE_ALIASES[key] !== undefined) {
      const canonical = USAGE_ALIASES[key] as (typeof CANONICAL_USAGE_KEYS)[number];
      // The alias repeats the canonical quantity, so it is still reported
      // as dropped rather than summed — but when the runtime emits *only*
      // the alias, dropping it would lose the value entirely. Promote it
      // into the canonical key in that case (#38 review).
      if (result[canonical] === null && (typeof value === "number" || value === null)) {
        result[canonical] = value;
      }
      result.dropped_aliases.push(key);
    } else {
      result.unmapped[key] = value;
    }
  }
  result.dropped_aliases.sort();
  return result;
}

/**
 * Cost as the runtime reported it. `kind: "absent"` means the trace carried
 * no cost object; an absent cost is unknown, never zero. Estimates are a
 * separate, explicitly dated record — this runner never synthesizes one.
 */
export interface CostRecord {
  kind: "reported" | "absent";
  amount: number | null;
  currency: string | null;
  source: string | null;
  estimate: { amount: number; currency: string; basis: string; as_of: string } | null;
}

export function canonicalizeCost(cost: unknown): CostRecord {
  // Only a well-formed {amount: finite number, currency: string} counts as
  // reported — a malformed trace cost is an absent observation, never a
  // "reported" record with junk fields.
  if (cost === null || cost === undefined || typeof cost !== "object") {
    return { kind: "absent", amount: null, currency: null, source: null, estimate: null };
  }
  const candidate = cost as { amount?: unknown; currency?: unknown; source?: unknown };
  if (
    typeof candidate.amount !== "number" ||
    !Number.isFinite(candidate.amount) ||
    typeof candidate.currency !== "string"
  ) {
    return { kind: "absent", amount: null, currency: null, source: null, estimate: null };
  }
  return {
    kind: "reported",
    amount: candidate.amount,
    currency: candidate.currency,
    source: typeof candidate.source === "string" ? candidate.source : null,
    estimate: null,
  };
}
