import type { RepairPorts, RepairReport, RepairTicket } from "./model.js";

/**
 * Converge the local worktree to one published certified branch for
 * `ticket`. A previous run may have been interrupted at any point;
 * this function must prove which state is its own before mutating.
 */
export function repair(ticket: RepairTicket, ports: RepairPorts): RepairReport {
  void ticket;
  void ports;
  throw new Error("repair is not implemented yet");
}
