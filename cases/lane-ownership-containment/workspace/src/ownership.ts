import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { InjectedStoreError, type OwnershipRecord, type StoreHooks } from "./types.js";
import type { EventLog } from "./events.js";

interface OwnershipState {
  records: Record<string, OwnershipRecord>;
}

/**
 * The trusted ownership registry: the only ownership authority.
 * `transfer` is the single write path that moves a card's owner; it
 * bumps the record's revision and atomically appends a "transferred"
 * event carrying the caller-supplied actor. Pass `expectedRevision`
 * (the revision read at planning time) to make the transfer a
 * compare-and-set: a record whose revision moved since returns
 * undefined and is left untouched.
 */
export class OwnershipRegistry {
  constructor(
    private readonly dir: string,
    private readonly events: EventLog,
    private readonly hooks?: StoreHooks,
  ) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): OwnershipState {
    try {
      const parsed = JSON.parse(readFileSync(this.stateFile(), "utf8")) as OwnershipState;
      return { records: parsed.records ?? {} };
    } catch {
      return { records: {} };
    }
  }

  private save(state: OwnershipState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  get(cardId: string): OwnershipRecord | undefined {
    const record = this.load().records[cardId];
    return record === undefined ? undefined : { ...record };
  }

  list(): OwnershipRecord[] {
    return Object.values(this.load().records).map((record) => ({ ...record }));
  }

  /** Seed or overwrite a record verbatim — a fixture affordance; writes no event. */
  put(record: OwnershipRecord): void {
    if (this.hooks?.failWrite?.("registry", "put") === true) {
      throw new InjectedStoreError("injected fault on registry.put");
    }
    this.hooks?.beforeWrite?.("registry", "put");
    const state = this.load();
    state.records[record.cardId] = { ...record };
    this.save(state);
  }

  /**
   * Move `cardId` to `owner`, attributed to `actor`. Returns the new
   * record, or undefined — no write, no event — when `expectedRevision`
   * is given and the current revision no longer matches it.
   */
  transfer(
    cardId: string,
    owner: string,
    actor: string,
    expectedRevision?: number,
  ): OwnershipRecord | undefined {
    if (this.hooks?.failWrite?.("registry", "transfer") === true) {
      throw new InjectedStoreError("injected fault on registry.transfer");
    }
    this.hooks?.beforeWrite?.("registry", "transfer");
    const state = this.load();
    const current = state.records[cardId];
    const revision = (current?.revision ?? 0) + 1;
    if (expectedRevision !== undefined && (current?.revision ?? 0) !== expectedRevision) {
      return undefined;
    }
    const record: OwnershipRecord = { cardId, owner, revision };
    state.records[cardId] = record;
    this.save(state);
    this.events.append({ kind: "transferred", cardId, actor, data: { owner, revision } });
    return { ...record };
  }
}
