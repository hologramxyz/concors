import { spawn } from "node:child_process";
import { expect, it, vi } from "vitest";
import { readTerminalProcesses } from "./agent-process.ts";
import { createWindowsProcessScan } from "./windows-process-scan.ts";

const launchWorker = (code: string) =>
  spawn(
    process.execPath,
    [
      "-e",
      `const { createInterface } = require("node:readline");
       createInterface({ input: process.stdin }).on("line", () => { ${code} });`,
    ],
    { stdio: ["pipe", "pipe", "ignore"] },
  );

it("reuses a worker for fresh process snapshots and treats query errors as errors", async () => {
  const launch = vi.fn(() =>
    launchWorker(`
      const scan = (global.scan = (global.scan ?? 0) + 1);
      console.log(scan === 1 ? 'error' : scan === 2 ? '[]' :
        JSON.stringify([{ ProcessId: scan, ParentProcessId: 1, CommandLine: 'codex' }]));
    `),
  );
  const scan = createWindowsProcessScan(launch, 3000, 50);
  await expect(scan()).rejects.toThrow("Windows process query failed");
  await expect(scan()).resolves.toEqual([]);
  await expect(scan()).resolves.toEqual([
    { ProcessId: 3, ParentProcessId: 1, CommandLine: "codex" },
  ]);
  expect(launch).toHaveBeenCalledTimes(1);
});

it("kills a hung worker and starts another worker on the next request", async () => {
  const launch = vi
    .fn(() => launchWorker("console.log('[]');"))
    .mockImplementationOnce(() => launchWorker(""));
  const scan = createWindowsProcessScan(launch, 1000, 50);
  await expect(scan()).rejects.toMatchObject({ code: "ETIMEDOUT" });
  expect(launch.mock.results[0]?.value.killed).toBe(true);
  await expect(scan()).resolves.toEqual([]);
  expect(launch).toHaveBeenCalledTimes(2);
});

it.runIf(process.platform === "win32")(
  "reports the cold and warm Windows process snapshot times",
  async () => {
    const durations: number[] = [];
    try {
      for (let index = 0; index < 3; index++) {
        const started = performance.now();
        try {
          const rows = await readTerminalProcesses();
          expect(rows.find(({ pid }) => pid === process.pid)?.command).toContain("node");
        } finally {
          durations.push(Math.round(performance.now() - started));
        }
      }
    } finally {
      console.warn("Windows process scan durations (ms), cold then warm:", durations);
    }
  },
);
