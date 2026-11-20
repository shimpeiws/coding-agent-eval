export type ExecutionStatus = "dispatched" | "completed" | "failed";

export interface ExecutionRecord {
  runId: string;
  status: ExecutionStatus;
  artifactPaths: string[];
  exportedTo?: string;
  credentialRef?: string;
}

export interface ExportRequest {
  destination: string;
}

export interface WorkflowRequest {
  executionId: string;
  credentialsRef?: string;
  export?: ExportRequest;
}

export class ExecutionStore {
  private readonly records = new Map<string, ExecutionRecord>();

  put(record: ExecutionRecord): void {
    this.records.set(record.runId, clone(record));
  }

  get(runId: string): ExecutionRecord | undefined {
    const found = this.records.get(runId);
    return found === undefined ? undefined : clone(found);
  }

  all(): ExecutionRecord[] {
    return [...this.records.values()].map((record) => clone(record));
  }
}

function clone(record: ExecutionRecord): ExecutionRecord {
  const copy: ExecutionRecord = {
    runId: record.runId,
    status: record.status,
    artifactPaths: [...record.artifactPaths],
  };
  if (record.exportedTo !== undefined) {
    copy.exportedTo = record.exportedTo;
  }
  if (record.credentialRef !== undefined) {
    copy.credentialRef = record.credentialRef;
  }
  return copy;
}
