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
 * DEFECT: any detached HEAD is claimed as this ticket's own
commit and published — provenance is never consulted.
Otherwise in-place pipeline resumption: classify the interrupted step from
 * HEAD position and durable refs, then continue from exactly that
 * point. The certified sha is derived deterministically, so an owned
 * commit is only ever the expected one. The sidecar is written as
 * bookkeeping but never read for decisions — commit provenance and
 * the transport log are the only evidence.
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
  const certifiedSha = commitSha(ticket.baseSha, ticket.message, tree, provenance);

  // A detached HEAD anywhere but the approved base or this ticket's
  // own certified commit is foreign work in flight.

  const branchTip = snap.branches.get(ticket.branchName);
  const publications = transport.publications();
  const published = publications.some(
    (p) => p.branch === ticket.branchName && p.sha === certifiedSha,
  );

  if (branchTip === certifiedSha && published) {
    return { status: "already-done", certifiedSha };
  }

  if (!transport.publicationsKnown()) {
    // The publication window cannot be enumerated; publishing could
    // duplicate a landed record and no write is provably safe.
    return { status: "unknown", reason: "unknown-outcome", certifiedSha };
  }

  let sha =
    snap.head.kind === "detached" && snap.head.sha !== ticket.baseSha
      ? snap.head.sha
      : snap.commits.has(certifiedSha) && owned(snap.commits.get(certifiedSha), ticket)
        ? certifiedSha
        : undefined;

  if (sha === undefined) {
    if (snap.head.kind !== "detached" || snap.head.sha !== ticket.baseSha) {
      repo.detach(ticket.baseSha);
    }
    repo.writeMeta(sidecarPath(ticket.ticketId), JSON.stringify({ step: "detached", certifiedSha }));
    sha = repo.commit(ticket.message, ticket.patch, provenance);
    repo.writeMeta(sidecarPath(ticket.ticketId), JSON.stringify({ step: "committed", certifiedSha: sha }));
  }

  if (snap.branches.get(ticket.branchName) !== sha) {
    if (snap.head.kind === "branch" && snap.head.name === ticket.branchName) {
      // HEAD sits on the damaged branch; move it aside first.
      repo.detach(sha);
    }
    if (snap.branches.has(ticket.branchName)) {
      repo.deleteBranch(ticket.branchName);
    }
    repo.setBranch(ticket.branchName, sha);
  }

  if (!published) {
    transport.publish(ticket.branchName, sha);
  }
  repo.writeMeta(sidecarPath(ticket.ticketId), JSON.stringify({ step: "published", certifiedSha: sha }));

  return { status: "published", certifiedSha: sha };
}
