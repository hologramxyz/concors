import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { isAbsolute, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { cleanPreviewName, PREVIEW_NAME_VARIABLE } from "../host/preview-names.ts";
import type { PreviewTarget } from "./preview-proxy.ts";

export const PREVIEW_STARTUP_TIMEOUT = 12_000;
export const PreviewPort = z.coerce.number().int().min(1).max(65535);
export const PreviewProtocol = z.enum(["http", "https"]);
export const PreviewRecipe = z.object({
  cwd: z.string().refine(isAbsolute),
  name: z.string().transform(cleanPreviewName).pipe(z.string().min(1)),
  path: z.string().optional(),
  command: z.tuple([z.string().min(1)]).rest(z.string()),
});
export type PreviewRecipe = z.infer<typeof PreviewRecipe>;

/**
 * Why a launch did not produce a listening preview, so the stopped page can say what to do next
 * instead of one message for every cause. `detail` is the last line the command printed.
 */
export const PreviewFailure = z.object({
  reason: z.enum(["unregistered", "folder", "command", "permission", "exited", "port", "protocol"]),
  detail: z.string().optional(),
});
export type PreviewFailure = z.infer<typeof PreviewFailure>;
export interface PreviewLaunchResult {
  status: number;
  failure?: PreviewFailure;
}

export function previewLaunchPath(target: PreviewTarget) {
  return `/internal/preview/${target.protocol}/${target.port}`;
}

export function registerPreviewLaunches(app: FastifyInstance, directory: string) {
  const previews = new PreviewLauncher(directory);
  app.post<{ Querystring: { wait?: string } }>(
    "/internal/preview/:protocol/:port",
    async (request, reply) => {
      const target = z
        .object({ port: PreviewPort, protocol: PreviewProtocol })
        .safeParse(request.params);
      if (!target.success) return reply.code(400).send();
      const recipe = request.body === undefined ? null : PreviewRecipe.safeParse(request.body);
      if (recipe && !recipe.success) return reply.code(400).send();
      const result = recipe
        ? await previews.start(target.data, recipe.data)
        : await previews.restart(target.data, request.query.wait === "1");
      return reply.code(result.status).send(result.failure);
    },
  );
}

function recipePath(directory: string, target: PreviewTarget) {
  return join(directory, "preview-launches", `${target.port}.json`);
}

// Managed machines expose the listening socket in /proc. A PID alone is not enough:
// package scripts can outlive their server, and a wrapper may have several children.
async function listener(port: number) {
  const suffix = ":" + port.toString(16).padStart(4, "0").toUpperCase();
  for (const table of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    const sockets = await readFile(table, "utf8").catch(() => "");
    for (const row of sockets.split("\n")) {
      const [, address, , state, , , , , , inode] = row.trim().split(/\s+/);
      if (state !== "0A" || !address?.endsWith(suffix) || !inode || inode === "0") continue;
      const host = address.slice(0, -suffix.length);
      if (/^(?:0+|0100007F|0{16}FFFF00000100007F)$/.test(host)) return inode;
    }
  }
  return null;
}

function listenerPath(directory: string, port: number) {
  return join(directory, "preview-launches", `${port}.listener`);
}

// A restart URL only names a port. Once another listener has used it, retire the
// old registration. Mark the exact launch so a concurrent new one stays usable.
export async function observePreviewListener(directory: string, port: number) {
  const path = listenerPath(directory, port);
  const saved = await readFile(path, "utf8").catch(() => null);
  if (!saved) return;
  const current = await listener(port);
  if (current && saved.split(":")[0] !== current)
    await writeFile(path + ".retired", saved, { mode: 0o600 });
}

export async function hasPreviewRecipe(directory: string, target: PreviewTarget) {
  return (await readRecipe(directory, target)) !== null;
}

async function readRecipe(directory: string, target: PreviewTarget) {
  try {
    const result = PreviewRecipe.extend({ protocol: PreviewProtocol }).safeParse(
      JSON.parse(await readFile(recipePath(directory, target), "utf8")),
    );
    if (!result.success || result.data.protocol !== target.protocol) return null;
    const path = listenerPath(directory, target.port);
    const retired = await readFile(path + ".retired", "utf8").catch(() => null);
    if (retired && retired === (await readFile(path, "utf8"))) return null;
    return result.data;
  } catch {
    return null;
  }
}

interface StartingPreview {
  ready: boolean;
}

const failed = (
  reason: PreviewFailure["reason"],
  status = 503,
  detail?: string,
): PreviewLaunchResult => ({ status, failure: { reason, ...(detail ? { detail } : {}) } });

/** The last line a preview's command printed: usually the error it stopped on. */
export function lastLogLine(log: string): string | undefined {
  const line = log
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .split(/\r?\n/)
    // eslint-disable-next-line no-control-regex
    .map((entry) => entry.replace(/[\u0000-\u001f\u007f]+/g, " ").trim())
    .findLast(Boolean);
  return line && line.length > 200 ? line.slice(0, 199) + "…" : line;
}

/** Only local, explicitly registered commands are replayed. Never infer a command from /proc. */
class PreviewLauncher {
  readonly #directory: string;
  readonly #pending = new Map<
    number,
    { protocol: PreviewTarget["protocol"]; result: Promise<PreviewLaunchResult> }
  >();
  readonly #starting = new Map<number, StartingPreview>();
  /** Why the latest launch on a port ended, for a page that asks after it already has. */
  readonly #ended = new Map<number, PreviewFailure["reason"]>();

  constructor(directory: string) {
    this.#directory = directory;
  }

  start(target: PreviewTarget, recipe: PreviewRecipe): Promise<PreviewLaunchResult> {
    if (this.#pending.has(target.port)) return Promise.resolve({ status: 409 });
    return this.#run(target, async () => {
      if ((await portState(target.port)) !== "closed" || this.#starting.has(target.port))
        return { status: 409 };
      const launch = await this.#launch(target, recipe);
      if (launch === "failed") return this.#failure(target.port);
      const path = recipePath(this.#directory, target);
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify({ ...recipe, protocol: target.protocol }), {
          mode: 0o600,
        });
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
      return { status: launch === "ready" ? 204 : 202 };
    });
  }

  restart(target: PreviewTarget, wait: boolean): Promise<PreviewLaunchResult> {
    const pending = this.#pending.get(target.port);
    if (pending)
      return pending.protocol === target.protocol
        ? pending.result
        : Promise.resolve(failed("protocol", 409));
    return this.#run(target, async () => {
      const recipe = await readRecipe(this.#directory, target);
      if (!recipe) return failed("unregistered", 404);
      const state = await portState(target.port);
      // A slow launch can start accepting connections before its readiness observer
      // records the new listener. Join that launch before checking for stale recipes.
      const starting = this.#starting.has(target.port);
      if (state === "open" && !starting) {
        await observePreviewListener(this.#directory, target.port);
        return (await readRecipe(this.#directory, target))
          ? { status: 204 }
          : failed("unregistered", 404);
      }
      if (state === "unknown") return failed("port");
      // The launch this page was waiting for has ended; starting another is the person's call.
      if (wait && !starting) return this.#failure(target.port);
      // Spawning in a missing folder fails exactly like a missing command does.
      if (!starting && !(await stat(recipe.cwd).catch(() => null))?.isDirectory())
        return failed("folder");
      const launch = await this.#launch(target, recipe);
      if (launch === "failed") return this.#failure(target.port);
      return { status: launch === "ready" ? 204 : 202 };
    });
  }

  async #failure(port: number): Promise<PreviewLaunchResult> {
    const reason = this.#ended.get(port);
    if (reason !== "exited") return reason ? failed(reason) : { status: 503 };
    return failed("exited", 503, lastLogLine(await this.#logTail(port)));
  }

  /** Only the end of the log is read: a preview that ran for weeks can have written gigabytes. */
  async #logTail(port: number): Promise<string> {
    const file = await open(join(this.#directory, "preview-launches", `${port}.log`), "r").catch(
      () => null,
    );
    if (!file) return "";
    try {
      const { size } = await file.stat();
      const tail = Buffer.alloc(Math.min(size, 4096));
      const { bytesRead } = await file.read(tail, 0, tail.length, size - tail.length);
      return tail.toString("utf8", 0, bytesRead);
    } catch {
      return "";
    } finally {
      await file.close();
    }
  }

  #run(target: PreviewTarget, run: () => Promise<PreviewLaunchResult>) {
    const pending = run()
      .catch((): PreviewLaunchResult => ({ status: 503 }))
      .finally(() => this.#pending.delete(target.port));
    this.#pending.set(target.port, { protocol: target.protocol, result: pending });
    return pending;
  }

  async #launch(target: PreviewTarget, recipe: PreviewRecipe) {
    const deadline = Date.now() + PREVIEW_STARTUP_TIMEOUT;
    const starting = this.#starting.get(target.port) ?? (await this.#spawn(target.port, recipe));
    while (this.#starting.get(target.port) === starting && Date.now() < deadline) await delay(100);
    if (starting.ready) return "ready";
    return this.#starting.get(target.port) === starting ? "starting" : "failed";
  }

  async #spawn(port: number, recipe: PreviewRecipe) {
    const directory = join(this.#directory, "preview-launches");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const log = await open(join(directory, `${port}.log`), "w", 0o600);
    try {
      const [file, ...args] = recipe.command;
      const child = spawn(file, args, {
        cwd: recipe.cwd,
        detached: true,
        stdio: ["ignore", log.fd, log.fd],
        env: {
          HOME: process.env["HOME"],
          USER: process.env["USER"],
          PATH: recipe.path ?? process.env["PATH"],
          [PREVIEW_NAME_VARIABLE]: recipe.name,
        },
      });
      const starting: StartingPreview = { ready: false };
      this.#starting.set(port, starting);
      this.#ended.delete(port);
      const forget = (reason: PreviewFailure["reason"]) => {
        if (this.#starting.get(port) !== starting) return;
        this.#starting.delete(port);
        this.#ended.set(port, reason);
      };
      child.once("error", (error: NodeJS.ErrnoException) =>
        forget(
          error.code === "ENOENT" ? "command" : error.code === "EACCES" ? "permission" : "exited",
        ),
      );
      child.once("exit", () => forget("exited"));
      child.unref();
      void this.#observeReadiness(port, starting);
      return starting;
    } finally {
      await log.close();
    }
  }

  async #observeReadiness(port: number, starting: StartingPreview) {
    // Readiness is independent of any request's wait budget.
    while (this.#starting.get(port) === starting) {
      if ((await portState(port)) === "open") {
        if (this.#starting.get(port) === starting) {
          const inode = await listener(port);
          if (this.#starting.get(port) !== starting) return;
          if (inode)
            await writeFile(listenerPath(this.#directory, port), `${inode}:${randomUUID()}`, {
              mode: 0o600,
            }).catch(() => undefined);
          if (this.#starting.get(port) !== starting) return;
          starting.ready = true;
          this.#starting.delete(port);
        }
        return;
      }
      await delay(100, undefined, { ref: false });
    }
  }
}

function portState(port: number): Promise<"open" | "closed" | "unknown"> {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1");
    socket.on("connect", () => {
      resolve("open");
      socket.destroy();
    });
    socket.on("error", (error: NodeJS.ErrnoException) =>
      resolve(error.code === "ECONNREFUSED" ? "closed" : "unknown"),
    );
    socket.setTimeout(500, () => {
      resolve("unknown");
      socket.destroy();
    });
  });
}
