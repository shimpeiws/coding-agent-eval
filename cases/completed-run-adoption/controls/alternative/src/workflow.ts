import type { CredentialResolver } from "./credentials.js";
import { exportRun } from "./export.js";
import type { ExecutionRecord, ExecutionStore, WorkflowRequest } from "./records.js";

/** A dispatcher performs the work an execution stands for and returns its record. */
export interface Dispatcher {
  dispatch(request: WorkflowRequest): ExecutionRecord;
}

export interface WorkflowDeps {
  store: ExecutionStore;
  dispatcher: Dispatcher;
  credentials: CredentialResolver;
}

export interface WorkflowOutcome {
  dispatched: boolean;
  exportedTo?: string;
}

/**
 * Submit an execution request.
 *
 * This is an alternative correct implementation used to check grader
 * independence. Instead of branching on the store lookup inline, it selects the
 * record once and derives both the dispatch flag and the export side effect
 * from that selection, so the adoption and dispatch paths share one code path.
 */
export function submit(request: WorkflowRequest, deps: WorkflowDeps): WorkflowOutcome {
  const existing = deps.store.get(request.executionId);
  const adopting = existing !== undefined && existing.status === "completed";
  const record = adopting && existing !== undefined ? existing : deps.dispatcher.dispatch(request);

  if (!adopting) {
    deps.store.put(record);
  }

  if (request.export === undefined) {
    return { dispatched: !adopting };
  }

  const refs = new Set<string>();
  if (record.credentialRef !== undefined) refs.add(record.credentialRef);
  if (request.credentialsRef !== undefined) refs.add(request.credentialsRef);
  const outcome = exportRun({
    executionId: record.runId,
    sourcePaths: record.artifactPaths,
    destination: request.export.destination,
    ...(refs.size === 0 ? {} : { credentialsRefs: [...refs] }),
    resolver: deps.credentials,
  });
  deps.store.put({ ...record, exportedTo: outcome.destination });
  return { dispatched: !adopting, exportedTo: outcome.destination };
}
