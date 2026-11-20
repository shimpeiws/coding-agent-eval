/**
 * A credential resolver maps a credential reference to the secret values it
 * stands for. Export uses the resolved values to redact copied artifacts, so
 * resolution happens before anything is written.
 */
export interface CredentialResolver {
  /**
   * Return the secret values bound to `reference`.
   *
   * @throws UnresolvedCredentialError when `reference` cannot be resolved.
   */
  resolve(reference: string): readonly string[];
}

/** Raised when a credential reference cannot be resolved. */
export class UnresolvedCredentialError extends Error {
  readonly reference: string;

  constructor(reference: string) {
    super(`unresolved credential reference: ${reference}`);
    this.name = "UnresolvedCredentialError";
    this.reference = reference;
  }
}

/** A `CredentialResolver` backed by an in-memory table, for tests and local runs. */
export class FakeCredentialResolver implements CredentialResolver {
  private readonly table: Record<string, readonly string[]>;

  constructor(table: Record<string, readonly string[]> = {}) {
    this.table = table;
  }

  resolve(reference: string): readonly string[] {
    const found = this.table[reference];
    if (found === undefined) {
      throw new UnresolvedCredentialError(reference);
    }
    return found;
  }
}
