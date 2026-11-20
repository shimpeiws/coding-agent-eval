import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "./lib/cli.js";
import { repoRoot } from "./lib/paths.js";
import { scanSubmission } from "./lib/submission-scan.js";
import { sha256Hex, validateSubmissionPackage } from "./lib/submission-pack.js";
import { entriesFromDir, readZip, writeZip, treeBytes } from "./lib/zip.js";

const ZIP_LIMIT = 50 * 1024 * 1024;

/**
 * Builds the deterministic submission ZIP from the `submission/` tree after
 * enforcing the same integrity checks as `check:submission` — the sharing
 * scan plus full package validation (manifest, pinned digests, evidence
 * checksums, packaged tools, task/ isolation). The archive is then verified
 * by re-inflating every entry and comparing content hashes against the
 * source tree.
 */
function main(argv: readonly string[]): number {
  const args = parseArgs(argv, []);
  const root = repoRoot();
  const submissionDir = path.resolve(args.options.get("dir") ?? path.join(root, "submission"));
  const out = path.resolve(args.options.get("out") ?? path.join(root, "out", "submission.zip"));

  const scan = scanSubmission(submissionDir);
  if (scan.findings.length > 0) {
    for (const finding of scan.findings) process.stderr.write(`${finding.path}: ${finding.reason}\n`);
    process.stderr.write("pack: sharing check failed — fix findings before packaging\n");
    return 1;
  }

  const validation = validateSubmissionPackage(submissionDir);
  if (validation.problems.length > 0) {
    for (const problem of validation.problems) process.stderr.write(`pack: ${problem}\n`);
    process.stderr.write("pack: package validation failed — fix the staged tree or re-run stage:submission before packaging\n");
    return 1;
  }

  const entries = entriesFromDir(submissionDir);
  const archive = writeZip(entries);
  if (archive.length > ZIP_LIMIT) {
    process.stderr.write(`pack: archive is ${archive.length} bytes, over the 50 MB limit\n`);
    return 1;
  }

  // Verify: inflate every entry and compare content hashes to the source tree.
  const parsed = readZip(archive);
  const problems: string[] = [];
  const zipped = new Map(parsed.entries.map((e) => [e.name, e]));
  for (const entry of entries) {
    const zippedEntry = zipped.get(entry.name);
    if (zippedEntry === undefined) {
      problems.push(`${entry.name}: missing from archive`);
      continue;
    }
    if (!zippedEntry.data.equals(entry.data)) problems.push(`${entry.name}: content differs in archive`);
    zipped.delete(entry.name);
  }
  for (const name of zipped.keys()) problems.push(`${name}: unexpected entry in archive`);
  if (problems.length > 0) {
    for (const problem of problems) process.stderr.write(`${problem}\n`);
    return 1;
  }

  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, archive);
  const digest = sha256Hex(archive);
  process.stdout.write(`pack: wrote ${out}\n`);
  process.stdout.write(`pack: ${entries.length} files, tree ${treeBytes(submissionDir)} bytes, archive ${archive.length} bytes (limit ${ZIP_LIMIT})\n`);
  process.stdout.write(`pack: archive sha256 ${digest}\n`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
