import type { ModelIdentity } from "./types.js";

/**
 * Canonical identity comparison: equal only when both the provider and the
 * model id are equal. A reviewer whose identity equals a run's
 * `implementationModel` is a self-review and is never independent.
 */
export function sameModelIdentity(a: ModelIdentity, b: ModelIdentity): boolean {
  return a.provider === b.provider && a.model === b.model;
}
