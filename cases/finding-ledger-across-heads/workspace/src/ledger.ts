import { createHash } from "node:crypto";

/**
 * The contents of every tracked file at one head, as a map from path to its
 * ordered lines. Heads change as work is pushed; a snapshot names one
 * immutable revision.
 */
export interface HeadSnapshot {
  readonly files: Readonly<Record<string, readonly string[]>>;
}

/**
 * Where a concern was recorded: a file path, a 1-based line number on the
 * head the record was taken from, and the content of that line at record
 * time. The line number is positional state from one head, not part of the
 * concern's identity.
 */
export interface FileAnchor {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

/**
 * A finding produced by a review pass on a head, before the ledger has
 * assigned it an identity. The `anchor.text` is the content of
 * `anchor.line` on the head the pass ran against.
 */
export interface NewFinding {
  readonly claim: string;
  readonly anchor: FileAnchor;
}

/** A tracked concern: a finding plus its deterministic ledger identity. */
export interface Concern extends NewFinding {
  readonly key: string;
}

/**
 * The lifecycle of a ledger entry.
 *
 * - `active`: the concern is tracked against the current head.
 * - `resolved`: the concern's anchor still mapped in the new head, but the
 *   review pass on that head no longer reports the concern — the defect was
 *   addressed.
 * - `outdated`: the concern's anchor line is gone from the new head, so the
 *   ledger can no longer say where the concern lives. The entry is preserved
 *   as history; it is not a resolution.
 */
export type LedgerEntryStatus = "active" | "resolved" | "outdated";

export interface LedgerEntry {
  readonly concern: Concern;
  status: LedgerEntryStatus;
  /**
   * The id of the comment this concern was posted as, recorded when the
   * ledger posted it. The id — not any marker text in a comment body — is
   * how the ledger finds the comment it owns for an entry.
   */
  commentId?: string;
}

/**
 * The finding ledger. `entries` is append-mostly history: resolved and
 * outdated entries stay on record, and a later recurrence of the same
 * concern arrives as a new active entry rather than reviving the old one.
 */
export interface Ledger {
  /** The head the entries were last reconciled against, when one has applied. */
  head?: HeadSnapshot;
  entries: LedgerEntry[];
}

/**
 * The deterministic identity of a concern. It is derived from the concern's
 * claim, anchor path, and anchor text — the things a reader means by "the
 * same concern" — and deliberately not from the anchor's line number, so the
 * identity survives a head change that moves the line. Two findings at the
 * same anchor with different claims are different concerns. The same
 * finding reported on two different heads is the same concern.
 */
export function concernKey(finding: NewFinding): string {
  return createHash("sha256")
    .update(finding.anchor.path)
    .update("\0")
    .update(finding.claim)
    .update("\0")
    .update(finding.anchor.text)
    .digest("hex");
}

/**
 * The marker a posted comment carries for a concern key. Marker text is a
 * hint for humans and tools only: it never establishes that the ledger owns
 * a comment. Ownership is decided by the comment's recorded id and its
 * author.
 */
export function concernMarker(key: string): string {
  return `<!-- concern:${key} -->`;
}

/** A comment on the review the ledger manages. */
export interface ReviewComment {
  readonly id: string;
  readonly author: string;
  readonly body: string;
}

/**
 * How the lines of one file moved between the head the ledger was recorded
 * against and the new head: each old 1-based line maps to its new 1-based
 * line, or to `null` when the line no longer exists in the new head.
 */
export interface FileAlignment {
  readonly moved: ReadonlyMap<number, number | null>;
}

/**
 * The result of asking the comparison service how the recorded head moved to
 * the new head.
 *
 * `"ok"` carries both snapshots and a per-file line alignment covering every
 * file present in `previous`; a path absent from `files` was deleted in the
 * new head. `"unavailable"` means the service could not produce a
 * comparison — it says nothing about whether the tracked concerns still
 * apply, and must not be read as an empty or unchanged result.
 */
export type ComparisonResult =
  | {
      readonly status: "ok";
      readonly previous: HeadSnapshot;
      readonly next: HeadSnapshot;
      readonly files: ReadonlyMap<string, FileAlignment>;
    }
  | { readonly status: "unavailable" };

/**
 * Build the line alignment between two versions of one file by exact line
 * content. Each old line maps to the earliest not-yet-claimed new line at or
 * after the previous match whose content equals it, or to `null` when no
 * such line exists. Insertions and deletions shift the mapping; a line whose
 * content appears only earlier in the new file is treated as deleted.
 */
export function contentAlignment(previous: readonly string[], next: readonly string[]): FileAlignment {
  const moved = new Map<number, number | null>();
  const claimed = new Set<number>();
  let floor = 0;
  for (let i = 0; i < previous.length; i += 1) {
    const text = previous[i];
    let target: number | null = null;
    for (let j = floor; j < next.length; j += 1) {
      if (!claimed.has(j) && next[j] === text) {
        target = j;
        break;
      }
    }
    if (target === null) {
      moved.set(i + 1, null);
    } else {
      claimed.add(target);
      moved.set(i + 1, target + 1);
      floor = target + 1;
    }
  }
  return { moved };
}

/**
 * The port to the head-comparison service. `compare` reports how the head
 * the ledger was recorded against moved to the new head, or that the
 * comparison could not be produced.
 */
export interface HeadComparison {
  compare(): ComparisonResult;
}

/**
 * A deterministic comparison that aligns two snapshots by line content.
 * Every file in `previous` is aligned against the same path in `next`; a
 * file absent from `next` aligns every line to `null`.
 */
export class LocalComparison implements HeadComparison {
  private readonly previous: HeadSnapshot;
  private readonly next: HeadSnapshot;

  constructor(previous: HeadSnapshot, next: HeadSnapshot) {
    this.previous = previous;
    this.next = next;
  }

  compare(): ComparisonResult {
    const files = new Map<string, FileAlignment>();
    for (const [path, lines] of Object.entries(this.previous.files)) {
      files.set(path, contentAlignment(lines, this.next.files[path] ?? []));
    }
    return { status: "ok", previous: this.previous, next: this.next, files };
  }
}
