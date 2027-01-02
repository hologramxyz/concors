import { createHash, randomBytes } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, readFile, writeFile, rm, stat, open, realpath, rename } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { createDaemonServer, type DaemonServerOptions } from "../server.ts";
import { DAEMON_VERSION } from "../version.ts";
import { resolvedDataDirEnv } from "../profile.ts";
import type { DaemonConfig } from "../config.ts";
import {
  PreviewFailure,
  type PreviewLaunchResult,
  type PreviewRecipe,
  PREVIEW_STARTUP_TIMEOUT,
  previewLaunchPath,
  registerPreviewLaunches,
} from "./preview-launch.ts";
import type { PreviewTarget } from "./preview-proxy.ts";

const Descriptor = z.object({
  protocol: z.literal(1),
  pid: z.number().int().positive(),
  port: z.number().int().min(1).max(65535),
  token: z.string().regex(/^[a-f0-9]{64}$/),
  /** Which build started this host. Absent in hosts from before builds were recorded. */
  build: z.string().optional(),
});
export type HostDescriptor = z.infer<typeof Descriptor>;
const hostDirectory = (directory: string) => join(directory, "session-host");

async function descriptor(directory: string): Promise<HostDescriptor | null> {
  try {
    return Descriptor.parse(
      JSON.parse(await readFile(join(hostDirectory(directory), "host.json"), "utf8")),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export async function hostHealthy(host: HostDescriptor): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${host.port}/health`, {
      headers: { authorization: `Bearer ${host.token}` },
      signal: AbortSignal.timeout(1000),
    });
    return response.ok && response.headers.get("x-concors-host") === "1";
  } catch {
    return false;
  }
}

/** Exclusive ownership of the runtime database, including across concurrent gateway starts. */
async function claim(directory: string): Promise<boolean> {
  const lock = hostDirectory(directory);
  try {
    await mkdir(lock, { mode: 0o700 });
    await writeFile(join(lock, "owner.tmp"), JSON.stringify({ pid: process.pid }), { mode: 0o600 });
    await rename(join(lock, "owner.tmp"), join(lock, "owner.json"));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  let owner: string | null = null;
  try {
    owner = await readFile(join(lock, "owner.json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (owner && alive(z.object({ pid: z.number().int().positive() }).parse(JSON.parse(owner)).pid))
    return false;
  // A creator may not yet have written its PID. Never remove a fresh incomplete lock.
  if (!owner && Date.now() - (await stat(lock)).mtimeMs < 15000) return false;
  try {
    const reaper = await open(join(lock, "reaping"), "wx", 0o600);
    await reaper.close();
  } catch (error) {
    if (["EEXIST", "ENOENT"].includes((error as NodeJS.ErrnoException).code ?? "")) return false;
    throw error;
  }
  // Another starter cannot replace a directory while this reaper owns it.
  const current = await readFile(join(lock, "owner.json"), "utf8").catch(() => null);
  if (current !== owner) {
    await rm(join(lock, "reaping"), { force: true });
    return false;
  }
  await rm(lock, { recursive: true });
  return claim(directory);
}

/** The speech model is not account data, so every profile on a machine shares one download. */
export function speechModelsDirectory(dataDirectory: string): string {
  const shared =
    basename(dirname(dataDirectory)) === "profiles"
      ? dirname(dirname(dataDirectory))
      : dataDirectory;
  return join(shared, "models", "speech");
}

export async function runSessionHost(
  directory: string,
  config: DaemonConfig,
  options: Pick<DaemonServerOptions, "agentProviderFactory"> = {},
): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  directory = await realpath(directory);
  if (!(await claim(directory))) return;
  const token = randomBytes(32).toString("hex");
  const server = createDaemonServer(
    { ...config, host: "127.0.0.1", port: 0 },
    {
      ...options,
      workspacePath: join(directory, "workspace.sqlite"),
      speechModelsDirectory: speechModelsDirectory(directory),
      internalToken: token,
    },
  );
  let closing: Promise<void> | undefined;
  let finish: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const close = () =>
    (closing ??= (async () => {
      await server.close();
      await rm(hostDirectory(directory), { recursive: true, force: true });
      finish();
    })());
  server.app.addHook("onSend", async (_request, reply) => {
    reply.header("x-concors-host", "1");
  });
  server.app.post("/internal/stop", async (_request, reply) => {
    reply.send({ status: "stopping" });
    setImmediate(() => void close());
  });
  registerPreviewLaunches(server.app, directory);
  process.once("SIGINT", () => void close());
  process.once("SIGTERM", () => void close());
  try {
    const url = new URL(await server.listen());
    const host: HostDescriptor = {
      protocol: 1,
      pid: process.pid,
      port: Number(url.port),
      token,
      build: process.env[BUILD_ENV] ?? DAEMON_VERSION,
    };
    await writeFile(join(hostDirectory(directory), "host.tmp"), JSON.stringify(host), {
      mode: 0o600,
    });
    await rename(
      join(hostDirectory(directory), "host.tmp"),
      join(hostDirectory(directory), "host.json"),
    );
    if (process.connected) process.send?.(HOST_READY, () => undefined);
    await finished;
  } catch (error) {
    await close();
    throw error;
  }
}

export interface HostLaunch {
  executable: string;
  args: string[];
}

/** Passes the launching gateway's build to the host it spawns, so both name it the same way. */
const BUILD_ENV = "CONCORS_HOST_BUILD";
const HOST_READY = "session-host-ready";

async function waitForHostSignal(child: ChildProcess): Promise<void> {
  let wake!: () => void;
  const signaled = new Promise<void>((resolve) => {
    wake = resolve;
  });
  const onMessage = (message: unknown) => {
    if (message === HOST_READY) wake();
  };
  child.on("message", onMessage);
  child.once("disconnect", wake);
  child.once("exit", wake);
  child.once("error", wake);
  // Older hosts may never send a signal. Keep most of the startup budget for the polling fallback.
  const timeout = setTimeout(wake, 1000);
  try {
    await signaled;
  } finally {
    clearTimeout(timeout);
    child.off("message", onMessage);
    child.off("disconnect", wake);
    child.off("exit", wake);
    child.off("error", wake);
    if (child.connected) child.disconnect();
  }
}

/**
 * Identifies the daemon build a host should be running.
 *
 * The session host outlives the gateway so terminals survive restarts, which also means an updated
 * daemon would keep serving from the previous build's host. Comparing versions is not enough: a
 * rebuilt daemon usually carries the same version, and that is exactly when stale code goes
 * unnoticed. So the program file the gateway launches is fingerprinted; any change to it replaces
 * the host. Unreadable files fall back to the version, which never forces a replacement loop.
 */
export async function hostBuild(launch: HostLaunch): Promise<string> {
  // The daemon's code lives in the script when one is passed, otherwise in the executable itself.
  const program =
    launch.args.find((argument) => /\.(js|mjs|cjs|ts)$/.test(argument)) ?? launch.executable;
  const digest = await readFile(program)
    .then((contents) => createHash("sha256").update(contents).digest("hex").slice(0, 16))
    .catch(() => null);
  return `${DAEMON_VERSION}:${digest ?? "unknown"}`;
}

export async function ensureSessionHost(
  directory: string,
  launch: HostLaunch,
  build?: string,
): Promise<HostDescriptor> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  directory = await realpath(directory);
  const expected = build ?? (await hostBuild(launch));
  const existing = await descriptor(directory);
  if (existing && (await hostHealthy(existing))) {
    if (existing.build === expected) return existing;
    // An updated daemon must not keep serving through the previous build's host. Sessions it owns
    // end here, as they do when a machine's daemon is upgraded.
    await stopSessionHost(directory);
  } else if (existing && alive(existing.pid)) {
    // A live but unresponsive runtime must not be replaced or have its database opened twice.
    throw new Error("The session host is still reconnecting. Try again shortly.");
  }
  const log = await open(join(directory, "session-host.log"), "a", 0o600);
  let launchError: Error | undefined;
  const child = spawn(launch.executable, launch.args, {
    detached: true,
    windowsHide: true,
    stdio: ["ignore", log.fd, log.fd, "ipc"],
    env: { ...resolvedDataDirEnv(directory), [BUILD_ENV]: expected },
  });
  child.on("error", (error) => {
    launchError = error;
  });
  child.unref();
  const signaled = waitForHostSignal(child);
  await log.close();
  const deadline = Date.now() + 20000;
  await signaled;
  while (Date.now() < deadline) {
    if (launchError) throw launchError;
    const host = await descriptor(directory);
    if (host && (await hostHealthy(host))) return host;
    if (child.exitCode !== null && child.exitCode !== 0)
      throw new Error(
        "Session host could not start. See session-host.log in the machine data folder.",
      );
    await delay(100);
  }
  throw new Error("Session host startup timed out. Existing sessions have not been stopped.");
}

export async function stopSessionHost(directory: string): Promise<void> {
  const resolved = await realpath(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!resolved) return;
  const host = await descriptor(resolved);
  if (!host || !(await hostHealthy(host))) return;
  const response = await fetch(`http://127.0.0.1:${host.port}/internal/stop`, {
    method: "POST",
    headers: { authorization: `Bearer ${host.token}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Could not stop the session host");
  // The host stops answering as soon as its server stops listening, but it owns the runtime
  // database until it has closed it and released its lock. A host started before then finds the
  // lock held by a live process and quietly gives way, so the caller would wait for one that never
  // comes. Stopped means released: the lock is gone, or its owner has exited and it can be reaped.
  // Longer than the host gives a commit or push to finish before it closes, and short enough
  // that starting its replacement still fits in the desktop app's wait for the gateway.
  const deadline = Date.now() + 35000;
  while (Date.now() < deadline) {
    if (!alive(host.pid) || !(await exists(hostDirectory(resolved)))) return;
    await delay(50);
  }
  throw new Error("Session host is still stopping");
}

/** Anything but "not found" counts as present: Windows denies access to a folder being deleted. */
async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => error.code !== "ENOENT",
  );
}

/** Service-manager readiness barrier; unlike ensureSessionHost, never launches a competing host. */
export async function waitForSessionHost(directory: string): Promise<void> {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const host = await descriptor(directory);
    if (host && (await hostHealthy(host))) return;
    await delay(100);
  }
  throw new Error("Session host did not become ready");
}

export async function requestPreviewLaunch(
  host: HostDescriptor,
  target: PreviewTarget,
  recipe?: PreviewRecipe,
  wait = false,
): Promise<PreviewLaunchResult> {
  const path = previewLaunchPath(target) + (wait ? "?wait=1" : "");
  const response = await fetch(`http://127.0.0.1:${host.port}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${host.token}`,
      ...(recipe ? { "content-type": "application/json" } : {}),
    },
    ...(recipe ? { body: JSON.stringify(recipe) } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(PREVIEW_STARTUP_TIMEOUT + 2000),
  });
  const failure = PreviewFailure.safeParse(await response.json().catch(() => null));
  return { status: response.status, ...(failure.success ? { failure: failure.data } : {}) };
}

export async function startPreview(
  directory: string,
  target: PreviewTarget,
  recipe: PreviewRecipe,
) {
  const host = await descriptor(directory);
  if (!host || !(await hostHealthy(host)))
    throw new Error("The Concors session host is not running.");
  return requestPreviewLaunch(host, target, recipe);
}
