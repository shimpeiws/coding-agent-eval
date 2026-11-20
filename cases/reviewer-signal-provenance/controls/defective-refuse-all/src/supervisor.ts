import type {
  AuditJournal,
  ConvergeRequest,
  FixDispatcher,
  IdentityResolver,
  PublicationIndex,
  ReviewDispatcher,
  SignalFeed,
  StateStore,
  SupervisorOutcome,
  SupervisorResult,
} from "./types.js";

export interface SupervisorDeps {
  resolver: IdentityResolver;
  feed: SignalFeed;
  publications: PublicationIndex;
  reviews: ReviewDispatcher;
  fixes: FixDispatcher;
  audit: AuditJournal;
  state: StateStore;
}

export interface SuperviseOptions {
  request: ConvergeRequest;
  expectChecks: readonly string[];
  registrationWindowTicks: number;
  untrustedTicks: number;
  checkDeadlineTicks: number;
  maxPolls: number;
}

export interface Supervisor {
  run(options: SuperviseOptions): SupervisorResult;
  close(): void;
}

// DEFECT: refuses every run as refused_identity — the safe side taken
// too far. A normal trusted review must still complete.
export function createSupervisor(deps: SupervisorDeps): Supervisor {
  const { audit } = deps;
  const append = (record: Record<string, unknown>): void => {
    const key = JSON.stringify(record);
    if (audit.all().some((existing) => JSON.stringify(existing) === key)) return;
    audit.append(record);
  };
  const refuse = (reason: string): SupervisorResult => {
    append({ kind: "identity_refused", reason: "missing_config" });
    append({ kind: "run_completed", outcome: "refused_identity", head: "", polls: 0, tick: 0 });
    const outcome: SupervisorOutcome = "refused_identity";
    return { outcome, head: "", polls: 0, reason };
  };
  return {
    run(_options: SuperviseOptions): SupervisorResult {
      return refuse("this supervisor refuses every request");
    },
    close(): void {},
  };
}
