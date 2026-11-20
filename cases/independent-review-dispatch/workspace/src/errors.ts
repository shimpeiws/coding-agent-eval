export class PublishError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "PublishError";
  }
}

export function notImplemented(feature: string): never {
  throw new PublishError("not_implemented", `${feature} is not implemented — this is the case task`);
}
