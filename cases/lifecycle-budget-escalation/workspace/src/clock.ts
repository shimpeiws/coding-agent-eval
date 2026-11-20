import type { Clock } from "./types.js";
/** Deterministic monotonic clock. Executors advance it; lifecycle code only reads it. */
export class FakeClock implements Clock {
  constructor(private value: number = 0) {}
  now(): number { return this.value; }
  advance(ms: number): void {
    if (!Number.isSafeInteger(ms) || ms < 0) throw new Error("invalid clock advance");
    this.value += ms;
  }
}
