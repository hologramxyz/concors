import { directoryIdentity, shellDirectory } from "./working-directory.ts";
import { detectTerminalAgent, foregroundCommand, readTerminalProcesses } from "./agent-process.ts";
import { randomUUID } from "node:crypto";
import { mkdir, realpath, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type {
  AgentAttachment,
  TerminalRequest,
  TerminalResult,
  TerminalInfo,
} from "@concors/protocol";
import type { WorkspaceStore } from "../workspace/store.ts";
import { resolveProfile, resolveTerminalCommand } from "./profiles.ts";
import { endLeftoversOutliving, TerminalRuntime, type TerminalViewer } from "./runtime.ts";

/** How long closing every terminal may take, look for leftovers included. */
const CLOSE_MS = 5000;
/** How long a stop is waited for before it is answered; whoever asked gives up after ten seconds. */
const STOP_ANSWER_MS = 7000;

const TERMINAL_IMAGE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** One runtime registry per machine, independent of every connected UI. */
export class TerminalManager {
  readonly #store: WorkspaceStore;
  readonly #runtimes = new Map<string, TerminalRuntime>();
  readonly #workspaceChanged: () => void;
  readonly #terminalChanged: (session: TerminalInfo) => void;
  #queue: Promise<unknown> = Promise.resolve();
  #closed = false;
  readonly #environment: () => NodeJS.ProcessEnv;
  #scanning = false;
  #observing = false;
  readonly #directoryPoll: ReturnType<typeof setInterval>;
  readonly #agentPoll: ReturnType<typeof setInterval>;

  constructor(
    store: WorkspaceStore,
    workspaceChanged: () => void,
    terminalChanged: (session: TerminalInfo) => void = () => undefined,
    environment: () => NodeJS.ProcessEnv = () => process.env,
  ) {
    this.#environment = environment;
    this.#directoryPoll = setInterval(() => {
      void this.scanDirectories();
    }, 400);
    this.#directoryPoll.unref();
    this.#agentPoll = setInterval(() => {
      void this.scanAgents();
    }, 1000);
    this.#agentPoll.unref();
    this.#store = store;
    this.#workspaceChanged = workspaceChanged;
    this.#terminalChanged = terminalChanged;
    for (const session of store.terminals())
      if (session.status === "running" || session.status === "starting") {
        this.save({
          ...session,
          status: "interrupted",
          error: "Daemon restarted; the previous process is no longer attached",
        });
      }
  }

  /** Stops every terminal of a workspace being closed, shown in a tab or running in the background. */
  stopProject(projectId: string): void {
    for (const runtime of this.#runtimes.values())
      if (runtime.info.projectId === projectId) void runtime.stop().catch(() => undefined);
  }

  /** Whether a terminal is running this agent's CLI, as its profile or typed into a shell. */
  runningAgent(engine: string): boolean {
    return [...this.#runtimes.values()].some(
      ({ info }) => info.status === "running" && (info.detectedAgent ?? info.profile) === engine,
    );
  }

  private async scanAgents(): Promise<void> {
    if (this.#closed || this.#scanning) return;
    const shells = [...this.#runtimes.values()].filter(
      (runtime) => runtime.info.profile === "shell" && runtime.info.status === "running",
    );
    if (!shells.length) return;
    this.#scanning = true;
    try {
      const processes = await readTerminalProcesses();
      if (this.#closed) return;
      for (const runtime of shells) {
        runtime.detectAgent(detectTerminalAgent(runtime.pid, processes));
        runtime.detectForeground(foregroundCommand(runtime.pid, processes));
      }
    } catch {
      // Process enumeration can be unavailable temporarily; retain the last observed state.
    } finally {
      this.#scanning = false;
    }
  }

  private async scanDirectories(): Promise<void> {
    if (this.#closed || this.#observing) return;
    this.#observing = true;
    try {
      await Promise.all(
        [...this.#runtimes.values()]
          .filter(
            (runtime) => runtime.info.profile === "shell" && runtime.info.status === "running",
          )
          .map(async (runtime) => {
            try {
              const native = await shellDirectory(runtime.pid);
              const observed = native ?? runtime.reportedDirectory;
              if (
                !observed ||
                observed === (runtime.info.currentDirectory ?? runtime.info.directory)
              )
                return;
              const { directory, root } = await directoryIdentity(observed);
              if (this.#closed || runtime.info.status !== "running") return;
              const changed = this.#store.observeDirectory(runtime.info.id, directory, root);
              runtime.observeDirectory(directory);
              if (changed) this.#workspaceChanged();
            } catch {
              /* A deleted or inaccessible folder must not disrupt its running shell. */
            }
          }),
      );
    } finally {
      this.#observing = false;
    }
  }

  private save(session: TerminalInfo): void {
    this.#store.saveTerminal(session);
    this.#terminalChanged(session);
  }

  request(viewer: TerminalViewer, request: TerminalRequest): Promise<TerminalResult> {
    // Serialize launches around async directory validation; duplicate clicks cannot race a spawn.
    // A stop can take seconds and races nothing, so it waits on no one and holds no one up.
    const run = async (): Promise<TerminalResult> => {
      try {
        if (this.#closed || !viewer.active()) throw new Error("Connection is closed");
        const result = await this.handle(viewer, request);
        return {
          type: "terminal.result",
          requestId: request.requestId,
          outcome: { status: "ok", ...result },
        };
      } catch (error) {
        return {
          type: "terminal.result",
          requestId: request.requestId,
          outcome: {
            status: "error",
            message: error instanceof Error ? error.message : "Terminal operation failed",
          },
        };
      }
    };
    if (request.operation.kind === "stop") return run();
    const operation = this.#queue.then(run);
    this.#queue = operation;
    return operation;
  }

  private async handle(
    viewer: TerminalViewer,
    request: TerminalRequest,
  ): Promise<{ sessions: TerminalInfo[]; path?: string }> {
    const op = request.operation;
    if (op.kind === "list") return { sessions: this.#store.terminals() };
    if (op.kind === "start") return { sessions: [await this.start(request, viewer)] };
    if (op.kind === "bind") {
      this.#store.bindTerminal(request);
      this.#workspaceChanged();
      return { sessions: [this.#store.terminal(op.sessionId)] };
    }
    const info = this.#store.terminal(op.sessionId);
    if (op.kind === "paste-image")
      return { sessions: [info], path: await this.pasteImage(op.sessionId, op.image) };
    const runtime = this.#runtimes.get(op.sessionId);
    if (op.kind === "detach") {
      runtime?.detach(viewer.id);
      return { sessions: [info] };
    }
    if (op.kind === "attach") {
      if (runtime) await runtime.attach(viewer);
      else
        viewer.send({
          type: "terminal.snapshot",
          session: info,
          sequence: 0,
          data: "",
          ownerId: null,
          viewerId: viewer.id,
        });
      return { sessions: [runtime?.info ?? info] };
    }
    if (op.kind === "stop") {
      if (runtime) {
        // Whoever asked gives up after ten seconds and shows an error, and a stop on a busy
        // Windows machine can take longer. Past this it is answered as it stands, and the
        // terminal's exit reaches everyone as a change, as it does when it exits by itself.
        const stopping = runtime.stop();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            stopping,
            new Promise<void>((resolve) => {
              timer = setTimeout(resolve, STOP_ANSWER_MS);
            }),
          ]);
        } finally {
          clearTimeout(timer);
          stopping.catch(() => undefined);
        }
      }
      return { sessions: [runtime?.info ?? info] };
    }
    if (!runtime) throw new Error("Terminal process is no longer running");
    runtime.resize(
      viewer.id,
      op.cols,
      op.rows,
      op.kind === "claim",
      op.kind === "claim" && op.ifUnowned === true,
    );
    return { sessions: [runtime.info] };
  }

  /** Keeps a pasted image beside chat attachments, where the terminal's CLI agent can read it. */
  private async pasteImage(sessionId: string, image: AgentAttachment): Promise<string> {
    if (this.#runtimes.get(sessionId)?.info.status !== "running")
      throw new Error("Terminal process is no longer running");
    const extension = TERMINAL_IMAGE_TYPES[image.mime];
    if (!extension) throw new Error("Only PNG, JPEG, WebP and GIF images can be pasted");
    const bytes = Buffer.from(image.data, "base64");
    if (bytes.length > 1024 * 1024) throw new Error("Pasted images must be 1 MB or smaller");
    const directory = join(this.#store.attachmentsDirectory, `terminal-${sessionId}`);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    // No spaces or quotes, so every CLI recognises the pasted text as one image path.
    const path = join(directory, `${randomUUID()}.${extension}`);
    await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
    return path;
  }

  private async start(request: TerminalRequest, viewer: TerminalViewer): Promise<TerminalInfo> {
    const op = request.operation;
    if (op.kind !== "start") throw new Error("Expected start");
    const prior = this.#store.terminalRequest(request);
    if (prior) return prior;
    const state = this.#store.snapshot();
    const project = state.projects.find((p) => p.id === op.projectId);
    const pane = project?.tabs
      .find((t) => t.id === op.tabId)
      ?.nodes.find((n) => n.id === op.paneId);
    if (!project || !pane || pane.kind !== "pane") throw new Error("Pane no longer exists");
    if (pane.profile === "chat") throw new Error("Unified chat is not a terminal profile");
    if (op.recover && pane.sessionId !== op.expectedSessionId && pane.sessionId) {
      // Another attached client already recovered this pane. Return its binding, not a second PTY.
      const current = this.#store.terminal(pane.sessionId);
      if (state.epoch === op.epoch && ["running", "starting"].includes(current.status))
        return current;
    }
    const lost = op.recover && pane.sessionId ? this.#store.terminal(pane.sessionId) : null;
    if (op.recover && (!lost || lost.status !== "interrupted"))
      throw new Error("This terminal does not need recovery");
    const startingDirectory =
      lost?.currentDirectory ?? lost?.directory ?? pane.directory ?? project.directory;
    if (!isAbsolute(startingDirectory))
      throw new Error("Use an absolute project directory on this machine");
    const directory = await realpath(startingDirectory);
    if (!(await stat(directory)).isDirectory()) throw new Error("Project path is not a directory");
    const recoveryProfile = lost?.detectedAgent ?? pane.profile;
    const env = this.#environment();
    const command =
      pane.terminalProfile && !op.recover
        ? resolveTerminalCommand(
            pane.terminalProfile.command,
            pane.terminalProfile.args,
            process.platform,
            env,
            directory,
          )
        : resolveProfile(
            op.recover ? recoveryProfile : pane.profile,
            process.platform,
            env,
            !!op.recover,
          );
    if (this.#closed || !viewer.active()) throw new Error("Connection closed before launch");
    if ([...this.#runtimes.values()].filter((r) => r.info.status === "running").length >= 16)
      throw new Error("Maximum of 16 running terminals reached; stop a session first");
    if (this.#runtimes.size >= 32) {
      const stopped = [...this.#runtimes.values()].find((r) => r.info.status !== "running");
      if (stopped) {
        stopped.dispose();
        this.#runtimes.delete(stopped.info.id);
      }
    }
    const info: TerminalInfo = {
      id: randomUUID(),
      projectId: project.id,
      profile: pane.profile,
      ...(pane.terminalProfile ? { terminalProfile: pane.terminalProfile } : {}),
      directory,
      status: "starting",
      exitCode: null,
      error: null,
      startedAt: new Date().toISOString(),
      cols: op.cols,
      rows: op.rows,
    };
    this.#store.reserveTerminal(request, info);
    this.#workspaceChanged();
    this.#terminalChanged(info);
    try {
      const runtime = new TerminalRuntime(info, command, (session) => this.save(session), env);
      this.#runtimes.set(info.id, runtime);
      return runtime.info;
    } catch (error) {
      const failed: TerminalInfo = {
        ...info,
        status: "failed",
        error: error instanceof Error ? error.message : "Could not launch terminal",
      };
      this.save(failed);
      return failed;
    }
  }

  input(viewer: TerminalViewer, sessionId: string, data: string): void {
    try {
      const runtime = this.#runtimes.get(sessionId);
      if (!runtime) throw new Error("Terminal process is no longer running");
      runtime.input(viewer.id, data);
    } catch (error) {
      viewer.send({
        type: "terminal.error",
        sessionId,
        message: error instanceof Error ? error.message : "Could not send input",
      });
    }
  }

  detach(viewerId: string): void {
    for (const runtime of this.#runtimes.values()) runtime.detach(viewerId);
  }
  async close(): Promise<void> {
    this.#closed = true;
    clearInterval(this.#agentPoll);
    clearInterval(this.#directoryPoll);
    // Whoever stopped the daemon gives it ten seconds before taking it for stuck, and on a busy
    // Windows machine the look for leftovers can take that long by itself.
    const deadline = Date.now() + CLOSE_MS;
    const runtimes = [...this.#runtimes.values()];
    this.#runtimes.clear();
    const trees = await TerminalRuntime.disposeAll(runtimes);
    // Out of time, the look is only started: it goes on after the daemon has exited.
    await endLeftoversOutliving(trees, Math.max(0, deadline - Date.now()));
  }
}
