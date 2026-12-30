import { oscDirectory } from "./working-directory.ts";
import { terminalEnvironment } from "./environment.ts";
import { terminalAgentActivity } from "./agent-activity.ts";
import * as pty from "@lydell/node-pty";
import headless from "@xterm/headless";
import serialize from "@xterm/addon-serialize";
import type { TerminalEvent, TerminalInfo } from "@concors/protocol";
import { TerminalOutputCoalescer } from "./output-coalescer.ts";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import {
  listedTree,
  windowsConsoleEndCommand,
  windowsOrphanEndCommand,
  WINDOWS_ORPHAN_TREES,
  windowsTreesListCommand,
  windowsTreesKillCommand,
  type EndedTree,
  type LeftConsole,
} from "../host/kill-tree.ts";

export interface TerminalViewer {
  id: string;
  send: (event: TerminalEvent) => void;
  active: () => boolean;
}

/** PTY + emulator survive client detach. Snapshots are serialized screen state, not ANSI tails. */
/** How long a stopped terminal gets to exit on the hang-up before it is killed. */
const STOP_GRACE_MS = 2000;
const STOP_FORCE_MS = 3000;
/**
 * How long closing waits for a just-started Windows terminal's first output. It comes within this
 * unless the machine is busy, and on a busy machine the shell is ended as it is instead (see
 * `#endTrees`).
 */
const STARTING_MS = 500;
/**
 * How long a stop waits for a just-started Windows terminal's first output, without which closing
 * it leaves its console host behind until the daemon ends. Whoever asked for the stop gives up
 * after ten seconds, so a machine too busy to get there in this time keeps the console host.
 */
const FIRST_OUTPUT_MS = 3000;
const TREE_KILL_MS = 2000;
/** PowerShell is slow to start on a busy machine; past this the look for leftovers is given up. */
const LEFTOVERS_MS = 20_000;

/** taskkill can name processes on either stream even when it refuses to end them. */
function runTaskkill(
  command: { command: string; args: string[] },
  timeout: number,
): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      command.command,
      command.args,
      { windowsHide: true, timeout },
      (_error, stdout, stderr) => resolve(`${stdout}\n${stderr}`),
    );
  });
}

/**
 * One look for the programs Windows shells were creating at the moment their trees were killed,
 * which the tree kill misses (see `windowsOrphanEndCommand`). Resolves when it is over, or after
 * `wait`.
 *
 * `outliving` the daemon is for its close, which may have no time left to wait: the look is then
 * detached and never killed, and goes on after the daemon has exited rather than leaving the
 * program it was looking for. A detached process has no console, and PowerShell without one exits
 * without running its script, so it is given a headless one of its own, which costs a core for as
 * long as the look takes. A look the daemon stays for does without.
 */
function look(
  { command, args }: { command: string; args: string[] },
  wait: number,
  outliving: boolean,
): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      if (outliving) child?.unref();
      else child?.kill();
      resolve();
    };
    const timer = setTimeout(done, wait);
    let child: ReturnType<typeof spawn> | undefined;
    try {
      child = outliving
        ? spawn("conhost.exe", ["--headless", command, ...args], {
            stdio: "ignore",
            windowsHide: true,
            detached: true,
          })
        : spawn(command, args, { stdio: "ignore", windowsHide: true });
      child.once("error", done);
      child.once("exit", done);
    } catch {
      // A look that cannot be started must not keep a stop or the daemon's close from finishing.
      done();
    }
  });
}

/** As many looks as it takes to name every tree (see `WINDOWS_ORPHAN_TREES`), together. */
function looks(trees: EndedTree[], wait: number, outliving: boolean): Promise<void> {
  const parts: Promise<void>[] = [];
  for (let from = 0; from < trees.length; from += WINDOWS_ORPHAN_TREES)
    parts.push(
      look(
        windowsOrphanEndCommand(trees.slice(from, from + WINDOWS_ORPHAN_TREES)),
        wait,
        outliving,
      ),
    );
  return Promise.all(parts).then(() => undefined);
}

/** What was ended and not looked under yet, and what the look now running is looking under. */
const waiting: EndedTree[] = [];
let looking: EndedTree[] = [];
let turn: Promise<void> = Promise.resolve();

