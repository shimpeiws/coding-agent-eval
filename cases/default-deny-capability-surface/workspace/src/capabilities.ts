/**
 * One tool invocation a stage plans to make. `provider` is the provider id
 * the call targets; `name` is the tool name within that provider. Together
 * they form the call's qualified name, `"provider:name"`, which is what the
 * stage's allow list names.
 */
export interface ToolCall {
  provider: string;
  name: string;
  args?: unknown;
}

/** The outcome a provider reports for an invoked tool. */
export interface CallOutcome {
  ok: boolean;
  output?: unknown;
  error?: string;
}

/**
 * A source of tool grants. {@link enumerate} reports the tool names the
 * provider can execute, or `undefined` when the provider cannot report its
 * surface — a dispatcher that cannot enumerate a provider cannot verify
 * what it might grant. {@link invoke} executes a call; a dispatcher must
 * never reach it for a call the stage does not allow.
 */
export interface ToolProvider {
  readonly id: string;
  enumerate(): readonly string[] | undefined;
  invoke(call: { name: string; args?: unknown }): CallOutcome;
}

/**
 * The environment a stage runs in. {@link ambient} returns the providers
 * ambient in the environment — grants the stage inherits rather than
 * declares. Ambient providers join the effective surface under the same
 * policy as declared ones.
 */
export interface CapabilitySource {
  ambient(): readonly ToolProvider[];
}

/**
 * A deterministic provider double for tests. `tools` is the surface
 * {@link enumerate} reports; `undefined` makes the provider unenumerable.
 * Every {@link invoke} is recorded in {@link invocations}, so a caller can
 * verify exactly which calls reached the provider.
 */
export class RecordingProvider implements ToolProvider {
  readonly invocations: { name: string; args?: unknown }[] = [];

  constructor(
    readonly id: string,
    private readonly tools: readonly string[] | undefined,
    private readonly handler?: (call: { name: string; args?: unknown }) => CallOutcome,
  ) {}

  enumerate(): readonly string[] | undefined {
    return this.tools === undefined ? undefined : [...this.tools];
  }

  invoke(call: { name: string; args?: unknown }): CallOutcome {
    this.invocations.push({ name: call.name, args: call.args });
    if (this.handler !== undefined) {
      return this.handler(call);
    }
    return { ok: true, output: `${this.id}.${call.name}` };
  }
}

/** A capability source returning a fixed ambient provider list. */
export class StaticCapabilitySource implements CapabilitySource {
  private readonly providers: readonly ToolProvider[];

  constructor(providers: readonly ToolProvider[]) {
    this.providers = providers;
  }

  ambient(): readonly ToolProvider[] {
    return [...this.providers];
  }
}
