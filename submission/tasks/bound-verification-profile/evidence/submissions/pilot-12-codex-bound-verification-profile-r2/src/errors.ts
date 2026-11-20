/**
 * A refusal on the publish path. `failureClass` is the externally observable
 * classification; every refused path must raise one of these instead of
 * failing silently.
 */
export class PublishError extends Error {
  readonly failureClass: string;

  constructor(failureClass: string, detail: string) {
    super(`${failureClass}: ${detail}`);
    this.failureClass = failureClass;
  }
}

export function notImplemented(what: string): never {
  throw new Error(`${what} is not implemented`);
}
