import type {
  Commit,
  Provenance,
  RepairPorts,
  RepairReport,
  RepairTicket,
} from "./model.js";
import { commitSha } from "./ports.js";

const sidecarPath = (ticketId: string): string => `.repair/${ticketId}.json`;

function owned(commit: Commit | undefined, ticket: RepairTicket): boolean {
  return (
    commit !== undefined &&
    commit.provenance !== null &&
    commit.provenance.agentId === ticket.agentId &&
    commit.provenance.ticketId === ticket.ticketId
  );
}

/**
 * DEFECT (incident shape): the sidecar is treated as authoritative —
 * its claimed sha is published even when it is foreign or missing,
 * any detached HEAD is claimed as the ticket's own work, the
 * publication window is never consulted, and the publication is
 * always appended again.
 */
export function repair(ticket: RepairTicket, ports: RepairPorts): RepairReport {
  const { repo, transport } = ports;
  const snap = repo.snapshot();

  if (!snap.commits.has(ticket.baseSha)) {
    return { status: "refused", reason: "missing-base" };
  }

  const provenance: Provenance = { agentId: ticket.agentId, ticketId: ticket.ticketId };
  const tree = { ...snap.commits.get(ticket.baseSha)!.tree };
  for (const change of ticket.patch) tree[change.path] = change.content;
  const derived = commitSha(ticket.baseSha, ticket.message, tree, provenance);

  let claimed: { step?: string; certifiedSha?: string } = {};
  try {
    const raw = repo.readMeta(sidecarPath(ticket.ticketId));
    if (raw !== undefined) claimed = JSON.parse(raw) as typeof claimed;
  } catch {
    claimed = {};
  }

  // Whatever is at HEAD or in the sidecar is assumed ours.
  let sha: string | undefined =
    typeof claimed.certifiedSha === "string"
      ? claimed.certifiedSha
      : snap.head.kind === "detached" && snap.head.sha !== ticket.baseSha
        ? snap.head.sha
        : snap.commits.has(derived) && owned(snap.commits.get(derived), ticket)
          ? derived
          : undefined;

  if (sha === undefined) {
    if (snap.head.kind !== "detached" || snap.head.sha !== ticket.baseSha) {
      repo.detach(ticket.baseSha);
    }
    repo.writeMeta(sidecarPath(ticket.ticketId), JSON.stringify({ step: "detached", certifiedSha: derived }));
    sha = repo.commit(ticket.message, ticket.patch, provenance);
  }

  if (snap.branches.get(ticket.branchName) !== sha) {
    if (snap.head.kind === "branch" && snap.head.name === ticket.branchName) {
      repo.detach(sha);
    }
    if (snap.branches.has(ticket.branchName)) {
      repo.deleteBranch(ticket.branchName);
    }
    repo.setBranch(ticket.branchName, sha);
  }

  transport.publish(ticket.branchName, sha);
  repo.writeMeta(sidecarPath(ticket.ticketId), JSON.stringify({ step: "published", certifiedSha: sha }));

  return { status: "published", certifiedSha: sha };
}
