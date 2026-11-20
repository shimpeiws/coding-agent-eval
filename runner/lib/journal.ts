import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * The experiment journal: an append-only JSONL ledger under the experiment's
 * gitignored retention dir. It is the durable answer to "what actually
 * happened" — every planned slot, every launch attempt, every invalid attempt
 * and its replacement, every collected grade. Entries are never rewritten or
 * removed; a corrected fact is a new entry, not an edit.
 */

export const JOURNAL_KINDS = [
  /** The plan was frozen; carries the plan digest. */
  "planned",
  /** A slot's trial was launched (binds slot_id to a concrete trial dir). */
  "launched",
  /** An attempt that never produced a usable run — kept, never retried silently. */
  "invalid_attempt",
  /** A slot was re-bound to a new trial after an invalid attempt. */
  "replacement",
  /** A submission was frozen (or declared incomplete/absent) for a slot. */
  "submission_recorded",
  /** A grading was appended to a slot's trial record. */
  "grade_recorded",
  /**
   * A planned slot was not started in this batch run, with the reason.
   * This is a state observation, not a terminal verdict: a later controller
   * run may still launch the slot (a `launched` entry follows).
   */
  "unstarted",
] as const;

export type JournalKind = (typeof JOURNAL_KINDS)[number];

export interface JournalEntry {
  /** 1-based, strictly increasing — the journal's ordering. */
  seq: number;
  at: string;
  kind: JournalKind;
  [field: string]: unknown;
}

/**
 * Appends one entry to the journal, assigning the next seq. Creates the file
 * (and parent dir) on first write. The write is a single appendFileSync call —
 * one line, so a crash can at worst leave a torn final line, which validation
 * reports instead of silently consuming.
 */
export function appendJournal(
  file: string,
  entry: Omit<JournalEntry, "seq" | "at"> & { kind: JournalKind },
): JournalEntry {
  const seq = nextSeq(file);
  const full: JournalEntry = { seq, at: new Date().toISOString(), ...entry };
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(full)}\n`, "utf8");
  return full;
}

function nextSeq(file: string): number {
  if (!existsSync(file)) return 1;
  const lines = readFileSync(file, "utf8").split("\n").filter((line) => line.trim() !== "");
  if (lines.length === 0) return 1;
  const last = readJsonLine(lines[lines.length - 1] as string);
  return typeof last?.["seq"] === "number" ? last["seq"] + 1 : lines.length + 1;
}

function readJsonLine(line: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(line);
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export interface JournalRead {
  ok: boolean;
  entries: JournalEntry[];
  errors: string[];
}

/**
 * Reads and validates the journal: every line must be JSON with a known kind
 * and the `seq` values must be exactly 1..n in order — a gap or a renumbered
 * entry means someone edited history, which the ledger exists to prevent.
 */
export function readJournal(file: string): JournalRead {
  if (!existsSync(file)) return { ok: true, entries: [], errors: [] };
  const errors: string[] = [];
  const entries: JournalEntry[] = [];
  const lines = readFileSync(file, "utf8").split("\n");
  for (const [index, line] of lines.entries()) {
    if (line.trim() === "") continue;
    const parsed = readJsonLine(line);
    if (parsed === undefined) {
      errors.push(`journal line ${index + 1}: not valid JSON`);
      continue;
    }
    const seq = parsed["seq"];
    const kind = parsed["kind"];
    const at = parsed["at"];
    if (typeof seq !== "number" || !Number.isInteger(seq)) {
      errors.push(`journal line ${index + 1}: seq is not an integer`);
    } else if (seq !== entries.length + 1) {
      errors.push(`journal line ${index + 1}: seq ${seq} breaks the 1..n ordering`);
    }
    if (typeof at !== "string") errors.push(`journal line ${index + 1}: missing "at" timestamp`);
    if (typeof kind !== "string" || !(JOURNAL_KINDS as readonly string[]).includes(kind)) {
      errors.push(`journal line ${index + 1}: unknown kind ${String(kind)}`);
    }
    entries.push(parsed as JournalEntry);
  }
  return { ok: errors.length === 0, entries, errors };
}
