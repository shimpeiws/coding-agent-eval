import type { ReviewerIdentity } from "./types.js";

/**
 * Canonical identity comparison: equal only when both the stable bot id
 * and the login are equal. A matching login under a different bot id is
 * a different reviewer, and a matching bot id under a different login is
 * a stale slug — neither is the verified identity.
 */
export function sameIdentity(a: ReviewerIdentity, b: ReviewerIdentity): boolean {
  return a.botId === b.botId && a.login === b.login;
}
