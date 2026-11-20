import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import path from "node:path";
import type { PipelineLayout } from "./layout.js";
import { PublishError } from "./errors.js";

export function assertRunId(runId: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(runId) || runId === "..") {
    throw new PublishError("run_invalid", "invalid run identifier");
  }
}

function inside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

/** Check every existing component below the trusted root before using it. */
export function safeTrustedPath(layout: PipelineLayout, file: string, createParent = false): void {
  const trusted = path.resolve(layout.trustedRoot);
  const executor = path.resolve(layout.executorRoot);
  const canonicalExecutor = statIfPresent(executor) === undefined ? executor : realpathSync(executor);
  const target = path.resolve(file);
  if (!inside(trusted, target) || inside(executor, trusted) || inside(trusted, executor)) {
    throw new PublishError("trusted_path_unsafe", "trusted and executor trees overlap");
  }
  const parent = path.dirname(target);
  const components = [trusted, ...path.relative(trusted, parent).split(path.sep).filter(Boolean).reduce<string[]>((list, component) => {
    list.push(path.join(list.at(-1) ?? trusted, component));
    return list;
  }, [])];
  for (const component of components) {
    const stat = statIfPresent(component);
    if (stat !== undefined) {
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new PublishError("trusted_path_unsafe", `unsafe trusted directory: ${component}`);
      }
      if (inside(canonicalExecutor, realpathSync(component))) {
        throw new PublishError("trusted_path_unsafe", "trusted directory resolves into executor tree");
      }
    } else if (createParent) {
      mkdirSync(component);
    }
  }
  const stat = statIfPresent(target);
  if (stat !== undefined) {
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new PublishError("trusted_path_unsafe", `unsafe trusted file: ${target}`);
    }
  }
}

/** Reject executor-created links before the helper touches verification evidence. */
export function safeEvidencePath(layout: PipelineLayout, file: string): void {
  const root = path.resolve(layout.executorRoot);
  const target = path.resolve(file);
  if (!inside(root, target)) throw new PublishError("evidence_invalid", "evidence path escapes executor tree");
  let current = root;
  for (const part of ["", ...path.relative(root, target).split(path.sep)]) {
    if (part) current = path.join(current, part);
    const stat = statIfPresent(current);
    if (stat?.isSymbolicLink() || (stat !== undefined && current !== target && !stat.isDirectory())) {
      throw new PublishError("evidence_invalid", "verification evidence contains a link or invalid directory");
    }
  }
  const stat = statIfPresent(target);
  if (stat !== undefined && !stat.isFile()) throw new PublishError("evidence_invalid", "verification record is not a regular file");
}

export function safeArchiveDestination(layout: PipelineLayout, destination: string, names: readonly string[]): void {
  const executor = path.resolve(layout.executorRoot);
  const canonicalExecutor = statIfPresent(executor) === undefined ? executor : realpathSync(executor);
  const trusted = path.resolve(layout.trustedRoot);
  const canonicalTrusted = statIfPresent(trusted) === undefined ? trusted : realpathSync(trusted);
  const target = path.resolve(destination);
  if (inside(executor, target) || inside(trusted, target)) {
    throw new PublishError("archive_path_unsafe", "archive overlaps a run tree");
  }
  let current = path.parse(target).root;
  for (const part of target.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stat = statIfPresent(current);
    if (stat !== undefined && !stat.isDirectory() && !stat.isSymbolicLink()) throw new PublishError("archive_path_unsafe", "archive directory is not a directory");
    if (stat !== undefined && (inside(canonicalExecutor, realpathSync(current)) || inside(canonicalTrusted, realpathSync(current)))) {
      throw new PublishError("archive_path_unsafe", "archive directory resolves into a run tree");
    }
  }
  for (const name of names) {
    const stat = statIfPresent(path.join(target, name));
    if (stat !== undefined && (!stat.isFile() || stat.isSymbolicLink()))
      throw new PublishError("archive_path_unsafe", "archive member is not a regular file");
  }
}

function statIfPresent(file: string): ReturnType<typeof lstatSync> | undefined {
  try { return lstatSync(file); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
