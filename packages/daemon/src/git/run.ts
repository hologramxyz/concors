import { spawn } from "node:child_process";
import { gitEnvironment } from "../projects/repositories.ts";

/** Git's own words when it refuses, for the caller to turn into something a person can act on. */
export class GitFailure extends Error {
  readonly stderr: string;
  readonly stdout: string;
  readonly code: number | null;
  constructor(stderr: string, stdout: string, code: number | null, timedOut: boolean) {
    super(timedOut ? "Git took too long and was stopped." : lastLines(stderr || stdout));
    this.stderr = stderr;
    this.stdout = stdout;
    this.code = code;
  }
}

/** The end of Git's output, where it says what went wrong, short enough to show. */
export function lastLines(output: string, length = 600): string {
  const text = output
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line && !/^hint:/.test(line))
    .join("\n")
    .trim();
  return (text.length > length ? "…" + text.slice(-length) : text) || "Git failed.";
}

export interface GitOptions {
  readonly env?: Record<string, string>;
  readonly input?: string;
  readonly timeout?: number;
  /** Output past this is dropped and `truncated` set, rather than failing the command. */
  readonly maxBuffer?: number;
}

/**
 * One Git command in `directory`, never prompting: a question nobody can answer would otherwise
 * hold the request until its timeout.
 */
export function runGit(
  directory: string,
  args: readonly string[],
  options: GitOptions = {},
): Promise<{ stdout: string; truncated: boolean }> {
  const limit = options.maxBuffer ?? 1024 * 1024;
  return new Promise((resolve, reject) => {
    // Its own session where there is one: without a terminal neither Git nor SSH can ask anything,
    // and a hook's children can be stopped together with Git.
    const grouped = process.platform !== "win32";
    const child = spawn("git", ["-C", directory, ...args], {
      windowsHide: true,
      detached: grouped,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...gitEnvironment(),
        GIT_TERMINAL_PROMPT: "0",
        GIT_ASKPASS: "",
        SSH_ASKPASS: "",
        GCM_INTERACTIVE: "never",
        // Messages are matched below, so they must not be translated.
        LC_ALL: "C",
        ...options.env,
      },
    });
    const out: Buffer[] = [];
    let size = 0;
    let truncated = false;
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (grouped && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
      // A hook that outlives Git may still hold these open; the request must end regardless.
      child.stdout.destroy();
      child.stderr.destroy();
    }, options.timeout ?? 10_000);
    child.stdout.on("data", (chunk: Buffer) => {
      if (size + chunk.length > limit) {
        truncated = true;
        chunk = chunk.subarray(0, limit - size);
      }
      size += chunk.length;
      if (chunk.length) out.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < 64 * 1024) stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(out).toString("utf8");
      if (code === 0 && !timedOut) resolve({ stdout, truncated });
      else reject(new GitFailure(stderr, stdout, code, timedOut));
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.input ?? "");
  });
}

/** Trimmed output, or null when the command fails: for questions whose "no" is an exit status. */
export async function tryGit(directory: string, args: readonly string[]): Promise<string | null> {
  try {
    return (await runGit(directory, args)).stdout.trim();
  } catch {
    return null;
  }
}
