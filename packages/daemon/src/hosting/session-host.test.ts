import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DAEMON_VERSION } from "../version.ts";
import {
  ensureSessionHost,
  hostBuild,
  stopSessionHost,
  waitForSessionHost,
} from "./session-host.ts";

vi.mock("node:child_process", { spy: true });

const cli = fileURLToPath(new URL("../cli.ts", import.meta.url));
const launch = {
  executable: process.execPath,
  args: [cli, "session-host", "--log-level", "silent"],
};
const directories: string[] = [];

afterEach(async () => {
  vi.useRealTimers();
  for (const directory of directories.splice(0)) {
    await stopSessionHost(directory).catch(() => undefined);
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  vi.restoreAllMocks();
});

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "concors-host-build-"));
  directories.push(directory);
  return directory;
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function mockHostLaunch() {
  const child = Object.assign(new EventEmitter(), {
    connected: true,
    disconnect: vi.fn(),
    unref: vi.fn(),
    exitCode: null as number | null,
  });
  const spawned = new Promise<void>((resolve) => {
    vi.mocked(spawn).mockImplementationOnce(() => {
      resolve();
      return child as unknown as ChildProcess;
    });
  });
  return { child, spawned };
}

async function mockHealthyHost(directory: string) {
  const host = { protocol: 1, port: 12345, token: "a".repeat(64), pid: 12345, build: "test" };
  await mkdir(join(directory, "session-host"));
  await writeFile(join(directory, "session-host", "host.json"), JSON.stringify(host));
  const health = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status: 401 }));
  health.mockResolvedValueOnce(new Response(null, { headers: { "x-concors-host": "1" } }));
  return { host, health };
}

describe("hostBuild", () => {
  it("changes when the daemon's code changes, even at the same version", async () => {
    const directory = await fixture();
    const copy = join(directory, "cli.ts");
    await cp(cli, copy);
    const same = await hostBuild({ ...launch, args: [copy, "session-host"] });
    expect(same).toBe(await hostBuild(launch));

    await writeFile(copy, `${await readFile(cli, "utf8")}\n// rebuilt\n`);
    const rebuilt = await hostBuild({ ...launch, args: [copy, "session-host"] });
    // The version alone would have missed this: it is identical on both sides.
    expect(rebuilt).not.toBe(same);
    expect(rebuilt.startsWith(`${DAEMON_VERSION}:`)).toBe(true);
  });

  it("falls back to the version rather than forcing endless replacements", async () => {
    expect(await hostBuild({ executable: "/missing/daemon", args: [] })).toBe(
      `${DAEMON_VERSION}:unknown`,
    );
  });
});

describe("ensureSessionHost", () => {
  it("checks the published host on the readiness signal and releases the IPC channel", async () => {
    const directory = await fixture();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { child, spawned } = mockHostLaunch();
    const pending = ensureSessionHost(directory, launch, "test");
    await spawned;
    const { host, health } = await mockHealthyHost(directory);
    child.emit("message", "session-host-ready");

    expect(await pending).toEqual(host);
    expect(health).toHaveBeenCalledWith("http://127.0.0.1:12345/health", {
      headers: { authorization: `Bearer ${host.token}` },
      signal: expect.any(AbortSignal),
    });
    expect(child.disconnect).toHaveBeenCalledOnce();
    expect(child.unref).toHaveBeenCalledOnce();
  });

  it("falls back to checking the descriptor when no readiness signal arrives", async () => {
    const directory = await fixture();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { child, spawned } = mockHostLaunch();
    const pending = ensureSessionHost(directory, launch, "test");
    await spawned;
    const { host } = await mockHealthyHost(directory);

    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toEqual(host);
    expect(child.disconnect).toHaveBeenCalledOnce();
  });

  it("reports startup failure when the child exits unsuccessfully before signaling", async () => {
    const directory = await fixture();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { child, spawned } = mockHostLaunch();
    const pending = ensureSessionHost(directory, launch, "test");
    await spawned;
    child.exitCode = 1;
    child.emit("exit", 1, null);
    await expect(pending).rejects.toThrow("Session host could not start.");
    expect(child.disconnect).toHaveBeenCalledOnce();
  });

  it("signals only after the session host has published its descriptor", async () => {
    const directory = await fixture();
    const env: NodeJS.ProcessEnv = { ...process.env, CONCORS_DATA_DIR: directory };
    const host = spawn(launch.executable, launch.args, {
      env,
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    const exited = new Promise<void>((resolve) => host.once("exit", () => resolve()));
    try {
      const ready = new Promise((resolve, reject) => {
        host.once("message", resolve);
        host.once("error", reject);
        host.once("exit", (code) => reject(new Error(`Session host exited: ${code}`)));
      });
      expect(await ready).toBe("session-host-ready");
      const published = JSON.parse(
        await readFile(join(directory, "session-host", "host.json"), "utf8"),
      );
      expect(published).toMatchObject({ pid: host.pid });
    } finally {
      if (host.connected) host.disconnect();
      host.kill("SIGTERM");
      await exited;
    }
  });

  it("keeps a host started directly by the service manager", async () => {
    const directory = await fixture();
    const env: NodeJS.ProcessEnv = { ...process.env, CONCORS_DATA_DIR: directory };
    delete env["CONCORS_HOST_BUILD"];
    const service = spawn(launch.executable, launch.args, { env, stdio: "ignore" });
    const exited = new Promise<void>((resolve) => service.once("exit", () => resolve()));
    try {
      await waitForSessionHost(directory);
      const current = await ensureSessionHost(directory, launch);
      expect(current.pid).toBe(service.pid);
      expect(current.build).toBe(await hostBuild(launch));
    } finally {
      service.kill("SIGTERM");
      await exited;
    }
  });

  it("keeps the running host when the build is unchanged", async () => {
    const directory = await fixture();
    const first = await ensureSessionHost(directory, launch);
    const second = await ensureSessionHost(directory, launch);
    expect(second.pid).toBe(first.pid);
    expect(second.build).toBe(await hostBuild(launch));
  });

  it("replaces a host left behind by a previous build", async () => {
    const directory = await fixture();
    const previous = await ensureSessionHost(directory, launch, "0.3.0:previousbuild");
    expect(previous.build).toBe("0.3.0:previousbuild");

    const current = await ensureSessionHost(directory, launch);
    expect(current.pid).not.toBe(previous.pid);
    expect(current.build).toBe(await hostBuild(launch));
    await expect.poll(() => alive(previous.pid)).toBe(false);
  });

  it("stops a host only once it has released the runtime to a successor", async () => {
    const directory = await fixture();
    const host = await ensureSessionHost(directory, launch);
    await stopSessionHost(directory);
    // A host started now claims the runtime only if the lock is gone or its owner has exited.
    expect(!alive(host.pid) || !existsSync(join(directory, "session-host"))).toBe(true);
  });

  it("replaces a host from before builds were recorded", async () => {
    const directory = await fixture();
    const previous = await ensureSessionHost(directory, launch);
    const descriptor = join(directory, "session-host", "host.json");
    const { build: _build, ...withoutBuild } = JSON.parse(await readFile(descriptor, "utf8")) as {
      build?: string;
    };
    await writeFile(descriptor, JSON.stringify(withoutBuild));

    const current = await ensureSessionHost(directory, launch);
    expect(current.pid).not.toBe(previous.pid);
    expect(current.build).toBeDefined();
  });
});
