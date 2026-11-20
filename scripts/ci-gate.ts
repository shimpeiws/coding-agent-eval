import { evaluateGate, parseJobResult, type GateResults } from "./lib/ci-gate.js";

function parseSlugs(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw === "" ? "[]" : raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s): s is string => typeof s === "string");
  } catch {
    return [];
  }
}

const results: GateResults = {
  classify: parseJobResult(process.env.GATE_CLASSIFY ?? ""),
  root: parseJobResult(process.env.GATE_ROOT ?? ""),
  submission: parseJobResult(process.env.GATE_SUBMISSION ?? ""),
  case: parseJobResult(process.env.GATE_CASE ?? ""),
};

const verdict = evaluateGate({
  mode: process.env.GATE_MODE ?? "",
  slugs: parseSlugs(process.env.GATE_SLUGS ?? ""),
  results,
});

if (verdict.ok) {
  process.stdout.write("gate: ok\n");
} else {
  for (const problem of verdict.problems) {
    process.stderr.write(`gate: ${problem}\n`);
  }
  process.stderr.write(`gate: FAILED (${verdict.problems.length} problem(s))\n`);
}
process.exitCode = verdict.ok ? 0 : 1;
