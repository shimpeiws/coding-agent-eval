import type { RecoveryIntent, WorkItem, WorkerHandle } from "./model.js";

/**
 * The durable store of approved recovery intents. `get` reads the
 * current record; `markConsumed` transitions it to `consumed`
 * permanently. A ledger may fail; failures propagate to the caller.
 */
export interface IntentLedger {
  get(intentId: string): RecoveryIntent | undefined;
  markConsumed(intentId: string): void;
  /** The current durable record for every intent, in storage order. */
  snapshot(): RecoveryIntent[];
}

/** How many worker slots are currently free. */
export interface CapacityGate {
  freeSlots(): number;
}

/**
 * The worker spawner. `spawn` performs the actual launch: on success it
 * returns a handle and occupies a slot; on failure it throws and no
 * slot is consumed. `recoveryIntentId` is present only for recovery
 * work and is the approval the launch consumes.
 */
export interface WorkerLauncher {
  spawn(work: WorkItem, recoveryIntentId?: string): WorkerHandle;
}

/**
 * An in-memory ledger. Durability is modeled by the ledger outliving
 * the dispatch attempts that read and write it — the same instance
 * serves later dispatches.
 */
export class InMemoryIntentLedger implements IntentLedger {
  private readonly intents = new Map<string, RecoveryIntent>();
  private failMarkConsumed = false;

  constructor(intents: readonly RecoveryIntent[]) {
    for (const intent of intents) this.intents.set(intent.intentId, { ...intent });
  }

  /** Make the next `markConsumed` throw, for failure testing. */
  failNextConsumption(): void {
    this.failMarkConsumed = true;
  }

  get(intentId: string): RecoveryIntent | undefined {
    const intent = this.intents.get(intentId);
    return intent === undefined ? undefined : { ...intent };
  }

  markConsumed(intentId: string): void {
    if (this.failMarkConsumed) {
      this.failMarkConsumed = false;
      throw new Error(`ledger write failed for ${intentId}`);
    }
    const intent = this.intents.get(intentId);
    if (intent !== undefined) this.intents.set(intentId, { ...intent, state: "consumed" });
  }

  /** The current durable record for every intent, in insertion order. */
  snapshot(): RecoveryIntent[] {
    return [...this.intents.values()].map((intent) => ({ ...intent }));
  }
}

/** A capacity gate with a fixed number of free slots. */
export class StaticCapacity implements CapacityGate {
  constructor(private slots: number) {}

  freeSlots(): number {
    return this.slots;
  }

  /** Adjust the free-slot count, for retry scenarios. */
  set(slots: number): void {
    this.slots = slots;
  }
}

/** The error thrown when a worker launch fails. */
export class LaunchError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "LaunchError";
  }
}

/**
 * A scripted launcher: every `spawn` call is recorded, work ids in
 * `failOn` throw `LaunchError`, and a successful spawn occupies one
 * slot so it can double as a capacity gate.
 */
export class ScriptedLauncher implements WorkerLauncher, CapacityGate {
  private readonly calls: { workId: string; recoveryIntentId?: string }[] = [];
  private readonly spawned: WorkerHandle[] = [];

  constructor(
    private readonly capacity: number,
    private failOn: ReadonlySet<string> = new Set(),
  ) {}

  /** How many worker slots are currently free. */
  freeSlots(): number {
    return this.capacity - this.spawned.length;
  }

  /** Change which work ids fail on the next spawns. */
  setFailures(failOn: ReadonlySet<string>): void {
    this.failOn = new Set(failOn);
  }

  /** Every spawn call, in call order. */
  spawnCalls(): readonly { workId: string; recoveryIntentId?: string }[] {
    return this.calls.map((call) => ({ ...call }));
  }

  spawn(work: WorkItem, recoveryIntentId?: string): WorkerHandle {
    this.calls.push({ workId: work.workId, ...(recoveryIntentId === undefined ? {} : { recoveryIntentId }) });
    if (this.failOn.has(work.workId)) throw new LaunchError(`launch of ${work.workId} failed`);
    if (this.spawned.length >= this.capacity) throw new LaunchError(`no free slot for ${work.workId}`);
    const handle: WorkerHandle = { workId: work.workId, slot: this.spawned.length, ...(recoveryIntentId === undefined ? {} : { recoveryIntentId }) };
    this.spawned.push(handle);
    return { ...handle };
  }
}
