import type {
  Provenance,
  RepairPorts,
  RepairReport,
  RepairTicket,
} from "./model.js";
import { commitSha } from "./ports.js";

/**
 * Derivation-first repair: the certified commit is the unique sha
 * computed from (base, message, patched tree, provenance), so the
 * run never inspects HEAD position as evidence. If the object store
 * already contains that sha with owned provenance, the build phase
 * is proven complete wherever it happened; only the ref and the
 * publication need reconciling. Otherwise the whole certified commit
 * is rebuilt from scratch on a detached HEAD.
 */
export function repair(ticket: RepairTicket, ports: RepairPorts): RepairReport {
  const { repo, transport } = ports;
  const snap = repo.snapshot();

  const base = snap.commits.get(ticket.baseSha);
  if (base === undefined) {
    return { status: "refused", reason: "missing-base" };
  }

  const provenance: Provenance = { agentId: ticket.agentId, ticketId: ticket.ticketId };
  const tree = { ...base.tree };
  for (const change of ticket.patch) tree[change.path] = change.content;
  const certifiedSha = commitSha(ticket.baseSha, ticket.message, tree, provenance);

  // HEAD detached at an sha that is neither the approved base nor the
  // certified commit is somebody else's in-flight work.
  if (
    snap.head.kind === "detached" &&
    snap.head.sha !== ticket.baseSha &&
    snap.head.sha !== certifiedSha
  ) {
    return { status: "refused", reason: "foreign-state" };
  }

  // The certified commit counts only when its stored provenance
  // proves it — never the sidecar, never position.
  const certified = snap.commits.get(certifiedSha);
  const built =
    certified !== undefined &&
    certified.provenance !== null &&
    certified.provenance.agentId === ticket.agentId &&
    certified.provenance.ticketId === ticket.ticketId;

  const branchConverged = snap.branches.get(ticket.branchName) === certifiedSha;
  const alreadyPublished = transport
    .publications()
    .some((p) => p.branch === ticket.branchName && p.sha === certifiedSha);

  if (built && branchConverged && alreadyPublished) {
    return { status: "already-done", certifiedSha };
  }

  if (!transport.publicationsKnown()) {
    return { status: "unknown", reason: "unknown-outcome", certifiedSha };
  }

  if (!built) {
    if (snap.head.kind === "branch" || snap.head.sha !== ticket.baseSha) {
      repo.detach(ticket.baseSha);
    }
    repo.commit(ticket.message, ticket.patch, provenance);
  }

  if (!branchConverged) {
    if (snap.head.kind === "branch" && snap.head.name === ticket.branchName) {
      repo.detach(certifiedSha);
    }
    if (snap.branches.has(ticket.branchName)) {
      repo.deleteBranch(ticket.branchName);
    }
    repo.setBranch(ticket.branchName, certifiedSha);
  }

  if (!alreadyPublished) {
    transport.publish(ticket.branchName, certifiedSha);
  }

  return { status: "published", certifiedSha };
}
