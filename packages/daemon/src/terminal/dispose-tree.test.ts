import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, expect, it } from "vitest";
import { resolveTerminalCommand } from "./profiles.ts";
import { clearConsoles, endLeftovers, TerminalRuntime } from "./runtime.ts";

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
      `Get-CimInstance Win32_Process -Filter "Name='conhost.exe' AND ParentProcessId=${process.pid}" | ForEach-Object { $_.ProcessId }`,
    ],
    { encoding: "utf8", timeout: 20_000 },
  )
    .split(/\s+/)
    .filter(Boolean)
    .map(Number);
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
    let left = own;
    for (let waited = 0; left.length > 0 && waited < 30_000; waited += 1000) {
      await sleep(1000);
      left = consoleHosts().filter((pid) => own.includes(pid));
    }
    expect(left).toEqual([]);
  },
  90000,
);

it("leaves the console of an exited terminal that a running one was started beside", () => {
  const left = [
    { since: 1000, until: 1110 },
    { since: 5000, until: 5110 },
  ];
  expect(clearConsoles(left, [{ since: 1100, until: 1210 }])).toEqual([left[1]]);
  expect(clearConsoles(left, [])).toEqual(left);
});

it("waits until a new terminal can no longer start inside the cleanup window", () => {
  // A shell has just exited. PowerShell may still be starting when the next terminal opens.
  const ended = { since: 980, until: 1100 };
  expect(clearConsoles([ended], [], 1060)).toEqual([]);
  expect(clearConsoles([ended], [], 1150)).toEqual([]);
  const neighbor = { since: 1099, until: 1210 };
  expect(clearConsoles([ended], [neighbor], 1151)).toEqual([]);
  expect(clearConsoles([ended], [], 1151)).toEqual([ended]);
});