/**
 * Looks for what was left under `trees`, one look at a time: a look is a PowerShell that takes
 * seconds of processor time, and eight terminals stopped together used to start eight of them at
 * once. Whatever is ended while a look runs is taken together by the next one. Resolves when the
 * look that took `trees` is over, or after `wait`.
 */
export function endLeftovers(trees: EndedTree[], wait = LEFTOVERS_MS): Promise<void> {
  if (trees.length === 0) return Promise.resolve();
  waiting.push(...trees);
  turn = turn.then(async () => {
    // Empty when an earlier turn took these along.
    if (waiting.length === 0) return;
    looking = waiting.splice(0);
    await looks(looking, LEFTOVERS_MS, false);
    looking = [];
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    turn,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, wait);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * The daemon's last look, under `trees` and everything a stop ended that has not been looked
 * under to the end: those looks end with the daemon. Out of time, it is only started.
 */
export function endLeftoversOutliving(trees: EndedTree[], wait: number): Promise<void> {
  const all = [...looking, ...waiting.splice(0), ...trees];
  if (all.length === 0) return Promise.resolve();
  return looks(all, wait, true);
}

/**
 * How far a console host's creation time is looked for around the call that started its terminal.
 * The two are read from clocks that differ: the host's ran up to 12ms past the call on Windows 11.
 */
const CONSOLE_MARGIN_MS = 50;

/** The consoles of running terminals, and those whose shell has exited that are not ended yet. */
const liveConsoles = new Set<LeftConsole>();
const leftConsoles = new Set<LeftConsole>();

/**
 * The consoles that can be ended: those no running terminal was started close enough to for its
 * console host to be taken for theirs. The others wait for those terminals to exit.
 */
export function clearConsoles(
  left: Iterable<LeftConsole>,
  live: Iterable<LeftConsole>,
  now = Date.now(),
) {
  const running = [...live];
  return [...left].filter(
    (console) =>
      // PowerShell runs later. Even the next terminal to start must be outside this window.
      console.until < now - CONSOLE_MARGIN_MS &&
      running.every((other) => other.since > console.until || other.until < console.since),
  );
}

/**
 * Ends the console host a Windows terminal left when its shell exited (see
 * `windowsConsoleEndCommand`), in the same line as the looks for leftovers, and with every other
 * console left by then.
 */
function endLeftConsoles(): void {
  if (leftConsoles.size === 0) return;
  turn = turn.then(async () => {
    if (leftConsoles.size === 0) return;
    // Each exit queues its own check, so terminals exiting during this wait also get a turn.
    // Wait for both margins, then check against the current live set, not a stale snapshot.
    let latest = 0;
    for (const item of leftConsoles) latest = Math.max(latest, item.until);
    const wait = latest + CONSOLE_MARGIN_MS + 1 - Date.now();
    if (wait > 0) await sleep(Math.min(wait, 2 * CONSOLE_MARGIN_MS + 1));
    const clear = clearConsoles(leftConsoles, liveConsoles);
    if (clear.length === 0) return;
    for (const console of clear) leftConsoles.delete(console);
    for (const batch of consoleBatches(clear)) await reclaim(batch);
  });
}

// Keep an overlapping group together: the child check must cover every potential owner.
// Leave an unusually large, inseparable group to host shutdown rather than guessing.
export function consoleBatches(clear: LeftConsole[]): LeftConsole[][] {
  const batches: LeftConsole[][] = [];
  const add = (group: LeftConsole[]) => {
    if (!group.length || group.length > WINDOWS_ORPHAN_TREES) return;
    const last = batches.at(-1);
    if (last && last.length + group.length <= WINDOWS_ORPHAN_TREES) last.push(...group);
    else batches.push(group);
  };
  let group: LeftConsole[] = [];
  let until = 0;
  for (const item of [...clear].sort((a, b) => a.since - b.since)) {
    if (item.since > until && group.length) {
      add(group);
      group = [];
    }
    group.push(item);
    until = Math.max(until, item.until);
  }
  add(group);
  return batches;
}

const exec = promisify(execFile);

// PowerShell may write progress to stderr even on success. Only a completed probe's
// stdout reports console ownership. A failure or timeout leaves it unknown.
export async function consoleStatus({
  command,
  args,
}: ReturnType<typeof windowsConsoleEndCommand>) {
  try {
    const { stdout } = await exec(command, args, { windowsHide: true, timeout: LEFTOVERS_MS });
    return stdout;
  } catch {
    return "";
  }
}

// A peer can disappear between enumeration and opening its handle. A fresh
// inventory may succeed, but a permanently denied lookup must not keep polling.
export function consoleRetry(output: string, delay: number, retries: number) {
  if (output.trim() === "done") return null;
  if (output.trim() === "busy") return { delay, next: Math.min(delay * 2, 120_000), retries };
  if (!retries) return null;
  return { delay: 2_000, next: delay, retries: retries - 1 };
}

// A job can outlive its shell. Wait outside the cleanup queue and recheck
// ownership on every attempt, including after an incomplete inventory.
async function reclaim(batch: LeftConsole[], delay = 5_000, retries = 2): Promise<void> {
  const output = await consoleStatus(windowsConsoleEndCommand(process.pid, batch));
  const retry = consoleRetry(output, delay, retries);
  if (!retry) return;
  setTimeout(() => {
    turn = turn.then(() => reclaim(batch, retry.next, retry.retries));
  }, retry.delay).unref();
}

export class TerminalRuntime {
  info: TerminalInfo;
  readonly #pty: pty.IPty;
  readonly #screen: headless.Terminal;
  readonly #serializer: serialize.SerializeAddon;
  readonly #viewers = new Map<string, TerminalViewer>();
  readonly #coalescer: TerminalOutputCoalescer;
  #owner: string | null = null;
  #sequence = 0;
  #disposed = false;
  #queuedBytes = 0;
  #paused = false;
  #stopped = false;
  #exited = false;
  #heard = false;
  #closed = false;
  readonly #started = Date.now();
  /** When the terminal's console was created, on Windows: around the call that started it. */
  #console: LeftConsole | undefined;
  #stopping: Promise<void> | undefined;
  #title = "";
  #agentTurnActive = false;
  reportedDirectory: string | null = null;
  #resolveExit: () => void = () => undefined;
  readonly #exit: Promise<void>;
  readonly #save: (info: TerminalInfo) => void;

  constructor(
    info: TerminalInfo,
    command: { command: string; args: string[] | string },
    save: (info: TerminalInfo) => void,
    env = process.env,
  ) {
    this.info = info;
    this.#exit = new Promise((resolve) => {
      this.#resolveExit = resolve;
    });
    this.#save = save;
    this.#screen = new headless.Terminal({
      cols: info.cols,
      rows: info.rows,
      scrollback: 500,
      allowProposedApi: true,
    });
    this.#screen.parser.registerOscHandler(7, (data) => {
      if (this.info.profile === "shell") this.reportedDirectory = oscDirectory(data);
      return true;
    });
    this.#serializer = new serialize.SerializeAddon();
    this.#screen.loadAddon(this.#serializer);
    this.#screen.onTitleChange((title) => {
      this.#title = title;
      this.updateAgentActivity();
    });
    this.#coalescer = new TerminalOutputCoalescer({
      timers: { setTimeout, clearTimeout },
      onFlush: ({ payload }) => {
        this.#sequence++;
        this.emit({
          type: "terminal.output",
          sessionId: this.info.id,
          sequence: this.#sequence,
          data: payload.toString("utf8"),
        });
      },
    });
    const spawning = Date.now();
    try {
      this.#pty = pty.spawn(command.command, command.args, {
        name: "xterm-256color",
        cols: info.cols,
        rows: info.rows,
        cwd: info.directory,
        env: terminalEnvironment(env),
      });
    } catch (error) {
      this.#coalescer.dispose();
      this.#screen.dispose();
      throw error;
    }
    const spawned = Date.now();
    this.info = { ...info, status: "running" };
    try {
      this.#save(this.info);
    } catch (error) {
      this.#pty.kill();
      this.#coalescer.dispose();
      this.#screen.dispose();
      throw error;
    }
    if (process.platform === "win32") {
      this.#console = {
        pid: 0,
        since: spawning - CONSOLE_MARGIN_MS,
        until: spawned + CONSOLE_MARGIN_MS,
      };
      liveConsoles.add(this.#console);
    }
    this.#pty.onData((data) => {
      this.#heard = true;
      if (this.#disposed) return;
      this.#queuedBytes += Buffer.byteLength(data);
      if (this.#queuedBytes > 256 * 1024 && !this.#paused) {
        this.#pty.pause();
        this.#paused = true;
      }
      this.#screen.write(data, () => {
        if (this.#disposed) return;
        this.#queuedBytes -= Buffer.byteLength(data);
        if (this.#paused && this.#queuedBytes < 64 * 1024) {
          this.#paused = false;
          this.#pty.resume();
        }
        this.#coalescer.handle(data);
        this.updateAgentActivity();
      });
    });
    this.#pty.onExit((exit) => {
      // node-pty on Windows can report the exit before it has the code, when the pseudoconsole is
      // closed under a busy machine. Typed as a number, it is then undefined, which cannot be saved.
      const exitCode = (exit.exitCode as number | undefined) ?? null;
      this.#exited = true;
      if (this.#console) {
        liveConsoles.delete(this.#console);
        // A terminal that was closed keeps what it had: node-pty closes its console, or, having
        // put that off for a silent one, leaves it for the daemon's exit.
        // On Windows node-pty returns before its pipe connects. The shell PID at spawn is
        // still zero. Looking for children of zero would keep every console alive forever.
        const pid = this.#pty.pid;
        if (!this.#closed && Number.isSafeInteger(pid) && pid > 0)
          leftConsoles.add({ ...this.#console, pid });
        endLeftConsoles();
      }
      if (this.#disposed) return;
      this.#screen.write("", () => {
        if (this.#disposed) return;
        this.#coalescer.flush();
        this.info = {
          ...this.info,
          status: this.#stopped || exitCode === 0 ? "exited" : "failed",
          exitCode,
          agentActivity: "unknown",
          agentTurnCompleted: false,
        };
        this.#owner = null;
        this.#save(this.info);
        this.emitOwner();
        this.#resolveExit();
      });
    });
  }

  get pid(): number {
    return this.#pty.pid;
  }

  observeDirectory(directory: string): void {
    if (
      this.info.status !== "running" ||
      this.#disposed ||
      this.info.currentDirectory === directory
    )
      return;
    this.info = { ...this.info, currentDirectory: directory };
    this.#save(this.info);
  }

  detectAgent(agent: TerminalInfo["detectedAgent"]): void {
    if (this.#disposed || this.info.status !== "running" || this.info.profile !== "shell") return;
    if ((this.info.detectedAgent ?? null) === (agent ?? null)) return;
    this.#agentTurnActive = false;
    this.info = {
      ...this.info,
      detectedAgent: agent ?? null,
      agentActivity: "unknown",
      agentTurnCompleted: false,
    };
    if (!agent) this.#title = "";
    this.#save(this.info);
    this.updateAgentActivity();
  }

  /** What the shell runs in the foreground, labelled as `foregroundCommand` gives it. */
  detectForeground(command: string | null): void {
    if (this.#disposed || this.info.status !== "running" || this.info.profile !== "shell") return;
    if ((this.info.foregroundCommand ?? null) === command) return;
    this.info = { ...this.info, foregroundCommand: command };
    this.#save(this.info);
  }

  private updateAgentActivity(): void {
    if (this.#disposed || this.info.status !== "running") return;
    const buffer = this.#screen.buffer.active;
    const lines = Array.from(
      { length: this.#screen.rows },
      (_, row) => buffer.getLine(buffer.baseY + row)?.translateToString(true) ?? "",
    );
    const agentActivity = terminalAgentActivity(
      this.info.detectedAgent ?? this.info.profile,
      this.#title,
      lines,
      this.info.agentActivity,
    );
    if (agentActivity === "working") this.#agentTurnActive = true;
    const agentTurnCompleted =
      agentActivity === "working"
        ? false
        : (this.info.agentTurnCompleted ?? false) ||
          (agentActivity === "idle" && this.#agentTurnActive);
    if (agentActivity === "idle") this.#agentTurnActive = false;
    if (
      (this.info.agentActivity ?? "unknown") === agentActivity &&
      (this.info.agentTurnCompleted ?? false) === agentTurnCompleted
    )
      return;
    this.info = { ...this.info, agentActivity, agentTurnCompleted };
    this.#save(this.info);
  }

  attach(viewer: TerminalViewer): Promise<void> {
    return new Promise((resolve) => {
      // Queue a barrier behind all preceding PTY output before capturing sequence + screen.
      this.#screen.write("", () => {
        if (this.#disposed || !viewer.active()) {
          resolve();
          return;
        }
        this.#coalescer.flush();
        let data = this.#serializer.serialize({ scrollback: 500 });
        if (Buffer.byteLength(data) > 1024 * 1024)
          data = this.#serializer.serialize({ scrollback: 0 });
        viewer.send({
          type: "terminal.snapshot",
          session: this.info,
          sequence: this.#sequence,
          data,
          ownerId: this.#owner,
          viewerId: viewer.id,
        });
        this.#viewers.set(viewer.id, viewer);
        resolve();
      });
    });
  }

  detach(viewerId: string): void {
    this.#viewers.delete(viewerId);
    if (this.#owner === viewerId) {
      this.#owner = null;
      this.emitOwner();
    }
  }

  resize(viewerId: string, cols: number, rows: number, claim: boolean, ifUnowned = false): void {
    if (!this.#viewers.has(viewerId)) throw new Error("Attach before controlling this terminal");
    if (this.info.status !== "running") throw new Error("Terminal is not running");
    // Paseo's claim/update contract: passive views never steal size ownership.
    if (claim && ifUnowned && this.#owner !== null && this.#owner !== viewerId) return;
    if (claim) this.#owner = viewerId;
    if (this.#owner !== viewerId)
      throw new Error("Another client controls this terminal; take control first");
    if (this.info.cols !== cols || this.info.rows !== rows) {
      this.#pty.resize(cols, rows);
      this.#screen.resize(cols, rows);
      this.info = { ...this.info, cols, rows };
      this.#save(this.info);
    }
    this.emitOwner();
  }

  input(viewerId: string, data: string): void {
    if (!this.#viewers.has(viewerId) || this.#owner !== viewerId)
      throw new Error("Take control before typing");
    if (this.info.status !== "running") throw new Error("Terminal is not running");
    this.#pty.write(data);
  }

  /**
   * Hangs up, then kills: a shell that ignores the hang-up (`trap '' HUP`) would otherwise keep
   * running, and keep its place among the running terminals, for good. Concurrent stops share one
   * attempt; one that still fails leaves the next free to try again.
   */
  stop(): Promise<void> {
    if (this.info.status !== "running") return Promise.resolve();
    this.#stopping ??= this.#escalate().finally(() => {
      this.#stopping = undefined;
    });
    return this.#stopping;
  }

  /** Closes the pseudoconsole, once: node-pty's kill starts a helper process each time. */
  #close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#pty.kill();
  }

  /**
   * Ends everything these terminals started, on Windows only, and closes them. Closing the
   * pseudoconsole there ends the shell and what shares its console, but not a program that left
   * the console, nor one the shell is still launching (an agent CLI behind its `.cmd` shim), which
   * can come up afterwards and run on in the project folder with nothing left to stop it.
   *
   * The order matters. The trees have to be read while the shells still lead to them, and a
   * pseudoconsole has to be closed while its shell is still alive: node-pty forgets a terminal
   * whose shell has exited, and its console host then stays for as long as the daemon does. So the
   * trees are read first, without ending anything, then the pseudoconsoles are closed, then
   * everything that was read is ended by force.
   *
   * It takes every terminal at once because each read and each kill is a `taskkill` process, and
   * on a busy machine sixteen at a time take longer than whoever stopped the daemon waits.
   * Resolves with what `endLeftovers` needs to find a program a shell was creating at that very
   * moment.
   *
   * A shell with no output yet is still starting what it was asked to run, and goes on doing so
   * for the seconds a read takes on a busy machine: whatever it starts after the read is missed,
   * and a program that has left the console by then is never found. So it is ended at once,
   * before it has started anything, at the price of its console host staying until the daemon
   * ends. Where the shell had already started a program that does not leave when its console is
   * closed (`claude.exe`, `ping.exe`), node-pty no longer finds it through the shell, and the
   * console host then outlasts the daemon too: seen only on a machine with every core busy.
   *
   * Closing a pseudoconsole takes a few hundred milliseconds on a busy machine and holds the
   * daemon up meanwhile, which adds up over many terminals. When the daemon is `ending` the kill
   * is therefore started alongside rather than after: a shell it gets to first only leaves a
   * console host that ends with the daemon.
   */
  static async #endTrees(runtimes: TerminalRuntime[], ending = false): Promise<EndedTree[]> {
    for (const runtime of runtimes) {
      if (runtime.#heard || runtime.#exited || !runtime.#pty.pid) continue;
      try {
        process.kill(runtime.#pty.pid);
      } catch {
        // Already gone.
      }
    }
    const live = runtimes.flatMap((runtime) =>
      runtime.#pty.pid && !runtime.#exited
        ? [{ pid: runtime.#pty.pid, since: runtime.#started }]
        : [],
    );
    const pids = live.map((tree) => tree.pid);
    const listed =
      pids.length > 0
        ? listedTree(await runTaskkill(windowsTreesListCommand(pids), TREE_KILL_MS), process.pid)
        : [];
    const kill = () =>
      pids.length > 0
        ? runTaskkill(windowsTreesKillCommand([...new Set([...pids, ...listed])]), TREE_KILL_MS)
        : Promise.resolve("");
    const killing = ending ? kill() : undefined;
    for (const runtime of runtimes) runtime.#close();
    await (killing ?? kill());
    // A program that left the console has a parent that was read and ended here, not the shell, so
    // the look is under everything that was read. Which terminal each belonged to is not known:
    // the earliest start covers them all.
    const ended = Date.now();
    const since = Math.min(...live.map((tree) => tree.since));
    return [
      ...live,
      ...listed.filter((pid) => !pids.includes(pid)).map((pid) => ({ pid, since })),
    ].map((tree) => ({ ...tree, ended }));
  }

  /**
   * A terminal stopped straight after it was started has no process yet, and node-pty holds its
   * own kill back until the first output, so a stop waits for both rather than skipping them:
   * ending the shell before that output would end it before the pseudoconsole is closed. The
   * daemon's close takes over a terminal it finds still waiting here.
   */
  async #endTree(): Promise<EndedTree[]> {
    const deadline = Date.now() + FIRST_OUTPUT_MS;
    while (
      !(this.#pty.pid && this.#heard) &&
      !this.#exited &&
      !this.#disposed &&
      Date.now() < deadline
    )
      await sleep(10);
    if (this.#disposed) return [];
    return TerminalRuntime.#endTrees([this]);
  }

  async #escalate(): Promise<void> {
    this.#stopped = true;
    if (process.platform === "win32") {
      // Not waited for: it takes seconds. The daemon's close looks again under whatever is not
      // done by then.
      void endLeftovers(await this.#endTree());
    } else this.#pty.kill();
    if (this.#disposed) return;
    if (await this.#exitsWithin(STOP_GRACE_MS)) return;
    // Windows has no signals: its kill already ends the process outright.
    if (process.platform !== "win32") this.#pty.kill("SIGKILL");
    if (!(await this.#exitsWithin(STOP_FORCE_MS)))
      throw new Error("Terminal did not exit after stop");
  }

  async #exitsWithin(ms: number): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.#exit.then(() => true),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), ms);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Whether it was still running. */
  #retire(): boolean {
    if (this.#disposed) return false;
    this.#disposed = true;
    this.#coalescer.dispose();
    const running = this.info.status === "running";
    if (running) {
      this.info = {
        ...this.info,
        status: "interrupted",
        error: "Daemon stopped; start a new terminal to continue",
      };
      this.#save(this.info);
    }
    this.#resolveExit();
    this.#viewers.clear();
    this.#screen.dispose();
    return running;
  }

  /**
   * Resolves once what the terminals were running has been ended, which on Windows takes a moment,
   * with what is left for `endLeftovers` to look for: the caller's to do, so that the daemon's
   * close pays for one look however many terminals it closes.
   */
  static async disposeAll(runtimes: TerminalRuntime[]): Promise<EndedTree[]> {
    const running = runtimes.filter((runtime) => runtime.#retire());
    if (process.platform !== "win32") {
      for (const runtime of running) runtime.#pty.kill();
      return [];
    }
    const deadline = Date.now() + STARTING_MS;
    while (
      running.some((runtime) => !(runtime.#pty.pid && runtime.#heard) && !runtime.#exited) &&
      Date.now() < deadline
    )
      await sleep(10);
    return TerminalRuntime.#endTrees(running, true);
  }

  dispose(): Promise<EndedTree[]> {
    return TerminalRuntime.disposeAll([this]);
  }

  private emit(event: TerminalEvent): void {
    for (const viewer of this.#viewers.values()) viewer.send(event);
  }
  private emitOwner(): void {
    this.emit({
      type: "terminal.owner",
      sessionId: this.info.id,
      ownerId: this.#owner,
      cols: this.info.cols,
      rows: this.info.rows,
    });
  }
}
