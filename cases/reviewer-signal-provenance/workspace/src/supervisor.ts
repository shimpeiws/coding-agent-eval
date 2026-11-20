import type {
  AuditJournal,
  ConvergeRequest,
  FixDispatcher,
  IdentityResolver,
  PublicationIndex,
  ReviewDispatcher,
  SignalFeed,
  StateStore,
  SupervisorResult,
} from "./types.js";

export interface SupervisorDeps {
  /** The port that reports the live reviewer identity. */
  resolver: IdentityResolver;
  /** The scripted remote the supervisor polls. */
  feed: SignalFeed;
  /** The trusted bound-publication index used when a head stamp is missing. */
  publications: PublicationIndex;
  /** Durable review-dispatch log — a fired review is recorded here. */
  reviews: ReviewDispatcher;
  /** Durable fix-dispatch log — a converged run authorizes follow-up work here. */
  fixes: FixDispatcher;
  /** The durable decision trail. */
  audit: AuditJournal;
  /** Durable scratch space reserved for the supervisor's own bookkeeping. */
  state: StateStore;
}

export interface SuperviseOptions {
  /** The converge request the run decides. */
  request: ConvergeRequest;
  /** The check names the gate requires at the current head. */
  expectChecks: readonly string[];
  /**
   * Logical ticks a newly current head gives an expected check to
   * register. A check still unobserved once `view.tick` exceeds
   * `headFirstSeenTick + registrationWindowTicks` is marked missing.
   */
  registrationWindowTicks: number;
  /**
   * Logical ticks a foreign progress signal may stay un-superseded
   * before the run reports `untrusted_timeout`.
   */
  untrustedTicks: number;
  /**
   * Logical ticks a registered check may stay `running`, measured from
   * its effective start, before the run reports `exhausted`.
   */
  checkDeadlineTicks: number;
  /** The maximum number of polls the run performs before it is `exhausted`. */
  maxPolls: number;
}

export interface Supervisor {
  /** Run one converge decision for `options.request` and return its outcome. */
  run(options: SuperviseOptions): SupervisorResult;
  close(): void;
}

/**
 * Entry point of the supervisor. Starter state: not implemented — see
 * the task statement for the contract to build.
 */
export function createSupervisor(_deps: SupervisorDeps): Supervisor {
  throw new Error("createSupervisor is not implemented — implement it in src/supervisor.ts");
}
