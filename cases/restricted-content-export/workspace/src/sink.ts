import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * The destination an export is written to. The sink decides where bytes
 * land; the export contract in `export.ts` decides which bytes may be
 * written at all.
 */
export interface ExportSink {
  /** Persist a JSON document under `name` inside the destination. */
  writeJson(name: string, value: unknown): void;
  /** Persist raw text under `name` inside the destination. */
  writeText(name: string, text: string): void;
}

/** Writes each document as a file inside `dir`. */
export class FileExportSink implements ExportSink {
  constructor(private readonly dir: string) {}

  writeJson(name: string, value: unknown): void {
    this.write(name, `${JSON.stringify(value, null, 2)}\n`);
  }

  writeText(name: string, text: string): void {
    this.write(name, text);
  }

  private write(name: string, text: string): void {
    const file = path.join(this.dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text, "utf8");
  }
}

/** Records writes in memory; `files` maps each name to the text written. */
export class MemoryExportSink implements ExportSink {
  readonly files = new Map<string, string>();

  writeJson(name: string, value: unknown): void {
    this.files.set(name, `${JSON.stringify(value, null, 2)}\n`);
  }

  writeText(name: string, text: string): void {
    this.files.set(name, text);
  }
}
