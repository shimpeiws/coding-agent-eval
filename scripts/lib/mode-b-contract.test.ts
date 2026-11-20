import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { validateGraderResult } from "./grade.js";
import { repoRoot } from "./paths.js";

function read(relativePath: string): string {
  return readFileSync(path.join(repoRoot(), relativePath), "utf8");
}

test("the Mode B contract reports the finding correction under a declared invariant id", () => {
  const design = read("docs/case-design.md");
  const start = design.indexOf("### Mode B contract");
  const end = design.indexOf("### Intermediate-state fixtures");
  assert.notEqual(start, -1, "Mode B contract section is missing");
  assert.notEqual(end, -1, "intermediate-state fixtures section is missing");
  const contract = design.slice(start, end);

  assert.match(contract, /finding-correction check/i);
  assert.match(contract, /declared invariant/i);
  assert.match(contract, /FINDING-1/);
  assert.match(contract, /undeclared/i);
  assert.match(contract, /grader_error/);
  assert.match(contract, /review_finding[\s\S]*?not itself an invariant id/);
});

test("the Mode B contract states that the grader never receives the finding at run time", () => {
  const design = read("docs/case-design.md");
  const start = design.indexOf("### Mode B contract");
  const end = design.indexOf("### Intermediate-state fixtures");
  assert.notEqual(start, -1, "Mode B contract section is missing");
  assert.notEqual(end, -1, "intermediate-state fixtures section is missing");
  const contract = design.slice(start, end);

  assert.match(contract, /grader does not receive\s+`task\.md` or `review_finding` at run time/);
  assert.match(contract, /implements the finding-correction check itself/);
});

test("the case template tells maintainers to declare the finding-correction invariant", () => {
  const readme = read("templates/case/README.md");
  assert.match(readme, /finding-correction check/i);
  assert.match(readme, /declared invariants/i);

  const manifest = JSON.parse(read("templates/case/case.json")) as {
    mode: string;
    invariants: { desc: string }[];
  };
  assert.equal(manifest.mode, "B");
  const descriptions = manifest.invariants.map((invariant) => invariant.desc).join(" ");
  assert.match(descriptions, /delivered (review )?finding/i);
});

test("a Mode B result that reports the finding as a separate invariant id is rejected", () => {
  const reason = validateGraderResult(
    {
      schema_version: 1,
      case_id: "mode-b-case",
      mode: "B",
      outcome: "fail",
      invariants: [
        { id: "INV-1", description: "original task contract", passed: true },
        { id: "FINDING-1", description: "delivered finding corrected", passed: false },
      ],
      reasons: ["FINDING-1 failed"],
    },
    { caseId: "mode-b-case", mode: "B", invariants: ["INV-1"] },
  );

  assert.match(String(reason), /undeclared/);
  assert.match(String(reason), /FINDING-1/);
});

test("the Mode B contract fixes the fixture.json base union and manifest.json digest rule", () => {
  const design = read("docs/case-design.md");
  const start = design.indexOf("### Intermediate-state fixtures");
  const end = design.indexOf("### Enforcing the single-finding");
  assert.notEqual(start, -1, "intermediate-state fixtures section is missing");
  assert.notEqual(end, -1, "enforcing section is missing");
  const fixtures = design.slice(start, end);

  assert.match(fixtures, /"type": "revision"/);
  assert.match(fixtures, /"type": "case"/);
  assert.match(fixtures, /"type": "snapshot"/);
  assert.match(fixtures, /"digest": "sha256:<hex>"/);
  assert.match(fixtures, /sorted by `path`/);
  assert.match(fixtures, /byte-for-byte/);
});

test("the case template's intermediate fixture follows the contract shapes", () => {
  const fixture = JSON.parse(read("templates/case/intermediate/replace-state/fixture.json")) as {
    base: { type: string };
  };
  assert.match(fixture.base.type, /^(revision|case|snapshot)$/);

  const manifest = JSON.parse(read("templates/case/intermediate/replace-state/manifest.json")) as {
    files: { path: string; sha256: string; mode: string }[];
    digest: string;
  };
  assert.ok(Array.isArray(manifest.files));
  assert.match(manifest.digest, /^sha256:/);
  for (const file of manifest.files) {
    assert.match(file.mode, /^(0644|0755)$/);
  }

  const readme = read("templates/case/intermediate/README.md");
  assert.match(readme, /discriminated union/);
});
