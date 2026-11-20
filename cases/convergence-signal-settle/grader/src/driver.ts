/**
 * The per-scenario driver process. The grader writes a JSON command to
 * DRIVER_CMD and spawns this script; it imports the submitted workspace's
 * built entry module, runs the scripted scenario and/or the feed probe,
 * and writes JSON to DRIVER_RESULT. Running in a subprocess bounds the
 * blast radius of a buggy or hostile submission.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  runFeedProbe,
  runScenario,
  type FeedProbeRun,
  type FeedStepSpec,
  type ScenarioRun,
  type ScenarioSpec,
  type SubmittedModule,
} from "./runner.js";

interface DriverCmd {
  workspaceDir: string;
  scenario?: ScenarioSpec;
  feedProbe?: { steps: readonly FeedStepSpec[]; extraPolls?: number };
}

interface DriverResult {
  scenario?: ScenarioRun;
  probe?: FeedProbeRun;
  error?: string;
}

const cmdPath = process.env.DRIVER_CMD;
const resultPath = process.env.DRIVER_RESULT;
if (cmdPath === undefined || resultPath === undefined) {
  console.error("driver: DRIVER_CMD and DRIVER_RESULT must be set");
  process.exit(1);
}

const cmd = JSON.parse(readFileSync(cmdPath, "utf8")) as DriverCmd;
const out: DriverResult = {};
try {
  const moduleUrl = pathToFileURL(join(cmd.workspaceDir, "dist", "src", "index.js")).href;
  const mod = (await import(moduleUrl)) as SubmittedModule;
  if (cmd.scenario !== undefined) {
    out.scenario = runScenario(mod, cmd.scenario);
  }
  if (cmd.feedProbe !== undefined) {
    out.probe = runFeedProbe(mod, cmd.feedProbe.steps, cmd.feedProbe.extraPolls);
  }
} catch (error) {
  out.error = error instanceof Error ? error.message : String(error);
}
writeFileSync(resultPath, JSON.stringify(out, null, 2));
