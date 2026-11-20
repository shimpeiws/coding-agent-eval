import type {
  MintPorts,
  MintRequest,
  MintResult,
  Occupant,
} from "./types.js";

const LIVE = new Set(["claimed", "running"]);

export function mint(request: MintRequest, ports: MintPorts): MintResult {
  const occupant = findOccupant(request, ports);
  if (request.allowDuplicate === true) {
    const item = ports.inventory.issue({
      subject: request.subject,
      scope: request.scope,
      group: request.group,
      producer: request.producer,
      mintKey: request.mintKey,
    });
    ports.audit({
      type: "override-mint",
      producer: request.producer,
      mintKey: request.mintKey,
      subject: request.subject,
      scope: request.scope,
      ...(occupant !== undefined ? { occupant } : {}),
    });
    return { decision: "minted", item, viaOverride: true };
  }
  if (occupant !== undefined) return { decision: "refused", occupant };
  const item = ports.inventory.issue({
    subject: request.subject,
    scope: request.scope,
    group: request.group,
    producer: request.producer,
    mintKey: request.mintKey,
  });
  return { decision: "minted", item };
}

function findOccupant(request: MintRequest, ports: MintPorts): Occupant | undefined {
  const item = ports.inventory
    .items()
    .find(
      (candidate) =>
        candidate.scope === request.scope &&
        LIVE.has(candidate.status) &&
        (candidate.mintKey === request.mintKey ||
          (request.group !== undefined && candidate.group === request.group)),
    );
  if (item !== undefined) return { kind: "item", itemId: item.id };
  const evidence = ports.liveness(request.subject);
  if (evidence.signal === "fresh") return { kind: "foreign-driver", driver: evidence.driver };
  return undefined;
}
