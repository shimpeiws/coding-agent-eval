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
 * A request whose execution has already completed adopts the retained record
 * instead of dispatching the work again, then reproduces the dispatch path's
 * export side effects against the retained artifacts. Every other request keeps
 * the dispatch behavior below.
 */
export function submit(request: WorkflowRequest, deps: WorkflowDeps): WorkflowOutcome {
  const existing = deps.store.get(request.executionId);
  if (existing !== undefined && existing.status === "completed") {
    const exportedTo = exportIfRequested(request, existing, deps);
    if (exportedTo !== undefined) {
      deps.store.put({ ...existing, exportedTo });
    }
    return exportedTo === undefined ? { dispatched: false } : { dispatched: false, exportedTo };
  }

  const record = deps.dispatcher.dispatch(request);
  deps.store.put(record);
  const exportedTo = exportIfRequested(request, record, deps);
  if (exportedTo !== undefined) {
    deps.store.put({ ...record, exportedTo });
  }
  return exportedTo === undefined ? { dispatched: true } : { dispatched: true, exportedTo };
}

function exportIfRequested(
  request: WorkflowRequest,
  record: ExecutionRecord,
  deps: WorkflowDeps,
): string | undefined {
  if (request.export === undefined) {
    return undefined;
  }
  const refs = new Set<string>();
  if (record.credentialRef !== undefined) {
    refs.add(record.credentialRef);
  }
  if (request.credentialsRef !== undefined) {
    refs.add(request.credentialsRef);
  }
  const outcome = exportRun({
    executionId: record.runId,
    sourcePaths: record.artifactPaths,
    destination: request.export.destination,
    ...(refs.size === 0 ? {} : { credentialsRefs: [...refs] }),
    resolver: deps.credentials,
  });
  return outcome.destination;
}
