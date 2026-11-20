import type { Anchor, Finding } from "./types.js";

/** The canonical anchor key: `path:line:category`. */
export function anchorKey(anchor: Anchor): string {
  return `${anchor.path}:${anchor.line}:${anchor.category}`;
}

/**
 * The identity marker that must appear in the text of any comment that
 * carries a finding. This marker — never the anchor alone — binds a
 * comment to a finding across rewording.
 */
export function findingMarker(findingId: string): string {
  return `<!-- finding:${findingId} -->`;
}

/** Normalize displayed text for content comparison. */
export function normalizeText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The canonical displayed content of one finding — what must be visible
 * in the comment that carries it, next to its marker.
 */
export function findingContent(finding: Finding): string {
  return `${normalizeText(finding.claim)}\n${normalizeText(finding.evidence)}`;
}
