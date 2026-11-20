import { spawn } from "node:child_process";

export interface ManagedRunOptions {
  cwd?: string;
  env?: Record<string, string>;
  /**
   * Wall-clock bound for the child. On expiry the whole process group gets
   * SIGTERM, then SIGKILL after `killGraceMs`.
   */
  timeoutMs?: number;
  /**
   * Controller-level cancellation (the CLI wires SIGINT/SIGTERM to an
   * AbortController). Aborting kills the child's process group the same way.
   */
  signal?: AbortSignal;
  /** Grace between SIGTERM and SIGKILL on cancel/timeout (default 3000 ms). */
  killGraceMs?: number;
  /**
   * Cap on captured stdout/stderr, each (default 8 MiB). Excess bytes are
   * dropped — a runaway child must not exhaust controller memory; the on-disk
   * records yuurei retains stay authoritative for the trial.
   */
  maxOutputBytes?: number;
}

export interface ManagedRunResult {
  /** Exit code, or null when the child died on a signal or never exited. */
  status: number | null;
  /** Signal that terminated the child, or null. */
  signal: string | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  durationMs: number;
}

const DEFAULT_GRACE_MS = 3_000;
const DEFAULT_MAX_OUTPUT = 8 * 1024 * 1024;

function killGroup(childPid: number | undefined, sig: NodeJS.Signals): void {
  if (childPid === undefined) return;
  try {
    // Negative pid targets the child's process group (spawn detached:true),
    // so runtimes that spawn grandchildren are terminated with it.
    process.kill(-childPid, sig);
  } catch {
    try {
      process.kill(childPid, sig);
    } catch {
      // Already gone.
    }
  }
}

/**
 * Spawns `command` as the leader of its own process group and resolves with
 * its outcome. Unlike the synchronous `run()` in scripts/lib/exec.ts, this
 * variant supports cancellation and tree termination: an abort or timeout
 * signals the whole group, so an interrupted trial cannot leave an agent
 * running detached.
 */
export function spawnManaged(
  command: string,
  args: readonly string[],
  options: ManagedRunOptions = {},
): Promise<ManagedRunResult> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const maxOut = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const childPid = child.pid;

    const stdoutParts: Buffer[] = [];
    const stderrParts: Buffer[] = [];
    const held = { stdout: 0, stderr: 0 };
    const capture = (which: "stdout" | "stderr", parts: Buffer[]) => (chunk: Buffer): void => {
      const room = maxOut - held[which];
      if (room <= 0) return;
      const slice = chunk.byteLength <= room ? chunk : chunk.subarray(0, room);
      parts.push(slice);
      held[which] += slice.byteLength;
    };
    child.stdout?.on("data", capture("stdout", stdoutParts));
    child.stderr?.on("data", capture("stderr", stderrParts));

    let timedOut = false;
    let aborted = false;
    let settled = false;
    let killTimer: NodeJS.Timeout | undefined;

    const escalate = (): void => {
      killTimer = setTimeout(() => killGroup(childPid, "SIGKILL"), options.killGraceMs ?? DEFAULT_GRACE_MS);
    };

    const timer =
      options.timeoutMs !== undefined
        ? setTimeout(() => {
            timedOut = true;
            killGroup(childPid, "SIGTERM");
            escalate();
          }, options.timeoutMs)
        : undefined;

    const onAbort = (): void => {
      aborted = true;
      killGroup(childPid, "SIGTERM");
      escalate();
    };
    if (options.signal !== undefined) {
      if (options.signal.aborted) onAbort();
      else options.signal.addEventListener("abort", onAbort, { once: true });
    }

    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (killTimer !== undefined) clearTimeout(killTimer);
      options.signal?.removeEventListener("abort", onAbort);
      reject(error);
    });

    child.on("close", (status, signal) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (killTimer !== undefined) clearTimeout(killTimer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve({
        status,
        signal,
        stdout: Buffer.concat(stdoutParts).toString("utf8"),
        stderr: Buffer.concat(stderrParts).toString("utf8"),
        timedOut,
        aborted,
        durationMs: Date.now() - started,
      });
    });
  });
}
