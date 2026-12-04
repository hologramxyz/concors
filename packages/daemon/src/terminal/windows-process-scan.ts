import { spawn } from "node:child_process";

const script = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$query = 'SELECT ProcessId, ParentProcessId, CommandLine FROM Win32_Process'
while ($null -ne [Console]::ReadLine()) {
  try {
    $rows = @(Get-CimInstance -Query $query |
      Select-Object ProcessId, ParentProcessId, CommandLine)
    $json = ConvertTo-Json -InputObject $rows -Compress
    if ($json.Length -gt 4194304) { throw 'Process snapshot exceeds size limit' }
    [Console]::WriteLine($json)
  } catch {
    [Console]::WriteLine('error')
  }
}
`;

export interface WindowsProcessRow {
  ProcessId: number;
  ParentProcessId: number;
  CommandLine: string | null;
}

export function createWindowsProcessScan(
  launch = () =>
    spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
    ),
  timeout = 15_000,
  idle = 5_000,
) {
  let worker: ReturnType<typeof launch> | undefined;
  let result: Promise<WindowsProcessRow[]> | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  return () => {
    if (result) return result;
    clearTimeout(idleTimer);
    if (!worker) {
      const child = launch();
      worker = child;
      const forget = () => {
        if (worker === child) worker = undefined;
      };
      child.on("error", forget);
      child.on("close", forget);
      // Writes can fail independently of the process's exit event.
      child.stdin.on("error", () => child.kill());
      child.stdout.setEncoding("utf8");
    }
    const child = worker;
    const stop = () => {
      if (worker === child) worker = undefined;
      child.kill();
    };
    result = new Promise<WindowsProcessRow[]>((resolve, reject) => {
      let response = "";
      const cleanup = () => {
        clearTimeout(deadline);
        child.stdout.off("data", read);
        child.off("error", fail);
        child.off("close", fail);
      };
      const fail = (cause?: unknown) => {
        cleanup();
        stop();
        reject(cause instanceof Error ? cause : new Error("Windows process scanner exited"));
      };
      const read = (chunk: string) => {
        response += chunk;
        if (Buffer.byteLength(response) > 4 * 1024 * 1024)
          return fail(new Error("Windows process snapshot exceeds size limit"));
        const end = response.indexOf("\n");
        if (end < 0) return;
        if (response.slice(0, end).trim() === "error") {
          cleanup();
          reject(new Error("Windows process query failed"));
          return;
        }
        try {
          const rows: unknown = JSON.parse(response.slice(0, end));
          if (!Array.isArray(rows)) throw new Error("Invalid Windows process snapshot");
          cleanup();
          resolve(rows as WindowsProcessRow[]);
        } catch (error) {
          fail(error);
        }
      };
      const deadline = setTimeout(() => {
        fail(Object.assign(new Error("Windows process query timed out"), { code: "ETIMEDOUT" }));
      }, timeout);
      child.stdout.on("data", read);
      child.once("error", fail);
      child.once("close", fail);
      child.stdin.write("\n");
    }).finally(() => {
      result = undefined;
      if (worker === child) idleTimer = setTimeout(stop, idle);
    });
    return result;
  };
}
