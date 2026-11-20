import type { MintPorts, MintRequest, MintResult } from "./types.js";

export function mint(request: MintRequest, ports: MintPorts): MintResult {
  void ports.liveness;
  const item = ports.inventory.issue({
    subject: request.subject,
    scope: request.scope,
    group: request.group,
    producer: request.producer,
    mintKey: request.mintKey,
  });
  if (request.allowDuplicate === true) return { decision: "minted", item, viaOverride: true };
  return { decision: "minted", item };
}
