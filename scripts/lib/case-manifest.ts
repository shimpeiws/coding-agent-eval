import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { casesDir } from "./paths.js";

export interface CaseInvariant {
  id: string;
  desc: string;
}

export interface CaseManifest {
  id: string;
  incident: string;
  mode: string;
  status: string;
  workspaceDir: string;
  graderDir: string;
  publicTestCmd: string[];
  graderCmd: string[];
  controls: { positive?: string; negative?: string; alternative?: string; singleDefects?: Record<string, string> };
  invariants: CaseInvariant[];
}

export function listCases(root?: string): string[] {
  const dir = casesDir(root);
  return readdirSync(dir)
    .filter((entry) => statSync(path.join(dir, entry)).isDirectory())
    .sort();
}

export function loadCase(slug: string, root?: string): CaseManifest {
  const file = path.join(casesDir(root), slug, "case.json");
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  return validateCase(parsed, file);
}

export function validateCase(value: unknown, source: string): CaseManifest {
  const fail: (message: string) => never = (message) => {
    throw new Error(`${source}: ${message}`);
  };

  if (typeof value !== "object" || value === null) fail("case manifest must be an object");
  const record = value as Record<string, unknown>;

  const stringField = (name: string): string => {
    const raw = record[name];
    if (typeof raw !== "string" || raw.length === 0) fail(`"${name}" must be a non-empty string`);
    return raw;
  };

  const stringArrayField = (name: string): string[] => {
    const raw = record[name];
    if (!Array.isArray(raw) || raw.length === 0) fail(`"${name}" must be a non-empty string array`);
    for (const entry of raw) {
      if (typeof entry !== "string" || entry.length === 0) fail(`"${name}" must contain non-empty strings`);
    }
    return raw as string[];
  };

  const invariantsRaw = record["invariants"];
  if (!Array.isArray(invariantsRaw)) fail(`"invariants" must be an array`);
  const invariants: CaseInvariant[] = (invariantsRaw as unknown[]).map((entry, index) => {
    if (typeof entry !== "object" || entry === null) fail(`invariants[${index}] must be an object`);
    const item = entry as Record<string, unknown>;
    const id = item["id"];
    const desc = item["desc"];
    if (typeof id !== "string" || id.length === 0) fail(`invariants[${index}].id must be a non-empty string`);
    if (typeof desc !== "string" || desc.length === 0) fail(`invariants[${index}].desc must be a non-empty string`);
    return { id, desc };
  });
  if (invariants.length === 0) fail(`"invariants" must not be empty`);

  const controlsRaw = record["controls"];
  const controls: CaseManifest["controls"] = {};
  if (controlsRaw !== undefined) {
    if (typeof controlsRaw !== "object" || controlsRaw === null) fail(`"controls" must be an object`);
    const controlRecord = controlsRaw as Record<string, unknown>;
    for (const key of ["positive", "negative", "alternative"] as const) {
      const raw = controlRecord[key];
      if (raw !== undefined) {
        if (typeof raw !== "string" || raw.length === 0) fail(`controls.${key} must be a non-empty string`);
        controls[key] = raw;
      }
    }
    const defectsRaw = controlRecord["singleDefects"];
    if (defectsRaw !== undefined) {
      if (typeof defectsRaw !== "object" || defectsRaw === null || Array.isArray(defectsRaw)) {
        fail(`controls.singleDefects must be an object mapping control names to overlay paths`);
      }
      const singleDefects: Record<string, string> = {};
      for (const [name, raw] of Object.entries(defectsRaw as Record<string, unknown>)) {
        if (typeof raw !== "string" || raw.length === 0) fail(`controls.singleDefects.${name} must be a non-empty string`);
        singleDefects[name] = raw;
      }
      controls.singleDefects = singleDefects;
    }
  }

  return {
    id: stringField("id"),
    incident: stringField("incident"),
    mode: stringField("mode"),
    status: stringField("status"),
    workspaceDir: stringField("workspaceDir"),
    graderDir: stringField("graderDir"),
    publicTestCmd: stringArrayField("publicTestCmd"),
    graderCmd: stringArrayField("graderCmd"),
    controls,
    invariants,
  };
}
