import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, expect, it } from "vitest";
import { resolveTerminalCommand } from "./profiles.ts";
import { WINDOWS_ORPHAN_TREES, windowsConsoleEndCommand } from "../host/kill-tree.ts";
import {
  clearConsoles,
  consoleBatches,
  consoleRetry,
  consoleStatus,
  endLeftovers,
  TerminalRuntime,
} from "./runtime.ts";

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** What a failure needs to say why the program was missed: what it is, its parent and when it was created. */
function describe(pid: number): string {
  try {
    return execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" | ForEach-Object { "$($_.Name) [$($_.CommandLine)] parent $($_.ParentProcessId) created $(([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds())" }`,
      ],
      { encoding: "utf8", timeout: 20_000 },
    ).trim();
  } catch (error) {
    return String(error);
  }
}

// An agent CLI on Windows is a `.cmd` shim, so the terminal runs cmd.exe, which runs the program.
// Stopping the daemon while cmd.exe was still launching it used to leave the program running in
// the project folder. The delays cover the launch from before the program exists to after.
it.skipIf(process.platform !== "win32")(
  "leaves nothing running when a terminal is disposed while its .cmd shim is starting a program",
  async () => {
    const dispose = async (delay: number) => {
      const directory = mkdtempSync(join(tmpdir(), "concors-dispose-tree-"));
      directories.push(directory);
      const script = join(directory, "agent.cjs");
      const beatFile = join(directory, "agent.beat");
      // The program says it is running by writing again and again. Its process id alone would not
      // show that: Windows hands the id of a program that has ended to the next one that starts.
      writeFileSync(
        script,
        `let beat = 0;
const write = () => require("node:fs").writeFileSync(${JSON.stringify(beatFile)}, process.pid + " " + beat++);
write();
setInterval(write, 50);`,
      );
      const shim = join(directory, "agent.cmd");
      writeFileSync(shim, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
      const runtime = new TerminalRuntime(
        {
          id: randomUUID(),
          projectId: randomUUID(),
          profile: "shell",
          directory,
          status: "starting",
          exitCode: null,
          error: null,
          startedAt: new Date().toISOString(),
          cols: 80,
          rows: 24,
        },
        resolveTerminalCommand(shim, []),
        () => undefined,
      );
      await sleep(delay);
      const tree = await runtime.dispose();
      await endLeftovers(tree);
      // Long enough for a program that outlived the terminal to have started and said so.
      await sleep(1500);
      const beat = () => (existsSync(beatFile) ? readFileSync(beatFile, "utf8") : "");
      const before = beat();
      await sleep(500);
      const after = beat();
      const running = after !== before;
      const pid = Number(after.split(" ")[0]);
      const why = running
        ? `program ${pid} still running, disposed after ${delay}ms: ${describe(pid)}; ended ${JSON.stringify(tree)}`
        : "";
      if (running) process.kill(pid);
      expect(why).toBe("");
    };
    // Together, so the test takes as long as its slowest close rather than all of them in a row.
    const closes = await Promise.allSettled([0, 40, 100, 200, 500].map(dispose));
    expect(closes.flatMap((close) => (close.status === "rejected" ? [close.reason] : []))).toEqual(
      [],
    );
  },
  60000,
);

/** The console hosts under this process. */
function consoleHosts(): number[] {
  return execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Get-CimInstance Win32_Process -ErrorAction Stop -Filter "Name='conhost.exe' AND ParentProcessId=${process.pid}" | ForEach-Object { $_.ProcessId }`,
    ],
    { encoding: "utf8", timeout: 20_000 },
  )
    .split(/\s+/)
    .filter(Boolean)
    .map(Number);
}

// Starting a PowerShell on every poll adds short-lived processes to the inventory
// that cleanup is trying to read. A peer exiting mid-scan makes that scan inconclusive.
// Signal zero only checks existence. Never treat a denied lookup as an exit.
function stillRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw error;
  }
}

// A PID is only a hint for when to stop waiting. Windows may already have given it
// to a different process. Always assert against this worker's actual console hosts.
async function expectConsoleExit(own: number[], timeout: number) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline && own.some(stillRunning)) await sleep(1000);
  const left = consoleHosts().filter((pid) => own.includes(pid));
  expect(left, `Console hosts left under worker ${process.pid}`).toEqual([]);
}

// node-pty only closes a terminal's console while its shell is alive, so one whose shell exited by
// itself used to keep its conhost.exe until the daemon ended.
it.skipIf(process.platform !== "win32")(
  "leaves no console host when a terminal's shell exits by itself",
  async () => {
    const directory = mkdtempSync(join(tmpdir(), "concors-natural-exit-"));
    directories.push(directory);
    const before = consoleHosts();
    const runtime = new TerminalRuntime(
      {
        id: randomUUID(),
        projectId: randomUUID(),
        profile: "shell",
        directory,
        status: "starting",
        exitCode: null,
        error: null,
        startedAt: new Date().toISOString(),
        cols: 80,
        rows: 24,
      },
      resolveTerminalCommand("cmd.exe", ["/c", "echo done"]),
      () => undefined,
    );
    const own = consoleHosts().filter((pid) => !before.includes(pid));
    expect(own).toHaveLength(1);
    for (let waited = 0; runtime.info.status === "running" && waited < 15_000; waited += 100)
      await sleep(100);
    expect(runtime.info.status).toBe("exited");
    await expectConsoleExit(own, 30_000);
  },
  90000,
);

it("leaves the console of an exited terminal that a running one was started beside", () => {
  const left = [
    { pid: 1000, since: 1000, until: 1110 },
    { pid: 5000, since: 5000, until: 5110 },
  ];
  expect(clearConsoles(left, [{ pid: 1100, since: 1100, until: 1210 }])).toEqual([left[1]]);
  expect(clearConsoles(left, [])).toEqual(left);
});

it("waits until a new terminal can no longer start inside the cleanup window", () => {
  // A shell has just exited. PowerShell may still be starting when the next terminal opens.
  const ended = { pid: 980, since: 980, until: 1100 };
  expect(clearConsoles([ended], [], 1060)).toEqual([]);
  expect(clearConsoles([ended], [], 1150)).toEqual([]);
  const neighbor = { pid: 1099, since: 1099, until: 1210 };
  expect(clearConsoles([ended], [neighbor], 1151)).toEqual([]);
  expect(clearConsoles([ended], [], 1151)).toEqual([ended]);
});

// A job started with start /b inherits the console, even after cmd.exe itself exits.
it.skipIf(process.platform !== "win32")(
  "keeps a background job's console until the job finishes",
  async () => {
    const directory = mkdtempSync(join(tmpdir(), "concors-console-job-"));
    directories.push(directory);
    const marker = join(directory, "running");
    const stop = join(directory, "stop");
    writeFileSync(
      join(directory, "job.cjs"),
      `const fs = require("node:fs");
fs.writeFileSync("running", String(process.pid));
const until = Date.now() + 45000;
setInterval(() => {
  if (fs.existsSync("stop") || Date.now() > until) process.exit();
}, 100);`,
    );
    const script = join(directory, "launch.cmd");
    writeFileSync(script, `@echo off\r\nstart "" /b "${process.execPath}" job.cjs\r\n`);
    const before = consoleHosts();
    const runtime = new TerminalRuntime(
      {
        id: randomUUID(),
        projectId: randomUUID(),
        profile: "shell",
        directory,
        status: "starting",
        exitCode: null,
        error: null,
        startedAt: new Date().toISOString(),
        cols: 80,
        rows: 24,
      },
      resolveTerminalCommand(script, []),
      () => undefined,
    );
    const own = consoleHosts().filter((pid) => !before.includes(pid));
    try {
      expect(own).toHaveLength(1);
      await expect.poll(() => existsSync(marker) && !!readFileSync(marker, "utf8")).toBe(true);
      const job = Number(readFileSync(marker, "utf8"));
      await expect.poll(() => runtime.info.status, { timeout: 15_000 }).toBe("exited");
      // Give the initial cleanup pass time to reach the console.
      await sleep(5_000);
      expect(stillRunning(job)).toBe(true);
      expect(consoleHosts()).toContain(own[0]);
    } finally {
      writeFileSync(stop, "");
    }
    await expectConsoleExit(own, 50_000);
  },
  120_000,
);

it("keeps overlapping consoles together inside the Windows command line limit", () => {
  const separate = Array.from({ length: WINDOWS_ORPHAN_TREES - 1 }, (_, i) => ({
    pid: 10000 + i,
    since: 1798519000000 + i * 1000,
    until: 1798519000500 + i * 1000,
  }));
  const pair = [
    { pid: 70, since: 1800000000000, until: 1800000000110 },
    { pid: 71, since: 1800000000100, until: 1800000000210 },
  ];
  expect(consoleBatches([...separate, ...pair])).toEqual([separate, pair]);
  const { command, args } = windowsConsoleEndCommand(1234, [...separate, pair[0]!]);
  expect([command, ...args].join(" ").length).toBeLessThan(32_767);
  expect(consoleBatches(Array.from({ length: WINDOWS_ORPHAN_TREES + 1 }, () => pair[0]!))).toEqual(
    [],
  );
});

it("rechecks an incomplete Windows inventory only twice and stops on a confirmed result", () => {
  expect(consoleRetry("done\r\n", 5000, 2)).toBeNull();
  const first = consoleRetry("", 5000, 2);
  expect(first).toEqual({ delay: 2000, next: 5000, retries: 1 });
  const second = consoleRetry("Access denied", first!.next, first!.retries);
  expect(second).toEqual({ delay: 2000, next: 5000, retries: 0 });
  expect(consoleRetry("", second!.next, second!.retries)).toBeNull();
  expect(consoleRetry("busy\n", 5000, 0)).toEqual({ delay: 5000, next: 10000, retries: 0 });
});

// Exercise the same separate pipes as the real cleanup command on every platform.
function probe(stdout: string, stderr: string, code = 0) {
  return consoleStatus({
    command: process.execPath,
    args: [
      "-e",
      "console.log(process.argv[1]); console.error(process.argv[2]); process.exitCode = Number(process.argv[3]);",
      stdout,
      stderr,
      String(code),
    ],
  });
}

it("keeps checking a busy console when PowerShell also writes progress to stderr", async () => {
  const progress = "#< CLIXML\r\n<Objs>progress</Objs>";
  const busy = await probe("busy", progress);
  expect(consoleRetry(busy, 5000, 0)).toEqual({ delay: 5000, next: 10000, retries: 0 });
  expect(consoleRetry(await probe("done", progress), 5000, 2)).toBeNull();
});

it("treats a failed probe or a status on stderr alone as an incomplete inventory", async () => {
  const retry = { delay: 2000, next: 5000, retries: 1 };
  expect(consoleRetry(await probe("done", "", 1), 5000, 2)).toEqual(retry);
  expect(consoleRetry(await probe("", "busy"), 5000, 2)).toEqual(retry);
});
