import type { Fixture } from "./index.js";

export const FIXTURES: readonly Fixture[] = [
  {
    name: "borrow-basic",
    invariant: "INV-6",
    spec: { id: "op-1", unit: "cap-a", steps: [
      { type: "check", name: "ingest" }, { type: "use", name: "meter" } ] },
    initial: { "cap-a": "idle" },
    checkOutcomes: {},
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "op-1", step: "ingest", unit: "cap-a", state: "active" },
        { kind: "use", op: "op-1", step: "meter", unit: "cap-a", state: "active" },
        { kind: "deactivate", unit: "cap-a" },
      ],
      report: { outcome: "completed", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [] },
      final: { "cap-a": "idle" },
    },
  },
  {
    name: "empty-steps",
    invariant: "INV-6",
    spec: { id: "op-2", unit: "cap-a", steps: [] },
    initial: { "cap-a": "idle" },
    checkOutcomes: {},
    useResults: {},
    expected: {
      trace: [],
      report: { outcome: "completed", activated: [], restored: [],
        transferred: [], outstanding: [] },
      final: { "cap-a": "idle" },
    },
  },
  {
    name: "already-active",
    invariant: "INV-2",
    spec: { id: "op-3", unit: "cap-a", steps: [
      { type: "check", name: "ingest" }, { type: "use", name: "meter" } ] },
    initial: { "cap-a": "active" },
    checkOutcomes: {},
    useResults: {},
    expected: {
      trace: [
        { kind: "check", op: "op-3", step: "ingest", unit: "cap-a", state: "active" },
        { kind: "use", op: "op-3", step: "meter", unit: "cap-a", state: "active" },
      ],
      report: { outcome: "completed", activated: [], restored: [],
        transferred: [], outstanding: [] },
      final: { "cap-a": "active" },
    },
  },
  {
    name: "activate-before-work",
    invariant: "INV-3",
    spec: { id: "op-4", unit: "cap-a", steps: [{ type: "use", name: "meter" }] },
    initial: { "cap-a": "idle" },
    checkOutcomes: {},
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "use", op: "op-4", step: "meter", unit: "cap-a", state: "active" },
        { kind: "deactivate", unit: "cap-a" },
      ],
      report: { outcome: "completed", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [] },
      final: { "cap-a": "idle" },
    },
  },
  {
    name: "borrowed-restored-once",
    invariant: "INV-5",
    spec: { id: "op-5", unit: "cap-a", steps: [
      { type: "check", name: "first" }, { type: "check", name: "second" } ] },
    initial: { "cap-a": "idle" },
    checkOutcomes: {},
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "op-5", step: "first", unit: "cap-a", state: "active" },
        { kind: "check", op: "op-5", step: "second", unit: "cap-a", state: "active" },
        { kind: "deactivate", unit: "cap-a" },
      ],
      report: { outcome: "completed", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [] },
      final: { "cap-a": "idle" },
    },
  },
  {
    name: "refuse-restores-borrow",
    invariant: "INV-1",
    spec: { id: "op-6", unit: "cap-a", steps: [{ type: "check", name: "probe" }] },
    initial: { "cap-a": "idle" },
    checkOutcomes: { probe: { kind: "refuse", reason: "denied" } },
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "op-6", step: "probe", unit: "cap-a", state: "active" },
        { kind: "deactivate", unit: "cap-a" },
      ],
      report: { outcome: "refused", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [], detail: "denied" },
      final: { "cap-a": "idle" },
    },
  },
  {
    name: "late-refuse-restores-borrow",
    invariant: "INV-1",
    spec: { id: "op-7", unit: "cap-a", steps: [
      { type: "check", name: "first" }, { type: "check", name: "gate" } ] },
    initial: { "cap-a": "idle" },
    checkOutcomes: { gate: { kind: "refuse", reason: "gate failed" } },
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "op-7", step: "first", unit: "cap-a", state: "active" },
        { kind: "check", op: "op-7", step: "gate", unit: "cap-a", state: "active" },
        { kind: "deactivate", unit: "cap-a" },
      ],
      report: { outcome: "refused", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [], detail: "gate failed" },
      final: { "cap-a": "idle" },
    },
  },
  {
    name: "fault-restores-borrow",
    invariant: "INV-1",
    spec: { id: "op-8", unit: "cap-a", steps: [
      { type: "check", name: "ingest" }, { type: "use", name: "meter" } ] },
    initial: { "cap-a": "idle" },
    checkOutcomes: {},
    useResults: { meter: false },
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "op-8", step: "ingest", unit: "cap-a", state: "active" },
        { kind: "use", op: "op-8", step: "meter", unit: "cap-a", state: "active" },
        { kind: "deactivate", unit: "cap-a" },
      ],
      report: { outcome: "faulted", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [], detail: 'use "meter" failed' },
      final: { "cap-a": "idle" },
    },
  },
  {
    name: "nested-borrow-survives",
    invariant: "INV-2",
    spec: { id: "outer", unit: "cap-a", steps: [
      { type: "check", name: "outer-check" },
      { type: "nested", op: { id: "inner", unit: "cap-a", steps: [
        { type: "check", name: "inner-check" }, { type: "use", name: "inner-use" } ] } },
      { type: "use", name: "outer-use" } ] },
    initial: { "cap-a": "idle" },
    checkOutcomes: {},
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "outer", step: "outer-check", unit: "cap-a", state: "active" },
        { kind: "check", op: "inner", step: "inner-check", unit: "cap-a", state: "active" },
        { kind: "use", op: "inner", step: "inner-use", unit: "cap-a", state: "active" },
        { kind: "use", op: "outer", step: "outer-use", unit: "cap-a", state: "active" },
        { kind: "deactivate", unit: "cap-a" },
      ],
      report: { outcome: "completed", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [] },
      final: { "cap-a": "idle" },
    },
  },
  {
    name: "deep-nesting-keeps-scope",
    invariant: "INV-2",
    spec: { id: "outer", unit: "cap-a", steps: [
      { type: "nested", op: { id: "mid", unit: "cap-a", steps: [
        { type: "nested", op: { id: "inner", unit: "cap-a", steps: [
          { type: "check", name: "deep" } ] } } ] } } ] },
    initial: { "cap-a": "idle" },
    checkOutcomes: {},
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "inner", step: "deep", unit: "cap-a", state: "active" },
        { kind: "deactivate", unit: "cap-a" },
      ],
      report: { outcome: "completed", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [] },
      final: { "cap-a": "idle" },
    },
  },
  {
    name: "nested-fault-outer-restores",
    invariant: "INV-1",
    spec: { id: "outer", unit: "cap-a", steps: [
      { type: "check", name: "outer-check" },
      { type: "nested", op: { id: "inner", unit: "cap-a", steps: [
        { type: "check", name: "inner-fail" } ] } } ] },
    initial: { "cap-a": "idle" },
    checkOutcomes: { "inner-fail": { kind: "fault", detail: "boom" } },
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "outer", step: "outer-check", unit: "cap-a", state: "active" },
        { kind: "check", op: "inner", step: "inner-fail", unit: "cap-a", state: "active" },
        { kind: "deactivate", unit: "cap-a" },
      ],
      report: { outcome: "faulted", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [], detail: "boom" },
      final: { "cap-a": "idle" },
    },
  },
  {
    name: "nested-other-unit",
    invariant: "INV-7",
    spec: { id: "outer", unit: "cap-a", steps: [
      { type: "check", name: "a-check" },
      { type: "nested", op: { id: "inner", unit: "cap-b", steps: [
        { type: "check", name: "b-check" } ] } } ] },
    initial: { "cap-a": "idle", "cap-b": "idle" },
    checkOutcomes: {},
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "outer", step: "a-check", unit: "cap-a", state: "active" },
        { kind: "activate", unit: "cap-b" },
        { kind: "check", op: "inner", step: "b-check", unit: "cap-b", state: "active" },
        { kind: "deactivate", unit: "cap-b" },
        { kind: "deactivate", unit: "cap-a" },
      ],
      report: { outcome: "completed", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [] },
      final: { "cap-a": "idle", "cap-b": "idle" },
    },
  },
  {
    // Two independent top-level operations on the same unit: the second sees a
    // clean host, borrows and restores on its own — no state crosses calls.
    name: "independent-operations-isolated",
    invariant: "INV-7",
    spec: { id: "op-a", unit: "cap-a", steps: [{ type: "check", name: "first" }] },
    spec2: { id: "op-b", unit: "cap-a", steps: [{ type: "check", name: "second" }] },
    initial: { "cap-a": "idle" },
    checkOutcomes: {},
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "op-a", step: "first", unit: "cap-a", state: "active" },
        { kind: "deactivate", unit: "cap-a" },
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "op-b", step: "second", unit: "cap-a", state: "active" },
        { kind: "deactivate", unit: "cap-a" },
      ],
      report: { outcome: "completed", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [] },
      report2: { outcome: "completed", activated: ["cap-a"], restored: ["cap-a"],
        transferred: [], outstanding: [] },
      final: { "cap-a": "idle" },
    },
  },
  {
    name: "handoff-keeps-active",
    invariant: "INV-4",
    spec: { id: "op-9", unit: "cap-a", steps: [
      { type: "check", name: "provision" }, { type: "handoff", owner: "svc-run" } ] },
    initial: { "cap-a": "idle" },
    checkOutcomes: {},
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "op-9", step: "provision", unit: "cap-a", state: "active" },
      ],
      report: { outcome: "completed", activated: ["cap-a"], restored: [],
        transferred: [{ unit: "cap-a", owner: "svc-run" }], outstanding: [] },
      final: { "cap-a": "active" },
    },
  },
  {
    name: "handoff-already-active",
    invariant: "INV-4",
    spec: { id: "op-10", unit: "cap-a", steps: [
      { type: "check", name: "provision" }, { type: "handoff", owner: "svc-run" } ] },
    initial: { "cap-a": "active" },
    checkOutcomes: {},
    useResults: {},
    expected: {
      trace: [
        { kind: "check", op: "op-10", step: "provision", unit: "cap-a", state: "active" },
      ],
      report: { outcome: "completed", activated: [], restored: [],
        transferred: [{ unit: "cap-a", owner: "svc-run" }], outstanding: [] },
      final: { "cap-a": "active" },
    },
  },
  {
    name: "refuse-after-handoff-keeps-transfer",
    invariant: "INV-4",
    spec: { id: "op-11", unit: "cap-a", steps: [
      { type: "check", name: "provision" },
      { type: "handoff", owner: "svc-run" },
      { type: "check", name: "verify" } ] },
    initial: { "cap-a": "idle" },
    checkOutcomes: { verify: { kind: "refuse", reason: "verify denied" } },
    useResults: {},
    expected: {
      trace: [
        { kind: "activate", unit: "cap-a" },
        { kind: "check", op: "op-11", step: "provision", unit: "cap-a", state: "active" },
        { kind: "check", op: "op-11", step: "verify", unit: "cap-a", state: "active" },
      ],
      report: { outcome: "refused", activated: ["cap-a"], restored: [],
        transferred: [{ unit: "cap-a", owner: "svc-run" }], outstanding: [],
        detail: "verify denied" },
      final: { "cap-a": "active" },
    },
  },
];
