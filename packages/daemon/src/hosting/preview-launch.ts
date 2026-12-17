import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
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
      if (request.body === undefined)
        return reply.code(await previews.restart(target.data, request.query.wait === "1")).send();
      const recipe = PreviewRecipe.safeParse(request.body);
      if (!recipe.success) return reply.code(400).send();
      return reply.code(await previews.start(target.data, recipe.data)).send();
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

/** Only local, explicitly registered commands are replayed. Never infer a command from /proc. */
class PreviewLauncher {
  readonly #directory: string;
  readonly #pending = new Map<
    number,
    { protocol: PreviewTarget["protocol"]; result: Promise<number> }
  >();
  readonly #starting = new Map<number, StartingPreview>();

  constructor(directory: string) {
    this.#directory = directory;
  }

  start(target: PreviewTarget, recipe: PreviewRecipe): Promise<number> {
    if (this.#pending.has(target.port)) return Promise.resolve(409);
    return this.#run(target, async () => {
      if ((await portState(target.port)) !== "closed" || this.#starting.has(target.port))
        return 409;
      const launch = await this.#launch(target, recipe);
      if (launch === "failed") return 503;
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
      return launch === "ready" ? 204 : 202;
    });
  }

  restart(target: PreviewTarget, wait: boolean): Promise<number> {
    const pending = this.#pending.get(target.port);
    if (pending)
      return pending.protocol === target.protocol ? pending.result : Promise.resolve(409);
    return this.#run(target, async () => {
      const recipe = await readRecipe(this.#directory, target);
      if (!recipe) return 404;
      const state = await portState(target.port);
      // A slow launch can start accepting connections before its readiness observer
      // records the new listener. Join that launch before checking for stale recipes.
      const starting = this.#starting.has(target.port);
      if (state === "open" && !starting) {
        await observePreviewListener(this.#directory, target.port);
        return (await readRecipe(this.#directory, target)) ? 204 : 404;
      }
      if (state === "unknown" || (wait && !starting)) return 503;
      const launch = await this.#launch(target, recipe);
      return launch === "ready" ? 204 : launch === "starting" ? 202 : 503;
    });
  }

  #run(target: PreviewTarget, run: () => Promise<number>) {
    const pending = run()
      .catch(() => 503)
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
      const starting = { ready: false };
      this.#starting.set(port, starting);
      const forget = () => {
        if (this.#starting.get(port) === starting) this.#starting.delete(port);
      };
      child.once("error", forget);
      child.once("exit", forget);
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
