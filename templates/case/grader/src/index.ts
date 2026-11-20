import { writeFileSync } from "node:fs";
import path from "node:path";

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "unknown";
const mode = process.env["EVAL_CASE_MODE"] ?? "unknown";

const result = {
  schema_version: 1,
  case_id: caseId,
  mode,
  outcome: "grader_error",
  invariants: [],
  reasons: ["grader not implemented (case template)"],
};

writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
