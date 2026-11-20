import { cpSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "./lib/cli.js";
import { listCases, loadCase } from "./lib/case-manifest.js";
import { caseDir, repoRoot, scratchDir, timestamp } from "./lib/paths.js";
import { gradeWorkspace } from "./lib/grade.js";
import { checkControl } from "./lib/control-health.js";
import type { OutcomeClass } from "./lib/outcome.js";

interface Expectation {
  kind: string;
  overlay: string | undefined;
  expected: OutcomeClass;
}

function main(argv: readonly string[]): number {
  const args = parseArgs(argv);
  const root = repoRoot();
  const slugs = args.positionals.length > 0 ? args.positionals : listCases(root);

  let failures = 0;
  let skipped = 0;

  for (const slug of slugs) {
    const manifest = loadCase(slug, root);
    if (manifest.status !== "ready") {
      process.stdout.write(`${slug}: skipped (status=${manifest.status})\n`);
      skipped += 1;
      continue;
    }

    const expectations: Expectation[] = [
      { kind: "positive", overlay: manifest.controls.positive, expected: "pass" },
      { kind: "negative", overlay: manifest.controls.negative, expected: "fail" },
    ];
    if (manifest.controls.alternative !== undefined) {
      expectations.push({ kind: "alternative", overlay: manifest.controls.alternative, expected: "pass" });
    }
    for (const [name, overlay] of Object.entries(manifest.controls.singleDefects ?? {})) {
      expectations.push({ kind: `defect:${name}`, overlay, expected: "fail" });
    }

    for (const expectation of expectations) {
      if (expectation.overlay === undefined) {
        process.stdout.write(`${slug}: ${expectation.kind} control is not declared\n`);
        failures += 1;
        continue;
      }

      const stage = path.join(scratchDir(root), `${slug}-control-${expectation.kind}-${timestamp()}`);
      rmSync(stage, { recursive: true, force: true });
      mkdirSync(stage, { recursive: true });
      cpSync(path.join(caseDir(slug, root), manifest.workspaceDir), stage, { recursive: true });
      cpSync(path.join(caseDir(slug, root), expectation.overlay), stage, { recursive: true });

      const report = gradeWorkspace(slug, stage, { root });
      const control = checkControl(report, expectation.expected, `${slug}: ${expectation.kind}`);
      if (!control.matched) failures += 1;
      process.stdout.write(
        `${slug}: ${expectation.kind} control ${control.detail} -> ${control.matched ? "ok" : "FAIL"}\n`,
      );
    }
  }

  process.stdout.write(`controls: ${failures} failure(s), ${skipped} case(s) skipped\n`);
  return failures === 0 ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
