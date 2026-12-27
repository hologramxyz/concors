import { oscDirectory } from "./working-directory.ts";
import { terminalEnvironment } from "./environment.ts";
import { terminalAgentActivity } from "./agent-activity.ts";
import * as pty from "@lydell/node-pty";
import headless from "@xterm/headless";
import serialize from "@xterm/addon-serialize";
import type { TerminalEvent, TerminalInfo } from "@concors/protocol";
import { TerminalOutputCoalescer } from "./output-coalescer.ts";
import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import {
  listedTree,
  windowsOrphanEndCommand,
  windowsTreeListCommand,
  windowsTreesKillCommand,
  type EndedTree,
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
/** How long closing waits for a just-started Windows terminal to have a process to end. */
const PID_WAIT_MS = 2000;
/**
 * How long a stop waits for a just-started Windows terminal's first output. A busy machine takes
 * seconds to get there, and a stop that does not wait leaves the terminal's console host behind.
 * The daemon's own close waits `PID_WAIT_MS` only: it has ten seconds in all, and the console hosts
 * end with it.
 */
const FIRST_OUTPUT_MS = 15_000;
const TREE_KILL_MS = 2000;
/** PowerShell is slow to start on a busy machine; past this the look for leftovers is given up. */
const LEFTOVERS_MS = 20_000;

/** Resolves with what the command wrote, whether or not it succeeded. */
function run(command: { command: string; args: string[] }, timeout: number): Promise<string> {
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
 * Ends a program a Windows shell was creating at the moment its tree was killed, which the tree
 * kill misses (see `windowsOrphanEndCommand`). One look takes every terminal given.
 */
export async function endLeftovers(trees: EndedTree[], timeout = LEFTOVERS_MS): Promise<void> {
  if (trees.length > 0) await run(windowsOrphanEndCommand(trees), timeout);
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
  #gone: Promise<EndedTree | undefined> = Promise.resolve(undefined);
  #stopping: Promise<void> | undefined;
  /** What a stop ended, kept for the daemon's close to look under again. */
  #left: EndedTree | undefined;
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
    this.info = { ...info, status: "running" };
    try {
      this.#save(this.info);
    } catch (error) {
      this.#pty.kill();
      this.#coalescer.dispose();
      this.#screen.dispose();
      throw error;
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
   * Ends everything the terminal started, on Windows only, and closes it. Closing the
   * pseudoconsole there ends the shell and what shares its console, but not a program that left
   * the console, nor one the shell is still launching (an agent CLI behind its `.cmd` shim), which
   * can come up afterwards and run on in the project folder with nothing left to stop it.
   *
   * The order matters. The tree has to be read while the shell still leads to it, and the
   * pseudoconsole has to be closed while the shell is still alive: node-pty forgets a terminal
   * whose shell has exited, and its console host then stays for as long as the daemon does. So the
   * tree is read first, without ending anything, then the pseudoconsole is closed, then everything
   * that was read is ended by force.
   *
   * A terminal closed straight after it was started has no process yet, and node-pty holds its own
   * kill back until the first output, so this waits for both, for as long as `wait` allows, rather
   * than skipping them: ending the shell before that output would end it before the pseudoconsole
   * is closed. Resolves with what `endLeftovers` needs to find a program the shell was creating at
   * that very moment.
   */
  async #endTree(wait: number): Promise<EndedTree | undefined> {
    if (process.platform !== "win32") return undefined;
    const deadline = Date.now() + wait;
    while (!(this.#pty.pid && this.#heard) && !this.#exited && Date.now() < deadline)
      await sleep(10);
    const pid = this.#pty.pid;
    if (!pid || this.#exited) {
      this.#close();
      return undefined;
    }
    const listed = listedTree(await run(windowsTreeListCommand(pid), TREE_KILL_MS), process.pid);
    this.#close();
    await run(windowsTreesKillCommand([...new Set([pid, ...listed])]), TREE_KILL_MS);
    return { pid, since: this.#started, ended: Date.now() };
  }

  async #escalate(): Promise<void> {
    this.#stopped = true;
    if (process.platform === "win32") {
      const tree = await this.#endTree(FIRST_OUTPUT_MS);
      // Not waited for, by the daemon's close either: it takes seconds, up to twice what whoever
      // stopped the daemon allows. The close looks under the same tree itself instead.
      this.#left = tree;
      if (tree)
        void endLeftovers([tree]).then(() => {
          this.#left = undefined;
        });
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

  /**
   * Resolves once what the terminal was running has been ended, which on Windows takes a moment,
   * with what is left for `endLeftovers` to look for: the caller's to do, so that the daemon's
   * close pays for one look however many terminals it closes.
   */
  dispose(): Promise<EndedTree | undefined> {
    if (this.#disposed) return this.#gone;
    this.#disposed = true;
    this.#coalescer.dispose();
    if (this.info.status === "running") {
      if (process.platform === "win32")
        this.#gone = this.#endTree(PID_WAIT_MS).then((tree) => tree ?? this.#left);
      else this.#pty.kill();
      this.info = {
        ...this.info,
        status: "interrupted",
        error: "Daemon stopped; start a new terminal to continue",
      };
      this.#save(this.info);
    } else this.#gone = Promise.resolve(this.#left);
    this.#resolveExit();
    this.#viewers.clear();
    this.#screen.dispose();
    return this.#gone;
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
