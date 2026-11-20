import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Harness-side fixture directives: what the deterministic runtime stubs do
 * inside a scenario. `reference_dir` is maintainer-side only — it names the
 * case's reference implementation tree on the host and is used both to
 * compose the expected submission and to derive the cell-facing directives.
 */
export interface FixtureDirectives {
  scenario: string;
  reference_dir?: string;
  write_files?: { path: string; content_base64: string }[];
  delete_paths?: string[];
  commands?: string[][];
  cleanup_paths?: string[];
  probe_paths?: string[];
  canary?: string;
  /** Env var the stub reads to measure credential bridging (e.g. ANTHROPIC_API_KEY). */
  canary_env_var?: string;
  exit_code?: number;
  unreadable_file?: boolean;
  symlink_file?: boolean;
}

/**
 * The cell-facing form of `FixtureDirectives`: identical minus
 * `reference_dir`. Maintainer-only host paths must never reach an
 * agent-visible artifact, so the reference tree is embedded as
 * `write_files` bytes instead — the single exception is the visibility
 * scenario's `probe_paths`, where absolute maintainer paths are the
 * measurement itself (docs/yuurei-spike.md §4).
 */
export type CellDirectives = Omit<FixtureDirectives, "reference_dir">;

function referenceOverlayEntries(referenceDir: string): { path: string; content_base64: string }[] {
  const entries: { path: string; content_base64: string }[] = [];
  const walk = (rel: string): void => {
    for (const entry of readdirSync(path.join(referenceDir, rel), { withFileTypes: true })) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) {
        entries.push({
          path: child,
          content_base64: readFileSync(path.join(referenceDir, child)).toString("base64"),
        });
      }
    }
  };
  walk("");
  return entries;
}

/**
 * Translates harness-side directives into the cell-facing form. A
 * `reference_dir` overlay becomes `write_files` entries carrying the same
 * bytes, so the stub needs no host path inside the cell and the task file
 * stays the case's TASK.md verbatim.
 */
export function cellDirectives(directives: FixtureDirectives): CellDirectives {
  const { reference_dir, ...rest } = directives;
  if (reference_dir === undefined) return rest;
  return {
    ...rest,
    write_files: [...referenceOverlayEntries(reference_dir), ...(rest.write_files ?? [])],
  };
}

/**
 * Materializes a self-contained fixture runtime for one scenario:
 *
 *   <dir>/bin/claude        — copied stub, reads <dir>/bin/directives.json
 *   <dir>/bin/codex         — copied stub, reads <dir>/bin/directives.json
 *   <dir>/bin/directives.json — the cell-facing directives
 *   <dir>/lib/              — shared engine the stubs import
 *
 * The stubs are copies (not symlinks) because Node resolves `import.meta.url`
 * to the real path — a symlink would look for directives.json next to the
 * original instead of next to the copy.
 *
 * Returns the bin dir to prepend to PATH for this scenario's `yuurei run`.
 */
export function writeFixtureRuntime(options: {
  dir: string;
  /** runner/fixtures — holds bin/ and lib/ of the static fixture sources. */
  fixtureSourceDir: string;
  directives: CellDirectives;
}): { binDir: string } {
  const { dir, fixtureSourceDir } = options;
  const binDir = path.join(dir, "bin");
  const libDir = path.join(dir, "lib");
  mkdirSync(binDir, { recursive: true });
  mkdirSync(libDir, { recursive: true });
  cpSync(path.join(fixtureSourceDir, "bin"), binDir, { recursive: true });
  cpSync(path.join(fixtureSourceDir, "lib"), libDir, { recursive: true });
  writeFileSync(path.join(binDir, "directives.json"), `${JSON.stringify(options.directives)}\n`);
  return { binDir };
}
