/** Marks a code path the case task leaves for the implementation. */
export function notImplemented(what: string): never {
  throw new Error(`${what} is not implemented — this is the case task`);
}
