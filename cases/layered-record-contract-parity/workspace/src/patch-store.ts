import type { PatchPort } from "./types.js";

/**
 * A deterministic in-memory patch store. It deliberately serves the raw
 * stored bytes: a `.gz` ref yields the compressed container, and callers that
 * need the original patch content must decode it themselves.
 */
export class MemoryPatchStore implements PatchPort {
  readonly reads: string[] = [];

  constructor(private readonly stored: ReadonlyMap<string, Uint8Array>) {}

  read(ref: string): Uint8Array | undefined {
    this.reads.push(ref);
    return this.stored.get(ref);
  }
}
