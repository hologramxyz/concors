import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import spawn from "cross-spawn";
import { afterEach, expect, it, vi } from "vitest";
import {
  killTree,
  listedTree,
  treeKillCommand,
  windowsConsoleEndCommand,
  windowsOrphanEndCommand,
  WINDOWS_ORPHAN_TREES,
  windowsTreesListCommand,
  windowsTreesKillCommand,
} from "./kill-tree.ts";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.map((p) => rm(p, { recursive: true, force: true })));
  directories.length = 0;
});

it("stops a Windows child's whole tree with taskkill and leaves other systems to kill()", () => {
  expect(treeKillCommand(1234, "win32")).toEqual({
    command: "taskkill",
    args: ["/PID", "1234", "/T", "/F"],
  });
  expect(treeKillCommand(1234, "linux")).toBeUndefined();
  expect(treeKillCommand(1234, "darwin")).toBeUndefined();
  // A child that never started has no tree to look up.
  expect(treeKillCommand(undefined, "win32")).toBeUndefined();
});

it("sends the signal itself outside Windows, and never taskkills an exited child", () => {
  const child = { pid: 1234, exitCode: null, signalCode: null, kill: vi.fn(() => true) };
  killTree(child, "SIGKILL", "linux");
  expect(child.kill).toHaveBeenCalledWith("SIGKILL");
  // On Windows an exited child's pid may be reused; the tree is not looked up, kill() is a no-op.
  const exited = { pid: 1234, exitCode: 0, signalCode: null, kill: vi.fn(() => false) };
  killTree(exited, undefined, "win32");
  expect(exited.kill).toHaveBeenCalledWith(undefined);
});

it.skipIf(process.platform !== "win32")(
  "stops the program a .cmd shim started, so the child's close arrives",
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "concors-kill-tree-"));
    directories.push(directory);
    const script = join(directory, "agent.cjs");
    const pidFile = join(directory, "agent.pid");
    await writeFile(
      script,
      `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
setInterval(() => {}, 1000);`,
    );
    const shim = join(directory, "agent.cmd");
    await writeFile(shim, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
    const child = spawn(shim, [], { stdio: "pipe", windowsHide: true });
    const closed = new Promise((resolve) => child.once("close", resolve));
    let agent = 0;
    await expect
      .poll(async () => (agent = Number(await readFile(pidFile, "utf8").catch(() => "0"))))
      .toBeGreaterThan(0);
    // The child is cmd.exe; the agent is its child and holds the same stdio pipes.
    expect(agent).not.toBe(child.pid);

    killTree(child);

    await closed;
    expect(() => process.kill(agent, 0)).toThrow();
  },
);

it("ends what a Windows tree kill missed with a script that only takes processes created while their parent was alive", () => {
  const { command, args } = windowsOrphanEndCommand([
    { pid: 4321, since: 1000, ended: 2000 },
    { pid: 8765, since: 3000, ended: 4000 },
  ]);
  expect(command).toBe("powershell.exe");
  const script = Buffer.from(args.at(-1) ?? "", "base64").toString("utf16le");
  expect(script).toContain(
    "$from = @{ 4321 = $epoch.AddMilliseconds(1000); 8765 = $epoch.AddMilliseconds(3000) }",
  );
  expect(script).toContain(
    "$until = @{ 4321 = $epoch.AddMilliseconds(2000); 8765 = $epoch.AddMilliseconds(4000) }",
  );
  // A reused pid's children are not taken for the ended process's.
  expect(script).toContain("$created -ge $from[$parent] -and $created -le $until[$parent]");
});

it("names a pid that two ended trees had only once, as the later of them", () => {
  const { args } = windowsOrphanEndCommand([
    { pid: 4321, since: 1000, ended: 2000 },
    { pid: 4321, since: 5000, ended: 6000 },
  ]);
  const script = Buffer.from(args.at(-1) ?? "", "base64").toString("utf16le");
  expect(script).toContain("$from = @{ 4321 = $epoch.AddMilliseconds(5000) }");
  expect(script).toContain("$until = @{ 4321 = $epoch.AddMilliseconds(6000) }");
});

