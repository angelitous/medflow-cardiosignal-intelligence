import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(new URL("./mac5_instance_preflight.py", import.meta.url));
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;

function invoke(command, prefix, filePath) {
  return spawnSync(command, [...prefix, SCRIPT_PATH, filePath], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 120_000,
    maxBuffer: MAX_OUTPUT_BYTES,
  });
}

export function runMac5PydicomPreflight(filePath) {
  const configured = process.env.CARDIOSIGNAL_PYTHON;
  const candidates = configured
    ? [{ command: configured, prefix: [] }]
    : process.platform === "win32"
      ? [{ command: "py", prefix: ["-3"] }, { command: "python", prefix: [] }]
      : [{ command: "python3", prefix: [] }, { command: "python", prefix: [] }];

  for (const candidate of candidates) {
    const result = invoke(candidate.command, candidate.prefix, path.resolve(filePath));
    if (result.error?.code === "ENOENT") continue;
    if (result.error) {
      return { status: "FAILED", reason: "INDEPENDENT_PARSER_PROCESS_ERROR" };
    }
    try {
      const parsed = JSON.parse(result.stdout);
      if (parsed.status === "PREFLIGHT_FAILED") {
        return {
          status: "FAILED",
          reason: parsed.error_code + (parsed.error_location ? "_" + parsed.error_location : ""),
        };
      }
      if (result.status !== 0) return { status: "FAILED", reason: "INDEPENDENT_PARSER_PREFLIGHT_FAILED" };
      return { status: "PASS", result: parsed };
    } catch {
      return { status: "FAILED", reason: "INDEPENDENT_PARSER_OUTPUT_INVALID" };
    }
  }
  return { status: "NOT_AVAILABLE", reason: "PYTHON_OR_PYDICOM_UNAVAILABLE" };
}
