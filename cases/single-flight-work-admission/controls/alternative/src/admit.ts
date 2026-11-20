import type {
  MintPorts,
  MintRequest,
  MintResult,
  Occupant,
  WorkItem,
} from "./types.js";

const isLive = (item: WorkItem): boolean =>
  item.status === "claimed" || item.status === "running";

export function mint(request: MintRequest, ports: MintPorts): MintResult {
  const occupants: Occupant[] = [];
  for (const item of ports.inventory.items()) {
    if (item.subject === request.subject && item.scope === request.scope && isLive(item)) {
      occupants.push({ kind: "item", itemId: item.id });
    }
  }
  const evidence = ports.liveness(request.subject);
  if (evidence.signal === "fresh") occupants.push({ kind: "foreign-driver", driver: evidence.driver });
  const wouldRefuse = occupants.length > 0;
  const blocker = occupants[0];

  const issue = () =>
    ports.inventory.issue({
      subject: request.subject,
      scope: request.scope,
      group: request.group,
      producer: request.producer,
      mintKey: request.mintKey,
    });

  if (request.allowDuplicate === true) {
    const item = issue();
    ports.audit({
      type: "override-mint",
      producer: request.producer,
      mintKey: request.mintKey,
      subject: request.subject,
      scope: request.scope,
      ...(wouldRefuse ? { occupant: blocker } : {}),
    });
    return { decision: "minted", item, viaOverride: true };
  }
  if (wouldRefuse) return { decision: "refused", occupant: blocker! };
  return { decision: "minted", item: issue() };
}
