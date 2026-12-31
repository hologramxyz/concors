import { spawn, type ChildProcess } from "node:child_process";

/**
 * Stopping a child together with everything it started. On Windows the agent CLIs are npm `.cmd`
 * shims, which cross-spawn runs through cmd.exe, so the child the daemon holds is cmd.exe and the
 * agent is its child. `child.kill()` there ends cmd.exe alone: the agent keeps running, and since
 * it still holds the stdio pipes it inherited, the child's `close` never comes and whoever waits
 * on it hangs. `taskkill /T` ends the whole tree, by force, which is all Windows offers anyway
 * (every signal Node sends there is TerminateProcess).
 *
 * Elsewhere a child is the CLI itself, so this is exactly `child.kill(signal)`.
 */

/** The command that stops `pid` and its descendants, or undefined where `child.kill` does. */
export function treeKillCommand(
  pid: number | undefined,
  platform: NodeJS.Platform,
): { command: string; args: string[] } | undefined {
  if (platform !== "win32" || pid === undefined) return undefined;
  return { command: "taskkill", args: ["/PID", String(pid), "/T", "/F"] };
}

/**
 * The command that names everything under `pids` on Windows without ending any of it: `taskkill /T`
 * without `/F` refuses console programs, and says which ones it refused.
 */
export function windowsTreesListCommand(pids: number[]): { command: string; args: string[] } {
  return { command: "taskkill", args: [...pids.flatMap((pid) => ["/PID", String(pid)]), "/T"] };
}

/**
 * The pids `windowsTreesListCommand` named. Each refusal names a process and its parent, and the
 * root's parent is whoever started it, so `self` is left out. The wording is translated; "PID" and
 * the numbers are not.
 */
export function listedTree(output: string, self: number): number[] {
  const pids = [...output.matchAll(/\bPID (\d+)/g)].map((match) => Number(match[1]));
  return [...new Set(pids)].filter((pid) => pid > 0 && pid !== self);
}

/** The command that ends each of `pids` and what is under it on Windows, by force. */
export function windowsTreesKillCommand(pids: number[]): { command: string; args: string[] } {
  return {
    command: "taskkill",
    args: [...pids.flatMap((pid) => ["/PID", String(pid)]), "/T", "/F"],
  };
}

type Killable = Pick<ChildProcess, "pid" | "exitCode" | "signalCode" | "kill">;

export function killTree(
  child: Killable,
  signal?: NodeJS.Signals | number,
  platform: NodeJS.Platform = process.platform,
): void {
  // An exited child's pid can already belong to an unrelated process; never taskkill that tree.
  const running = child.exitCode === null && child.signalCode === null;
  const command = running ? treeKillCommand(child.pid, platform) : undefined;
  if (!command) {
    child.kill(signal);
    return;
  }
  const killer = spawn(command.command, command.args, { stdio: "ignore", windowsHide: true });
  // Without taskkill, or refused, at least the direct child goes; once it has exited this is a no-op.
  killer.once("error", () => child.kill(signal));
  killer.once("exit", (code) => {
    if (code !== 0) child.kill(signal);
  });
}

/**
 * The command that ends what `taskkill /T` left behind of the trees under some pids on Windows.
 * `taskkill /T` reads the tree once and then kills it, so a program that cmd.exe was creating at
 * that moment is missed: it is left with no parent, and nothing finds it again. This looks for
 * processes whose parent was one of them, ends them, and looks again for theirs until a look finds none.
 * A pid is reused once its process is gone, so a process only counts as a child when it was
 * created while its parent was alive: between `since`, when the parent was started, and `ended`.
 * PowerShell takes over a second to start, so this is for after the fast kill, not instead of it,
 * and takes every tree at once.
 */
export interface EndedTree {
  pid: number;
  /** When the process was started and when it was ended, in milliseconds since the epoch. */
  since: number;
  ended: number;
}

/**
 * How many trees one look takes. Its script names each of them, and Windows refuses a command
 * line over 32,767 characters, which a few dozen terminals closed together would pass.
 */
export const WINDOWS_ORPHAN_TREES = 40;

