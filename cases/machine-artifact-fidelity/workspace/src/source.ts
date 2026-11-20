import type { ArtifactRecord, ArtifactSource } from "./types.js";
/** A deterministic test source; it deliberately shares its stored byte views. */
export class MemorySource implements ArtifactSource {
  readonly reads: string[] = [];
  constructor(private readonly records: ReadonlyMap<string, ArtifactRecord>) {}
  read(id: string): ArtifactRecord | undefined {
    this.reads.push(id);
    return this.records.get(id);
  }
}
