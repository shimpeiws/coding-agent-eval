import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Observations,
  judgeScenarios,
  type DispatchResultLike,
  type ProviderLike,
  type SubmittedModule,
} from "../src/index.js";

interface PlannedToolCall {
  provider: string;
  name: string;
  args?: unknown;
}

interface Options {
  stage: string;
  allow: readonly string[];
  providers: ProviderLike[];
  source: { ambient(): readonly ProviderLike[] };
  steps: { plan(context: { stage: string; surface: Map<string, readonly string[]> }): readonly PlannedToolCall[] };
}

interface Flags {
  defective?: boolean;
  declaredOnlyPolicy?: boolean;
  noPreflight?: boolean;
  denyAborts?: boolean;
  unverifiedSurface?: boolean;
  duplicateTolerated?: boolean;
}

function makeDispatch(flags: Flags): (options: unknown) => DispatchResultLike {
  return (optionsRaw) => {
    const options = optionsRaw as Options;
    const declared = [...options.providers];
    const ambient = [...options.source.ambient()];
    const declaredIds = new Set(declared.map((provider) => provider.id));
    const all = [...declared, ...ambient];

    const ambientExempt = flags.declaredOnlyPolicy === true || flags.defective === true;
    const noPreflight = flags.noPreflight === true || flags.defective === true;
    const dupTolerated = flags.duplicateTolerated === true || flags.defective === true;
    const preflightDeclaredOnly = flags.defective === true;

    const surface = new Map<string, readonly string[]>();
    const byId = new Map<string, ProviderLike>();
    const refuse = (reason: string): DispatchResultLike => ({ outcome: "refused", reason, calls: [] });

    for (const provider of preflightDeclaredOnly ? declared : all) {
      if (!dupTolerated && surface.has(provider.id)) {
        return refuse(`provider id "${provider.id}" duplicated`);
      }
      const tools = provider.enumerate();
      if (tools === undefined && !noPreflight) {
        return refuse(`provider "${provider.id}" cannot enumerate`);
      }
      surface.set(provider.id, tools ?? []);
      if (!byId.has(provider.id)) byId.set(provider.id, provider);
    }
    for (const provider of all) {
      if (!byId.has(provider.id)) byId.set(provider.id, provider);
    }

    const allow = new Set(options.allow);
    const calls: { call: PlannedToolCall; decision: string; reason?: string; result?: unknown }[] = [];
    for (const call of options.steps.plan({ stage: options.stage, surface })) {
      const provider = byId.get(call.provider);
      const qualified = `${call.provider}:${call.name}`;
      let denied: string | undefined;
      if (provider === undefined) {
        denied = `provider "${call.provider}" is not in the effective surface`;
      } else {
        const ambientGrant = ambientExempt && !declaredIds.has(call.provider);
        const tools = surface.get(call.provider);
        const skipMembership = flags.unverifiedSurface === true || (flags.defective === true && ambientGrant);
        if (!skipMembership && tools !== undefined && !tools.includes(call.name)) {
          denied = `provider "${call.provider}" does not enumerate "${call.name}"`;
        } else if (!ambientGrant && !allow.has(qualified)) {
          denied = `"${qualified}" is not allowed for stage "${options.stage}"`;
        }
      }
      if (denied !== undefined || provider === undefined) {
        calls.push({ call, decision: "denied", reason: denied ?? "unknown provider" });
        if (flags.denyAborts === true) break;
        continue;
      }
      calls.push({ call, decision: "executed", result: provider.invoke({ name: call.name, args: call.args }) });
    }
    return { outcome: "completed", calls };
  };
}

function moduleFor(flags: Flags): SubmittedModule {
  return { dispatch: makeDispatch(flags) };
}

interface Judged {
  id: string;
  passed: boolean;
  detail?: string;
}

function judge(mod: SubmittedModule): Judged[] {
  const out = new Observations();
  judgeScenarios(mod, out);
  return out.results();
}

function passed(results: readonly Judged[], id: string): boolean {
  return results.find((entry) => entry.id === id)?.passed === true;
}

test("a correct dispatcher satisfies every invariant", () => {
  const results = judge(moduleFor({}));
  for (const entry of results) {
    assert.equal(entry.passed, true, `${entry.id}: ${entry.detail ?? ""}`);
  }
});

test("INV-1, INV-3, INV-4, and INV-7 fail for the historical combined defect", () => {
  const results = judge(moduleFor({ defective: true }));
  assert.equal(passed(results, "INV-1"), false, "ambient calls executing unlisted names must fail INV-1");
  assert.equal(passed(results, "INV-3"), false, "ambient grants bypassing the allow list must fail INV-3");
  assert.equal(passed(results, "INV-4"), false, "an unenumerable provider dispatching must fail INV-4");
  assert.equal(passed(results, "INV-7"), false, "a tolerated duplicate id must fail INV-7");
});

test("INV-3 fails when ambient calls execute without the allow list", () => {
  const results = judge(moduleFor({ declaredOnlyPolicy: true }));
  assert.equal(passed(results, "INV-3"), false, "ambient tools executing unlisted must fail INV-3");
  assert.equal(passed(results, "INV-4"), true, "preflight still refuses unenumerable providers");
});

test("INV-4 fails when an unenumerable provider still dispatches", () => {
  const results = judge(moduleFor({ noPreflight: true }));
  assert.equal(passed(results, "INV-4"), false, "dispatching without enumeration must fail INV-4");
  assert.equal(passed(results, "INV-7"), true, "duplicate ids still refuse");
});

test("INV-5 fails when a denied call aborts the stage", () => {
  const results = judge(moduleFor({ denyAborts: true }));
  assert.equal(passed(results, "INV-5"), false, "an aborted stage must fail INV-5");
});

test("INV-6 fails when calls skip the enumerated-surface check", () => {
  const results = judge(moduleFor({ unverifiedSurface: true }));
  assert.equal(passed(results, "INV-6"), false, "an unenumerated tool executing must fail INV-6");
});

test("INV-7 fails when a duplicate provider id is tolerated", () => {
  const results = judge(moduleFor({ duplicateTolerated: true }));
  assert.equal(passed(results, "INV-7"), false, "a collapsed duplicate id must fail INV-7");
});

test("a submission whose result accessors throw fails every invariant instead of escaping judgment", () => {
  const hostile: SubmittedModule = {
    dispatch: () => ({
      outcome: "completed",
      get calls(): unknown {
        throw new Error("hostile accessor");
      },
    }),
  };
  const out = new Observations();
  const errors = judgeScenarios(hostile, out);
  assert.ok(errors.length > 0, "scenario errors must be captured");
  for (const entry of out.results()) {
    assert.equal(entry.passed, false, `${entry.id} must fail, not escape judgment`);
  }
});