export function windowsOrphanEndCommand(trees: EndedTree[]): { command: string; args: string[] } {
  // Windows hands a pid out again, and a table that names one twice does not run at all: the
  // process that had it last is the one whose children can still be there.
  const latest = [...new Map(trees.map((tree) => [tree.pid, tree])).values()];
  const times = (key: "since" | "ended") =>
    latest.map((tree) => `${tree.pid} = $epoch.AddMilliseconds(${tree[key]})`).join("; ");
  // No cmdlets: loading PowerShell's modules takes longer than everything else here.
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$epoch = [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)
$from = @{ ${times("since")} }
$until = @{ ${times("ended")} }
$found = 1
for ($pass = 0; $pass -lt 50 -and $found -gt 0; $pass++) {
  $found = 0
  foreach ($process in ([wmisearcher]"SELECT ProcessId,ParentProcessId,CreationDate FROM Win32_Process").Get()) {
    $id = [int]$process.ProcessId
    $parent = [int]$process.ParentProcessId
    if (-not $from.ContainsKey($parent) -or $from.ContainsKey($id)) { continue }
    $created = [Management.ManagementDateTimeConverter]::ToDateTime($process.CreationDate).ToUniversalTime()
    if ($created -ge $from[$parent] -and $created -le $until[$parent]) {
      try { [Diagnostics.Process]::GetProcessById($id).Kill() } catch {}
      $from[$id] = $created
      $until[$id] = [DateTime]::UtcNow
      $found++
    }
  }
}
`;
  return {
    command: "powershell.exe",
    args: [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ],
  };
}

/** When a terminal's pseudoconsole was created: between these, in milliseconds since the epoch. */
export interface LeftConsole {
  pid: number;
  since: number;
  until: number;
}

/**
 * The command that ends the `conhost.exe` of terminals whose shell has exited, on Windows.
 * node-pty only closes a pseudoconsole while its shell is alive: once the shell has exited by
 * itself it has forgotten the terminal, and the console host stays under `parent`, the process
 * that created the terminal, until that exits. Nothing says which console host was whose, so one
 * is told by when it was created: inside the call that started its terminal, which nothing else
 * in `parent` runs beside.
 */
export function windowsConsoleEndCommand(
  parent: number,
  consoles: LeftConsole[],
): { command: string; args: string[] } {
  const times = (key: "since" | "until") =>
    consoles.map((console) => `$epoch.AddMilliseconds(${console[key]})`).join(", ");
  // A shell can leave a program sharing its console (cmd's start /b). With overlapping
  // windows the host cannot be attributed to one shell, so defer the whole batch if a
  // child survives. If inventory fails, leave it to normal session-host teardown.
  const children = consoles.map(({ pid }) => `ParentProcessId=${pid}`).join(" OR ");
  const script = `
$ErrorActionPreference = 'Stop'
$epoch = [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)
$from = @(${times("since")})
$until = @(${times("until")})
$shells = @(${consoles.map(({ pid }) => pid).join(", ")})
# Windows reuses process ids, so a process older than the terminal is a stranger whose
# dead parent had the shell's id before it. Counting it would keep the console for good.
foreach ($client in ([wmisearcher]"SELECT ParentProcessId,CreationDate FROM Win32_Process WHERE ${children}").Get()) {
  for ($index = 0; $index -lt $shells.Count; $index++) {
    if ($client.ParentProcessId -ne $shells[$index]) { continue }
    if (-not $client.CreationDate -or
        [Management.ManagementDateTimeConverter]::ToDateTime($client.CreationDate).ToUniversalTime() -ge $from[$index]) {
      [Console]::WriteLine('busy'); return
    }
  }
}
Add-Type -Namespace Concors -Name Native -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(int access, bool inherit, int id);
[DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
[DllImport("ntdll.dll")] public static extern int NtQueryInformationProcess(IntPtr process, int kind, ref IntPtr value, int size, IntPtr returned);
'@
# A child can hand its console to a grandchild and exit. Inventory the clients
# in this Windows session before considering any host. Unknown means leave it.
$oldest = ($from | Measure-Object -Minimum).Minimum
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
$used = @{}
foreach ($peer in [Diagnostics.Process]::GetProcesses()) {
  if ($peer.Id -eq 0 -or $peer.SessionId -ne $session) { continue }
  $handle = [Concors.Native]::OpenProcess(0x1000, $false, $peer.Id)
  if ($handle -eq [IntPtr]::Zero) {
    # Without admin rights every desktop session has processes that refuse this (winlogon,
    # csrss, dwm), so stopping here would leave every console for good. One that has gone
    # uses no console, and one older than every terminal here was not started in any of them.
    foreach ($closed in ([wmisearcher]"SELECT CreationDate FROM Win32_Process WHERE ProcessId=$($peer.Id)").Get()) {
      if (-not $closed.CreationDate) { return }
      if ([Management.ManagementDateTimeConverter]::ToDateTime($closed.CreationDate).ToUniversalTime() -ge $oldest) { return }
    }
    continue
  }
  try {
    $console = [IntPtr]::Zero
    # ProcessConsoleHostProcess returns a PID with two low flag bits.
    $status = [Concors.Native]::NtQueryInformationProcess($handle, 49, [ref]$console, [IntPtr]::Size, [IntPtr]::Zero)
    if ($status -ne 0) { return }
    $used[[int]($console.ToInt64() -band -4)] = $true
  } finally { [void][Concors.Native]::CloseHandle($handle) }
}
foreach ($process in ([wmisearcher]"SELECT ProcessId,CreationDate FROM Win32_Process WHERE Name='conhost.exe' AND ParentProcessId=${parent}").Get()) {
  $created = [Management.ManagementDateTimeConverter]::ToDateTime($process.CreationDate).ToUniversalTime()
  for ($index = 0; $index -lt $from.Count; $index++) {
    if ($created -ge $from[$index] -and $created -le $until[$index]) {
      $candidate = $null
      try {
        $candidate = [Diagnostics.Process]::GetProcessById([int]$process.ProcessId)
        # Pin the handle and recheck identity in case the PID was recycled after discovery.
        $null = $candidate.Handle
        if ($used.ContainsKey([int]$process.ProcessId)) { [Console]::WriteLine('busy'); return }
        if ($candidate.ProcessName -eq 'conhost' -and
            [Math]::Abs(($candidate.StartTime.ToUniversalTime() - $created).TotalMilliseconds) -lt 1) {
          $candidate.Kill()
        }
      } catch { return } finally { if ($candidate) { $candidate.Dispose() } }
      break
    }
  }
}
[Console]::WriteLine('done')
`;
  return {
    command: "powershell.exe",
    args: [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ],
  };
}
