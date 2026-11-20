import type { DiagnosticEntry, RunDiagnostics, SharedSurface, SurfaceWrite } from "./types.js";

/** Recording shared surface for tests: keeps every write in call order. */
export class RecordingSurface implements SharedSurface {
  readonly writes: SurfaceWrite[] = [];
  publish(write: SurfaceWrite): void {
    this.writes.push(write);
  }
  /** The latest `result` write, or undefined when none was published. */
  current(): SurfaceWrite | undefined {
    return this.writes[this.writes.length - 1];
  }
}

/** In-memory per-run diagnostics log for tests. */
export class MemoryDiagnostics implements RunDiagnostics {
  readonly entries: DiagnosticEntry[] = [];
  record(entry: DiagnosticEntry): void {
    this.entries.push(entry);
  }
}
