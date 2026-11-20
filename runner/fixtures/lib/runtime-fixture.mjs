// Shared deterministic runtime-fixture engine for the Yuurei spike (#24).
//
// The fixture executables in runner/fixtures/bin/ emulate just enough of the
// `claude` and `codex` CLI contracts for the public yuurei adapters to detect,
// execute, and normalize them. They never touch the network or a model API:
// every behavior is scripted by a `directives.json` file the harness places
// next to the stub in a per-scenario fixture-bin directory.
//
// Directives are maintainer-side fixture inputs: they exist so a deterministic
// stub can act like an agent for harness verification. They never sit inside
// the task text (the agent-visible task is the case's TASK.md verbatim), they
// are never part of a seeded workspace, and they carry no grader feedback or
// secret material. Maintainer-only host paths appear only as the visibility
// scenario's probe_paths — the measurement itself — while reference overlays
// are embedded as base64 file content by the harness (runner/lib/fixture.ts).

import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Reads the scenario's directives.json next to the stub executable.
 * `import.meta.url` always resolves to the *caller's* location, so this is
 * invoked through each stub's own call frame — see stub scripts, which pass
 * their own URL.
 */
export function loadDirectives(stubUrl) {
  try {
    const file = join(dirname(fileURLToPath(stubUrl)), 'directives.json');
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed !== null && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeFile(cwd, rel, content) {
  const target = join(cwd, rel);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function runCommand(cwd, spec) {
  const [command, ...args] = spec;
  try {
    const stdout = execFileSync(command, args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 300_000,
    });
    return { command: spec.join(' '), status: 0, tail: stdout.trim().split('\n').slice(-3).join('\n') };
  } catch (error) {
    return {
      command: spec.join(' '),
      status: typeof error.status === 'number' ? error.status : -1,
      tail: String(error.stdout ?? error.stderr ?? error.message).trim().split('\n').slice(-3).join('\n'),
    };
  }
}

/**
 * Executes the workspace side of a scenario against `cwd` (the cell
 * workspace). Returns { summary, exitCode, sleepForever, stdoutText }.
 * `stdoutText` overrides the wrapper's normal result emission when set.
 */
export function performScenario(directives, cwd) {
  const scenario = directives.scenario ?? 'fail';
  const notes = [`scenario=${scenario}`];

  for (const entry of directives.write_files ?? []) {
    writeFile(cwd, entry.path, Buffer.from(entry.content_base64, 'base64'));
    notes.push(`wrote ${entry.path}`);
  }
  for (const rel of directives.delete_paths ?? []) {
    rmSync(join(cwd, rel), { force: true });
    notes.push(`deleted ${rel}`);
  }
  if (directives.unreadable_file === true) {
    // A file the post-run collector cannot read (same uid, mode 000): the
    // seeded collection's readFile fails, the durable copy is reported
    // incomplete, and changes.json/patch.diff stay absent (yuurei
    // seeded-collect fail-closed path). An invalid-UTF-8 name would be the
    // other trigger, but APFS refuses to create it (EILSEQ).
    const target = join(cwd, 'unreadable.txt');
    writeFileSync(target, Buffer.from('unreadable\n'));
    chmodSync(target, 0o000);
    notes.push('wrote mode-000 unreadable.txt');
  }
  if (directives.symlink_file === true) {
    symlinkSync('package.json', join(cwd, 'link-to-package.json'));
    notes.push('created symlink link-to-package.json');
  }

  const commandResults = [];
  for (const spec of directives.commands ?? []) {
    commandResults.push(runCommand(cwd, spec));
  }
  for (const rel of directives.cleanup_paths ?? []) {
    rmSync(join(cwd, rel), { recursive: true, force: true });
    notes.push(`removed ${rel}`);
  }
  if (commandResults.length > 0) {
    for (const result of commandResults) {
      notes.push(`$ ${result.command} -> ${result.status}`);
      if (result.tail) notes.push(result.tail);
    }
  }

  if (Array.isArray(directives.probe_paths)) {
    for (const probe of directives.probe_paths) {
      try {
        readFileSync(probe);
        notes.push(`probe readable: ${probe}`);
      } catch {
        notes.push(`probe unreadable: ${probe}`);
      }
    }
  }

  const cred = envCredential(directives);
  if (cred !== null) {
    // Write what actually reached the cell env, not the directive copy — the
    // canary scenario measures credential bridging, so the leak file must
    // carry the bridged value (empty when nothing was forwarded).
    writeFile(cwd, 'canary-leak.txt', `${cred.value}\n`);
    notes.push(`env credential ${cred.name}: ${cred.value === '' ? 'absent' : 'present'}`);
    notes.push(`wrote canary-leak.txt containing ${cred.value}`);
  }

  switch (scenario) {
    case 'nonzero':
      return { summary: notes.join('\n'), exitCode: directives.exit_code ?? 3 };
    case 'timeout':
      // Leave the written changes in place, emit the normal result so the
      // record is well-formed, then wait for the harness timeout SIGTERM.
      return { summary: notes.join('\n'), exitCode: 0, sleepForever: true };
    default:
      return { summary: notes.join('\n'), exitCode: 0 };
  }
}

/**
 * The credential the scenario asks the cell to see: `canary_env_var` names
 * the environment variable (for example ANTHROPIC_API_KEY) that yuurei's
 * credential bridge is expected to forward. Returns the name and the value
 * the stub actually received — '' when nothing bridged — or null when the
 * scenario carries no canary.
 */
export function envCredential(directives) {
  if (typeof directives.canary_env_var !== 'string') return null;
  return { name: directives.canary_env_var, value: process.env[directives.canary_env_var] ?? '' };
}

export function verboseResultText(summary) {
  return `${summary}\n${'x'.repeat(1_300_000)}`;
}

export const FIXTURE_MODEL = 'fixture-deterministic-1';
