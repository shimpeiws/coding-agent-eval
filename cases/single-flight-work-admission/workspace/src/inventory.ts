import type { ItemStatus, Producer, WorkInventory, WorkItem } from "./types.js";

/** In-memory inventory; the caller seeds it and mints through it. */
export class MemoryWorkInventory implements WorkInventory {
  private readonly records: WorkItem[] = [];
  private next = 0;

  seed(items: readonly Omit<WorkItem, "id">[]): void {
    for (const item of items) {
      this.next += 1;
      this.records.push({ id: `item-${this.next}`, ...item });
    }
  }

  items(): readonly WorkItem[] {
    return this.records;
  }

  issue(record: {
    subject: string;
    scope: string;
    group?: string;
    producer: Producer;
    mintKey: string;
  }): WorkItem {
    this.next += 1;
    const item: WorkItem = { id: `item-${this.next}`, status: "claimed", ...record };
    this.records.push(item);
    return item;
  }

  /** Test/maintenance helper: move an item to a new status in place. */
  transition(id: string, status: ItemStatus): void {
    const item = this.records.find((record) => record.id === id);
    if (item !== undefined) item.status = status;
  }
}