it("reads a Windows tree without ending it, then ends every process it read", () => {
  expect(windowsTreesListCommand([5980, 7312])).toEqual({
    command: "taskkill",
    args: ["/PID", "5980", "/PID", "7312", "/T"],
  });
  const refused = [
    "ERROR: The process with PID 2176 (child process of PID 5328) could not be terminated.",
    "Reason: This process can only be terminated forcefully (with /F option).",
    "ERROR: The process with PID 5328 (child process of PID 5980) could not be terminated.",
    "Reason: One or more child processes of this process were still running.",
    "ERROR: The process with PID 5980 (child process of PID 3796) could not be terminated.",
    "Reason: One or more child processes of this process were still running.",
  ].join("\r\n");
  // 3796 started the shell: it is the daemon itself, and must never be ended.
  expect(listedTree(refused, 3796)).toEqual([2176, 5328, 5980]);
  expect(listedTree('ERROR: The process "5980" not found.', 3796)).toEqual([]);
  expect(windowsTreesKillCommand([5980, 2176, 5328])).toEqual({
    command: "taskkill",
    args: ["/PID", "5980", "/PID", "2176", "/PID", "5328", "/T", "/F"],
  });
});

it("keeps one look's command line inside what Windows accepts", () => {
  const trees = Array.from({ length: WINDOWS_ORPHAN_TREES }, (_, index) => ({
    pid: 4_194_000 + index,
    since: 1_798_424_517_000,
    ended: 1_798_424_527_000,
  }));
  const { command, args } = windowsOrphanEndCommand(trees);
  // Half of the 32,767 characters, as the look that outlives the daemon is wrapped in another command.
  expect([command, ...args].join(" ").length).toBeLessThan(16_000);
});

it("ends the console hosts of exited Windows terminals by when they were created under the daemon", () => {
  const { command, args } = windowsConsoleEndCommand(4321, [
    { pid: 1000, since: 1000, until: 1040 },
    { pid: 3000, since: 3000, until: 3025 },
  ]);
  expect(command).toBe("powershell.exe");
  const script = Buffer.from(args.at(-1) ?? "", "base64").toString("utf16le");
  expect(script).toContain("WHERE ParentProcessId=1000 OR ParentProcessId=3000");
  expect(script.indexOf("[Console]::WriteLine('busy')")).toBeLessThan(
    script.indexOf("$candidate.Kill()"),
  );
  // A process older than the terminal only has the shell's reused id as its parent.
  expect(script).toContain("$shells = @(1000, 3000)");
  expect(script).toContain("if ($client.ParentProcessId -ne $shells[$index]) { continue }");
  expect(script).toContain(
    "ToDateTime($client.CreationDate).ToUniversalTime() -ge $from[$index]) {",
  );
  expect(script).toContain("$candidate.StartTime.ToUniversalTime()");
  expect(script).toContain("WHERE Name='conhost.exe' AND ParentProcessId=4321");
  expect(script).toContain("$from = @($epoch.AddMilliseconds(1000), $epoch.AddMilliseconds(3000))");
  expect(script).toContain(
    "$until = @($epoch.AddMilliseconds(1040), $epoch.AddMilliseconds(3025))",
  );
});

it("requires a complete Windows console inventory and a fresh handle before ending a host", () => {
  const { args } = windowsConsoleEndCommand(4321, [{ pid: 1000, since: 1000, until: 1040 }]);
  const script = Buffer.from(args.at(-1) ?? "", "base64").toString("utf16le");
  const stop = script.indexOf("$candidate.Kill()");
  expect(stop).toBeGreaterThan(0);
  expect(script.indexOf("[Console]::WriteLine('done')")).toBeGreaterThan(stop);
  const checks = script.slice(0, stop);
  expect(checks).toContain("$ErrorActionPreference = 'Stop'");
  // A process that cannot be opened only passes if it has gone or is older than every terminal.
  const refused = checks.slice(
    checks.indexOf("if ($handle -eq [IntPtr]::Zero) {"),
    checks.indexOf("$console = [IntPtr]::Zero"),
  );
  expect(checks).toContain("$oldest = ($from | Measure-Object -Minimum).Minimum");
  expect(refused).toContain("if (-not $closed.CreationDate) { return }");
  expect(refused).toContain(".ToUniversalTime() -ge $oldest) { return }");
  expect(refused.indexOf("-ge $oldest) { return }")).toBeLessThan(refused.indexOf("continue"));
  expect(checks).toContain("if ($status -ne 0) { return }");
  expect(checks).toContain("finally { [void][Concors.Native]::CloseHandle($handle)");
  expect(checks).toContain(
    "if ($used.ContainsKey([int]$process.ProcessId)) { [Console]::WriteLine('busy'); return }",
  );
  expect(checks).toContain("$null = $candidate.Handle");
});
