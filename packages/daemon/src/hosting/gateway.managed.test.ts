import { once } from "node:events";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { WebSocket, WebSocketServer } from "ws";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import { afterEach, expect, it, vi } from "vitest";
import { createDaemonServer } from "../server.ts";
import { DAEMON_VERSION } from "../version.ts";
import { createTokenVerifier } from "../managed/auth.ts";
import { createLogger } from "../managed/log.ts";
import { createPersistentGateway } from "./gateway.ts";
import { ensureSessionHost } from "./session-host.ts";
import { lastLogLine, previewLaunchPath, registerPreviewLaunches } from "./preview-launch.ts";
import { PREVIEW_RESTART_PATH, previewFailureMessage } from "./preview-proxy.ts";

/** Ports whose local probe ends in something other than a refusal or a connection. */
const unreachablePorts = vi.hoisted(() => new Set<number>());
vi.mock(import("node:net"), async (importOriginal) => {
  const net = await importOriginal();
  const connect = ((...args: Parameters<typeof net.connect>) => {
    if (!unreachablePorts.has(args[0] as unknown as number)) return net.connect(...args);
    const socket = new net.Socket();
    queueMicrotask(() =>
      socket.destroy(Object.assign(new Error("unreachable"), { code: "EHOSTUNREACH" })),
    );
    return socket;
  }) as typeof net.connect;
  return { ...net, connect };
});

vi.mock(import("./session-host.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  ensureSessionHost: vi.fn(),
  hostBuild: vi.fn(async () => "test:build"),
}));
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.clearAllMocks();
});
const local = { host: "127.0.0.1", port: 0, logLevel: "silent" } as const;
const launch = { executable: "unused", args: [] };

async function fixture(ttl = "15m") {
  const directory = await mkdtemp(join(tmpdir(), "concors-preview-gateway-"));
  // Windows may briefly hold the gateway files open after the listener closes.
  cleanups.push(() =>
    rm(directory, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }),
  );
  const runtime = createDaemonServer(local, { internalToken: "host-secret" });
  registerPreviewLaunches(runtime.app, directory);
  const forwarded: { url: string; headers: IncomingHttpHeaders }[] = [];
  runtime.app.addHook("onRequest", async (request) => {
    forwarded.push({ url: request.url, headers: request.headers });
  });
  runtime.app.addHook("onSend", async (_req, reply) => {
    reply.header("x-concors-host", "1");
  });
  runtime.app.post("/echo", async (req) => req.body);
  const stop = vi.fn();
  runtime.app.post("/internal/stop", async () => {
    stop();
    return {};
  });
  const hostUrl = new URL(await runtime.listen());
  cleanups.push(() => runtime.close());
  vi.mocked(ensureSessionHost).mockResolvedValue({
    protocol: 1,
    pid: process.pid,
    port: Number(hostUrl.port),
    token: "host-secret",
  });
  const { privateKey, publicKey } = await generateKeyPair("EdDSA");
  const config = {
    machineId: "machine_1",
    hostname: "m-test.concors.app",
    controlPlaneUrl: "https://api.test",
    agentToken: "agent-secret",
    port: 0,
    tlsDir: "/unused",
  };
  const verifier = createTokenVerifier({
    ...config,
    getKey: createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k" }] }),
  });
  const sign = (lifetime: string, subject = "user_1") =>
    new SignJWT({ sub: subject, sid: "session_1", org: "org_1" })
      .setProtectedHeader({ alg: "EdDSA", kid: "k" })
      .setIssuer(config.controlPlaneUrl)
      .setAudience(config.machineId)
      .setIssuedAt()
      .setExpirationTime(lifetime)
      .setJti(crypto.randomUUID())
      .sign(privateKey);
  const token = await sign(ttl);
  const logs: string[] = [];
  const heartbeatFetch = vi.fn<typeof fetch>(async () => new Response("{}"));
  const gateway = createPersistentGateway(local, directory, launch, {
    config,
    verifier,
    logger: createLogger((line) => logs.push(line)),
    heartbeatFetch,
  });
  const advertised = new URL(await gateway.listen());
  cleanups.push(() => gateway.close());
  const url = `http://127.0.0.1:${advertised.port}`;
  const headers = { host: config.hostname, authorization: `Bearer ${token}` };
  await expect.poll(() => heartbeatFetch.mock.calls.length).toBe(1);
  forwarded.length = 0;
  vi.mocked(ensureSessionHost).mockClear();
  return {
    gateway,
    url,
    headers,
    token,
    sign,
    logs,
    forwarded,
    stop,
    heartbeatFetch,
    directory,
    hostUrl,
  };
}

async function refused(
  url: string,
  headers: Record<string, string> = {},
  protocols: string[] = [],
) {
  const ws = new WebSocket(url.replace("http:", "ws:"), protocols, { headers });
  ws.on("error", () => undefined);
  const status = await new Promise<number>((resolve, reject) => {
    ws.once("unexpected-response", (_req, response) => {
      response.resume();
      resolve(response.statusCode!);
      ws.terminate();
    });
    ws.once("open", () => {
      ws.terminate();
      reject(new Error("Unexpected upgrade"));
    });
    ws.once("error", reject);
  });
  return status;
}

it("forwards webhook secrets without a JWT only on the machine's hook path", async () => {
  const f = await fixture();
  const response = await httpFetch(f.url + "/hooks/unknown?source=ci", {
    method: "POST",
    headers: {
      host: f.headers.host,
      authorization: "Bearer webhook-secret",
      "idempotency-key": "abc",
      "x-concors-source": "stream",
      "x-concors-webhook-secret": "spoof",
    },
    body: "payload",
  });
  expect(response.status).toBe(401);
  expect(f.forwarded.find((r) => r.url === "/hooks/unknown?source=ci")?.headers).toMatchObject({
    authorization: "Bearer host-secret",
    "x-concors-webhook-secret": "Bearer webhook-secret",
    "idempotency-key": "abc",
    "x-concors-source": "stream",
  });
  f.forwarded.length = 0;
  expect(
    (
      await httpFetch(f.url + "/echo", {
        method: "POST",
        headers: { host: f.headers.host, authorization: "Bearer webhook-secret" },
        body: "payload",
      })
    ).status,
  ).toBe(401);
  expect(f.forwarded).toHaveLength(0);
  expect(
    (
      await httpFetch(f.url + "/hooks/unknown", {
        method: "GET",
        headers: { host: f.headers.host },
      })
    ).status,
  ).toBe(401);
});

it("expires an already authenticated socket and keeps the private host alive", async () => {
  const f = await fixture("3s");
  const ws = new WebSocket(f.url.replace("http:", "ws:") + "/ws", [`concors.bearer.${f.token}`], {
    headers: { host: f.headers.host },
  });
  cleanups.push(async () => {
    ws.terminate();
  });
  await once(ws, "open");
  const closed = once(ws, "close");
  await closed;
  expect(f.stop).not.toHaveBeenCalled();
  expect((await httpFetch(f.url + "/health", { headers: { host: f.headers.host } })).status).toBe(
    200,
  );
  expect(
    await refused(f.url + "/ws", { host: f.headers.host }, [`concors.bearer.${f.token}`]),
  ).toBe(401);
});

async function handshake(f: Awaited<ReturnType<typeof fixture>>) {
  const ws = new WebSocket(f.url.replace("http:", "ws:") + "/ws", [`concors.bearer.${f.token}`], {
    headers: { host: f.headers.host },
  });
  cleanups.push(async () => {
    ws.terminate();
  });
  const messages: { type: string; [key: string]: unknown }[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(String(data))));
  await once(ws, "open");
  expect(ws.protocol).toBe(`concors.bearer.${f.token}`);
  ws.send(
    JSON.stringify({
      type: "client.hello",
      protocolVersion: "v1",
      client: { kind: "test", name: "gateway", version: "0.0.0" },
    }),
  );
  await expect.poll(() => messages.some((m) => m.type === "daemon.ready")).toBe(true);
  return { ws, messages };
}

it("advertises in-place renewal and extends a socket for the same device", async () => {
  const f = await fixture("3s");
  const { ws, messages } = await handshake(f);
  expect(messages.find((m) => m.type === "daemon.ready")?.["capabilities"]).toContain(
    "auth-refresh",
  );
  const closed = vi.fn();
  ws.on("close", closed);
  ws.send(JSON.stringify({ type: "auth.refresh", token: await f.sign("15m") }));
  await expect
    .poll(() => messages.find((m) => m.type === "auth.refreshed"))
    .toMatchObject({ ok: true, expiresAt: expect.any(Number) });
  await new Promise((resolve) => setTimeout(resolve, 3_500));
  expect(closed).not.toHaveBeenCalled();
  ws.send(JSON.stringify({ type: "workspace.subscribe" }));
  await expect.poll(() => messages.some((m) => m.type === "workspace.snapshot")).toBe(true);
}, 10_000);

it("refuses to renew with another person's token and expires with 4401", async () => {
  const f = await fixture("3s");
  const { ws, messages } = await handshake(f);
  const closed = once(ws, "close");
  ws.send(JSON.stringify({ type: "auth.refresh", token: await f.sign("15m", "user_2") }));
  await expect
    .poll(() => messages.find((m) => m.type === "auth.refreshed"))
    .toEqual({ type: "auth.refreshed", ok: false });
  const [code] = await closed;
  expect(code).toBe(4401);
  expect(f.stop).not.toHaveBeenCalled();
}, 10_000);

it("lets the desktop client renew access without ever leaving the ready state", async () => {
  const f = await fixture("3s");
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint("wss://m-test.concors.app/ws"),
    client: { kind: "test", name: "gateway", version: "0.0.0" },
    protocols: [`concors.bearer.${f.token}`],
    webSocketFactory: (_url, protocols) =>
      new WebSocket(f.url.replace("http:", "ws:") + "/ws", protocols, {
        headers: { host: f.headers.host },
      }) as never,
  });
  cleanups.push(async () => connection.disconnect());
  const states: string[] = [];
  connection.subscribe((state) => states.push(state.status));
  await connection.connect();
  expect(await connection.refreshAuthorization(await f.sign("15m"))).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 3_500));
  expect(states).toEqual(["connecting", "handshaking", "ready"]);
}, 10_000);

it("keeps health open with version and authenticates all other HTTP requests before routing or host discovery", async () => {
  const f = await fixture();
  for (const path of ["/anything", "/internal/stop", "/ws"]) {
    expect(
      (await httpFetch(f.url + path, { method: "POST", headers: { host: f.headers.host } })).status,
    ).toBe(401);
    expect(
      (await httpFetch(f.url + path, { headers: { ...f.headers, authorization: "Bearer bad" } }))
        .status,
    ).toBe(401);
  }
  expect(ensureSessionHost).not.toHaveBeenCalled();
  expect(f.forwarded).toHaveLength(0);
  const health = await httpFetch(f.url + "/health", { headers: { host: f.headers.host } });
  expect(await health.json()).toEqual({ status: "ok", version: DAEMON_VERSION });
});

it("serves agent activity to machine tokens only, from the private host", async () => {
  const f = await fixture();
  for (const headers of [
    { host: f.headers.host },
    { ...f.headers, authorization: "Bearer bad" },
    { ...f.headers, authorization: `Bearer ${await f.sign("15m", "user_1").then((t) => t + "x")}` },
  ])
    expect((await httpFetch(f.url + "/activity", { headers })).status).toBe(401);
  expect(ensureSessionHost).not.toHaveBeenCalled();
  expect(f.forwarded).toHaveLength(0);
  expect(
    (await httpFetch(f.url + "/activity", { headers: { ...f.headers, host: "evil.test" } })).status,
  ).toBe(403);
  const response = await httpFetch(f.url + "/activity", { headers: f.headers });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ busy: false, agents: { working: 0, waiting: 0 } });
  expect(f.forwarded).toEqual([
    expect.objectContaining({
      url: "/activity",
      headers: expect.objectContaining({ authorization: "Bearer host-secret" }),
    }),
  ]);
});

it("rejects every unauthenticated upgrade before inspecting its route or Host", async () => {
  const f = await fixture();
  for (const path of ["/ws", "/wrong-path", "/health", "/internal/stop"]) {
    expect(await refused(f.url + path, { host: "wrong.test" })).toBe(401);
    expect(await refused(f.url + path, { ...f.headers, authorization: "Bearer bad" })).toBe(401);
  }
  expect(await refused(f.url + "/ws", { host: f.headers.host }, ["concors.bearer.bad"])).toBe(401);
  expect(ensureSessionHost).not.toHaveBeenCalled();
  expect(f.forwarded).toHaveLength(0);
});

it("requires the exact machine hostname on health, authenticated requests and upgrades", async () => {
  const f = await fixture();
  for (const host of [
    "evil.test",
    "m-test.concors.app.evil.test",
    "m-test.concors.app:1",
    "127.0.0.1",
  ]) {
    expect((await httpFetch(f.url + "/health", { headers: { host } })).status).toBe(403);
    expect((await httpFetch(f.url + "/echo", { headers: { ...f.headers, host } })).status).toBe(
      403,
    );
    expect(await refused(f.url + "/ws", { ...f.headers, host })).toBe(403);
  }
  expect(ensureSessionHost).not.toHaveBeenCalled();
  const host = `${f.headers.host.toUpperCase()}:${new URL(f.url).port}`;
  expect((await httpFetch(f.url + "/health", { headers: { host } })).status).toBe(200);
});

it.each(["protocol", "header", "query"])(
  "proxies authenticated %s sockets to the unchanged host and logs only principal identity",
  async (method) => {
    const f = await fixture();
    const protocol = `concors.bearer.${f.token}`;
    const headers = {
      host: f.headers.host,
      origin: "https://desktop.example.test",
      ...(method === "header" ? { authorization: f.headers.authorization } : {}),
    };
    const url =
      f.url.replace("http:", "ws:") + "/ws" + (method === "query" ? `?token=${f.token}` : "");
    const ws = new WebSocket(url, method === "protocol" ? ["unrelated", protocol] : [], {
      headers,
    });
    cleanups.push(async () => {
      ws.terminate();
    });
    const messages: { type: string }[] = [];
    ws.on("message", (data) => messages.push(JSON.parse(data.toString())));
    await once(ws, "open");
    expect(ws.protocol).toBe(method === "protocol" ? protocol : "");
    ws.send(
      JSON.stringify({
        type: "client.hello",
        protocolVersion: "v1",
        client: { kind: "test", name: "managed", version: "0.0.0" },
      }),
    );
    await expect.poll(() => messages.some((m) => m.type === "daemon.ready")).toBe(true);
    ws.send(JSON.stringify({ type: "workspace.subscribe" }));
    await expect.poll(() => messages.some((m) => m.type === "workspace.snapshot")).toBe(true);
    expect(f.forwarded).toHaveLength(1);
    expect(f.forwarded[0]).toMatchObject({
      url: "/ws",
      headers: { authorization: "Bearer host-secret" },
    });
    expect(f.forwarded[0]!.headers.origin).toBeUndefined();
    expect(JSON.stringify(f.forwarded)).not.toContain(f.token);
    ws.close();
    await once(ws, "close");
    await expect.poll(() => f.logs.length).toBe(2);
    expect(f.logs.map((line) => JSON.parse(line))).toEqual([
      expect.objectContaining({
        message: "managed client connected",
        sub: "user_1",
        sid: "session_1",
      }),
      expect.objectContaining({
        message: "managed client disconnected",
        sub: "user_1",
        sid: "session_1",
      }),
    ]);
    expect(f.logs.join()).not.toContain(f.token);
  },
);

it("proxies HTTP bodies, strips query credentials and private response headers, and protects maintenance", async () => {
  const f = await fixture();
  const response = await httpFetch(f.url + `/echo?token=${f.token}&keep=yes`, {
    method: "POST",
    headers: { host: f.headers.host, "content-type": "application/json" },
    body: JSON.stringify({ hello: "world" }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ hello: "world" });
  expect(response.headers.get("x-concors-host")).toBeNull();
  expect(f.forwarded[0]).toMatchObject({
    url: "/echo?keep=yes",
    headers: { authorization: "Bearer host-secret" },
  });
  for (const path of ["/internal/stop", "/%69nternal/stop", "/internal%2fstop"]) {
    expect((await httpFetch(f.url + path, { method: "POST", headers: f.headers })).status).toBe(
      404,
    );
  }
  expect(f.stop).not.toHaveBeenCalled();
});

it("authenticates detected preview hosts once, proxies browser traffic and supports HMR sockets", async () => {
  const f = await fixture();
  const seen: IncomingHttpHeaders[] = [];
  const previewServer = createServer((request, response) => {
    seen.push(request.headers);
    response.writeHead(200, { "content-type": "text/html" }).end("<h1>Preview app</h1>");
  });
  const previewSockets = new WebSocketServer({ server: previewServer });
  previewSockets.on("connection", (socket) =>
    socket.on("message", (message) => socket.send(message)),
  );
  await new Promise<void>((resolve) => previewServer.listen(0, "127.0.0.1", resolve));
  cleanups.push(
    () =>
      new Promise<void>((resolve, reject) =>
        previewServer.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  const address = previewServer.address();
  if (!address || typeof address === "string") throw new Error("Preview fixture did not listen");
  const host = `${address.port}.${f.headers.host}`;
  const login = await httpFetch(f.url + "/", { headers: { host } });
  expect(login.status).toBe(401);
  expect(await login.text()).toContain("Opening preview");
  const authorized = await httpFetch(f.url + "/__concors/preview-auth", {
    method: "POST",
    headers: { host, "content-type": "text/plain" },
    body: f.token,
  });
  expect(authorized.status).toBe(204);
  const cookie = authorized.headers.get("set-cookie")!.split(";", 1)[0]!;
  // The cookie names a preview session; it is not the access token and opens nothing else.
  const session = cookie.slice(cookie.indexOf("=") + 1);
  expect(session).not.toContain(f.token);
  expect(
    (
      await httpFetch(f.url + "/echo", {
        headers: { host: f.headers.host, authorization: `Bearer ${session}` },
      })
    ).status,
  ).toBe(401);
  expect(
    (await httpFetch(f.url + "/", { headers: { host, cookie: "__Host-concors_preview=forged" } }))
      .status,
  ).toBe(401);
  // Signed in or not, Concors' own paths stay with the gateway: a link opened there again keeps
  // its access fragment off the app's page.
  const relogin = await httpFetch(f.url + "/__concors/preview-auth", { headers: { host, cookie } });
  expect(relogin.status).toBe(401);
  expect(await relogin.text()).toContain("Opening preview");
  const script = await httpFetch(f.url + "/__concors/preview-auth.js", {
    headers: { host, cookie },
  });
  expect(await script.text()).toContain("access_token");
  expect(
    (await httpFetch(f.url + "/__concors/other", { method: "PUT", headers: { host, cookie } }))
      .status,
  ).toBe(404);
  expect(seen).toHaveLength(0);
  const page = await httpFetch(f.url + "/feature?ready=yes", { headers: { host, cookie } });
  expect(page.status).toBe(200);
  expect(await page.text()).toContain("Preview app");
  expect(seen[0]).toMatchObject({
    host: `localhost:${address.port}`,
    "x-forwarded-host": host,
    "x-forwarded-proto": "https",
  });
  expect(seen[0]?.cookie).toBeUndefined();

  const socket = new WebSocket(f.url.replace("http:", "ws:") + "/hmr", [], {
    headers: { host, cookie },
  });
  cleanups.push(async () => socket.terminate());
  await once(socket, "open");
  socket.send("ready");
  const [message] = await once(socket, "message");
  expect(message.toString()).toBe("ready");
});

it("offers one-click restart only for registered stopped previews and resumes the original URL", async () => {
  const f = await fixture();
  const placeholder = createServer();
  await new Promise<void>((resolve) => placeholder.listen(0, "127.0.0.1", resolve));
  const address = placeholder.address();
  if (!address || typeof address === "string") throw new Error("Preview fixture did not listen");
  const { port } = address;
  await new Promise<void>((resolve) => placeholder.close(() => resolve()));
  const host = `${port}.${f.headers.host}`;
  const authorized = await httpFetch(f.url + "/__concors/preview-auth", {
    method: "POST",
    headers: { host, "content-type": "text/plain" },
    body: f.token,
  });
  const cookie = authorized.headers.get("set-cookie")!.split(";", 1)[0]!;
  const headers = { host, cookie };
  const origin = `http://${host}`;
  const pageUrl = f.url + "/feature?ready=yes";
  const document = { headers: { ...headers, accept: "text/html", "sec-fetch-dest": "document" } };
  const restart = (extraHeaders: Record<string, string> = {}) =>
    httpFetch(f.url + PREVIEW_RESTART_PATH, {
      method: "POST",
      headers: { ...headers, origin, ...extraHeaders },
    });
  const missing = await httpFetch(pageUrl, document);
  expect(missing.status).toBe(503);
  const missingPage = await missing.text();
  expect(missingPage).toContain("Preview stopped");
  expect(missingPage).not.toContain("<button");
  expect((await restart()).status).toBe(404);

  const pidsFile = join(f.directory, "preview-pids");
  const pids = async () => (await readFile(pidsFile, "utf8")).trim().split("\n").map(Number);
  cleanups.push(async () => {
    for (const pid of await pids().catch(() => [])) {
      try {
        process.kill(pid);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    }
  });
  const privatePath = previewLaunchPath({ port, protocol: "http" });
  const recipe = {
    cwd: f.directory,
    name: "Restart test",
    command: [
      process.execPath,
      "-e",
      `
      const {appendFileSync} = require("node:fs");
      require("node:http").createServer((req, res) => res.end(req.url))
        .listen(${port}, "127.0.0.1", () => appendFileSync(${JSON.stringify(pidsFile)}, process.pid + "\\n"));
    `,
    ],
  };
  expect(
    (
      await httpFetch(f.url + privatePath, {
        method: "POST",
        headers: f.headers,
        body: JSON.stringify(recipe),
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await fetch(new URL(privatePath, f.hostUrl), {
        method: "POST",
        headers: { authorization: "Bearer host-secret", "content-type": "application/json" },
        body: JSON.stringify(recipe),
      })
    ).status,
  ).toBe(204);
  const [pid] = await pids();
  process.kill(pid!);
  await expect.poll(async () => (await httpFetch(pageUrl, document)).status).toBe(503);
  const stopped = await httpFetch(pageUrl, document);
  expect(stopped.headers.get("cache-control")).toBe("no-store");
  expect(await stopped.text()).toContain('<button type="button">Restart</button>');
  const api = await httpFetch(pageUrl, { headers: { ...headers, accept: "application/json" } });
  expect(api.status).toBe(502);
  expect(await api.text()).toBe("Preview is unavailable.");
  expect((await restart({ cookie: "" })).status).toBe(401);
  expect((await restart({ origin: "https://another-preview.example" })).status).toBe(403);
  expect((await httpFetch(f.url + PREVIEW_RESTART_PATH, { headers })).status).toBe(405);
  expect(await pids()).toHaveLength(1);

  const [first, second] = await Promise.all([restart(), restart()]);
  expect([first.status, second.status]).toEqual([204, 204]);
  expect(await pids()).toHaveLength(2);
  const reopened = await httpFetch(pageUrl, document);
  expect(reopened.status).toBe(200);
  expect(await reopened.text()).toBe("/feature?ready=yes");

  if (process.platform === "linux") {
    process.kill((await pids())[1]!);
    await expect.poll(async () => (await httpFetch(pageUrl, document)).status).toBe(503);
    const other = createServer((_, res) => res.end("Different project"));
    await new Promise<void>((resolve) => other.listen(port, "127.0.0.1", resolve));
    try {
      expect(await (await httpFetch(pageUrl, document)).text()).toBe("Different project");
    } finally {
      await new Promise<void>((resolve) => other.close(() => resolve()));
    }
    expect(await (await httpFetch(pageUrl, document)).text()).not.toContain("<button");
    expect((await restart()).status).toBe(404);
    expect(await pids()).toHaveLength(2);
  }
});

it("times out and re-enables Restart when the preview never becomes ready", async () => {
  const f = await fixture();
  const placeholder = createServer();
  await new Promise<void>((resolve) => placeholder.listen(0, "127.0.0.1", resolve));
  const address = placeholder.address();
  if (!address || typeof address === "string") throw new Error("Preview fixture did not listen");
  const { port } = address;
  await new Promise<void>((resolve) => placeholder.close(() => resolve()));
  const recipes = join(f.directory, "preview-launches");
  await mkdir(recipes);
  await writeFile(
    join(recipes, `${port}.json`),
    JSON.stringify({
      cwd: f.directory,
      name: "Never ready",
      protocol: "http",
      command: [process.execPath],
    }),
  );
  const host = `${port}.${f.headers.host}`;
  const authorized = await httpFetch(f.url + "/__concors/preview-auth", {
    method: "POST",
    headers: { host, "content-type": "text/plain" },
    body: f.token,
  });
  const cookie = authorized.headers.get("set-cookie")!.split(";", 1)[0]!;
  const response = await httpFetch(f.url + "/", { headers: { host, cookie, accept: "text/html" } });
  const script = (await response.text()).match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error("Stopped page script was not served");

  const deadline = new AbortController();
  const timeout = vi.fn(() => deadline.signal);
  const status = { textContent: "" };
  let onClick: (() => Promise<void>) | undefined;
  const button = {
    disabled: false,
    addEventListener: (_event: string, listener: () => Promise<void>) => {
      onClick = listener;
    },
  };
  let notifyWaiting: () => void = () => undefined;
  const waiting = new Promise<void>((resolve) => {
    notifyWaiting = resolve;
  });
  const reload = vi.fn();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 202 }))
    .mockImplementation((_url: string, { signal }: { signal?: AbortSignal }) => {
      notifyWaiting();
      return new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    });
  runInNewContext(script, {
    AbortSignal: { timeout },
    document: { querySelector: (selector: string) => (selector === "button" ? button : status) },
    fetch,
    location: { reload },
  });
  const clicked = onClick?.();
  await waiting;
  expect(button.disabled).toBe(true);
  expect(status.textContent).toContain("Still starting");
  deadline.abort();
  await Promise.race([clicked, new Promise<void>((resolve) => setImmediate(resolve))]);
  expect(button.disabled).toBe(false);
  expect(status.textContent).toContain("took too long");
  expect(timeout).toHaveBeenCalledOnce();
  expect(reload).not.toHaveBeenCalled();
});

it("says why Restart did not bring the preview back and what to do next", async () => {
  const f = await fixture();
  const placeholder = createServer();
  await new Promise<void>((resolve) => placeholder.listen(0, "127.0.0.1", resolve));
  const address = placeholder.address();
  if (!address || typeof address === "string") throw new Error("Preview fixture did not listen");
  const { port } = address;
  await new Promise<void>((resolve) => placeholder.close(() => resolve()));
  const recipes = join(f.directory, "preview-launches");
  await mkdir(recipes);
  const register = (recipe: { cwd?: string; command: string[] }) =>
    writeFile(
      join(recipes, `${port}.json`),
      JSON.stringify({ cwd: f.directory, name: "Broken", protocol: "http", ...recipe }),
    );
  const host = `${port}.${f.headers.host}`;
  const authorized = await httpFetch(f.url + "/__concors/preview-auth", {
    method: "POST",
    headers: { host, "content-type": "text/plain" },
    body: f.token,
  });
  const cookie = authorized.headers.get("set-cookie")!.split(";", 1)[0]!;
  const restart = async () => {
    const response = await httpFetch(f.url + PREVIEW_RESTART_PATH, {
      method: "POST",
      headers: { host, cookie, origin: `http://${host}` },
    });
    return { status: response.status, message: (await response.json()).message as string };
  };

  await register({
    command: [
      process.execPath,
      "-e",
      'console.error("\\u001b[31mError: Cannot find module vite\\u001b[0m\\n"); process.exit(1)',
    ],
  });
  expect(await restart()).toEqual({
    status: 503,
    message:
      "The preview stopped while starting: Error: Cannot find module vite. Ask the agent in Concors to fix it and start the preview again.",
  });

  await register({ cwd: join(f.directory, "deleted-worktree"), command: [process.execPath] });
  expect((await restart()).message).toContain("project folder this preview ran from is gone");

  await register({ command: [join(f.directory, "no-such-dev-server")] });
  expect((await restart()).message).toContain("was not found on the machine");

  if (process.platform !== "win32") {
    const script = join(f.directory, "dev-server.sh");
    await writeFile(script, "#!/bin/sh\n");
    await chmod(script, 0o644);
    await register({ command: [script] });
    expect((await restart()).message).toBe(
      "The command that starts this preview is on the machine but is not allowed to run. Ask the agent in Concors to make it executable and start the preview again.",
    );
  }

  // A probe that neither connects nor is refused leaves the port's state unknown, and
  // starting a second copy of the command on top of whatever holds it would be worse.
  await register({ command: [process.execPath] });
  unreachablePorts.add(port);
  try {
    expect(await restart()).toEqual({
      status: 503,
      message: previewFailureMessage({ port, protocol: "http" }, "port"),
    });
  } finally {
    unreachablePorts.delete(port);
  }

  vi.mocked(ensureSessionHost).mockRejectedValueOnce(new Error("still reconnecting"));
  expect(await restart()).toEqual({
    status: 503,
    message: "Concors is still starting on this machine. Try again in a moment.",
  });

  // Sign-in that runs out while the session host is starting gets the page's expired message,
  // not a request left without an answer.
  await register({ command: [process.execPath] });
  const resolved = await ensureSessionHost(f.directory, launch);
  vi.mocked(ensureSessionHost).mockClear();
  vi.mocked(ensureSessionHost).mockImplementationOnce(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 16 * 60_000);
    return resolved;
  });
  try {
    const expired = await httpFetch(f.url + PREVIEW_RESTART_PATH, {
      method: "POST",
      headers: { host, cookie, origin: `http://${host}` },
    });
    expect(expired.status).toBe(401);
  } finally {
    vi.useRealTimers();
  }

  // The page shows the sentence it was sent, reloads when the saved command is gone (whatever
  // holds the port now is the page to show), and tells a dropped connection from a refusal.
  await register({ command: [process.execPath] });
  const page = await httpFetch(f.url + "/", { headers: { host, cookie, accept: "text/html" } });
  const html = await page.text();
  // A log line can be one unbroken path or URL, which must wrap inside the page.
  expect(html).toContain("p{overflow-wrap:anywhere}");
  const script = html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error("Stopped page script was not served");
  const click = async (answer: () => Promise<Response>) => {
    const status = { textContent: "" };
    let onClick: (() => Promise<void>) | undefined;
    const button = {
      disabled: false,
      addEventListener: (_event: string, listener: () => Promise<void>) => {
        onClick = listener;
      },
    };
    const reload = vi.fn();
    runInNewContext(script, {
      AbortSignal: { timeout: () => new AbortController().signal },
      document: { querySelector: (selector: string) => (selector === "button" ? button : status) },
      fetch: answer,
      location: { reload },
      TypeError,
    });
    await onClick?.();
    return {
      text: status.textContent,
      disabled: button.disabled,
      reloads: reload.mock.calls.length,
    };
  };
  expect(
    await click(async () =>
      Response.json({ message: "Port 1 is not answering." }, { status: 503 }),
    ),
  ).toEqual({ text: "Port 1 is not answering.", disabled: false, reloads: 0 });
  expect((await click(async () => new Response(null, { status: 404 }))).reloads).toBe(1);
  expect(await click(async () => new Response(null, { status: 401 }))).toEqual({
    text: "Preview access expired. Open the link again from Concors.",
    disabled: true,
    reloads: 0,
  });
  expect((await click(async () => new Response(null, { status: 502 }))).text).toContain(
    "Could not start the preview. Try again, or ask the agent",
  );
  expect((await click(() => Promise.reject(new TypeError("Failed to fetch")))).text).toContain(
    "Could not reach your Concors machine",
  );
});

it("keeps the last line a preview printed and a next step for every cause", () => {
  expect(lastLogLine("ready\n\u001b[31merror\u001b[39m  Port\tbusy\r\n\n")).toBe(
    "error  Port busy",
  );
  expect(lastLogLine("x".repeat(500))).toHaveLength(200);
  expect(lastLogLine("\n")).toBeUndefined();
  const target = { port: 5247, protocol: "http" } as const;
  for (const reason of [
    "unregistered",
    "folder",
    "command",
    "permission",
    "exited",
    "port",
    "protocol",
    "machine",
    undefined,
  ] as const)
    expect(previewFailureMessage(target, reason)).toMatch(/Try again|Ask the agent|Open its link/);
  expect(previewFailureMessage(target, "port")).toContain("Port 5247");
  expect(previewFailureMessage(target, "protocol")).toContain("started over https");
});

it("registers and restarts a preview that is still starting after the initial wait", async () => {
  const f = await fixture();
  const placeholder = createServer();
  await new Promise<void>((resolve) => placeholder.listen(0, "127.0.0.1", resolve));
  const address = placeholder.address();
  if (!address || typeof address === "string") throw new Error("Preview fixture did not listen");
  const { port } = address;
  await new Promise<void>((resolve) => placeholder.close(() => resolve()));
  const host = `${port}.${f.headers.host}`;
  const authorized = await httpFetch(f.url + "/__concors/preview-auth", {
    method: "POST",
    headers: { host, "content-type": "text/plain" },
    body: f.token,
  });
  const cookie = authorized.headers.get("set-cookie")!.split(";", 1)[0]!;
  const restart = (waiting = false) =>
    httpFetch(f.url + PREVIEW_RESTART_PATH + (waiting ? "?wait=1" : ""), {
      method: "POST",
      headers: { host, cookie, origin: `http://${host}` },
    });
  const pidPath = join(f.directory, "slow-preview-pid");
  const readyPath = join(f.directory, "allow-preview-to-listen");
  const privatePath = previewLaunchPath({ port, protocol: "http" });
  const recipe = {
    cwd: f.directory,
    name: "Slow preview",
    command: [
      process.execPath,
      "-e",
      `
      const fs = require("node:fs");
      fs.writeFileSync(${JSON.stringify(pidPath)}, String(process.pid));
      const timer = setInterval(() => {
        if (!fs.existsSync(${JSON.stringify(readyPath)})) return;
        clearInterval(timer);
        require("node:http").createServer((req, res) => res.end("Ready")).listen(${port}, "127.0.0.1");
      }, 25);
      `,
    ],
  };
  const launch = fetch(new URL(privatePath, f.hostUrl), {
    method: "POST",
    headers: { authorization: "Bearer host-secret", "content-type": "application/json" },
    body: JSON.stringify(recipe),
  });
  try {
    await expect.poll(() => readFile(pidPath, "utf8").catch(() => "")).toMatch(/^\d+$/);
    // The same port asked for over the other protocol is told so, not joined to this launch.
    const conflict = await fetch(
      new URL(previewLaunchPath({ port, protocol: "https" }), f.hostUrl),
      {
        method: "POST",
        headers: { authorization: "Bearer host-secret" },
      },
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ reason: "protocol" });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 13_000);
    expect((await launch).status).toBe(202);
    expect(
      JSON.parse(await readFile(join(f.directory, "preview-launches", `${port}.json`), "utf8")),
    ).toMatchObject({ name: recipe.name, protocol: "http" });
    await writeFile(readyPath, "");
    await expect
      .poll(async () => (await fetch(`http://127.0.0.1:${port}`).catch(() => null))?.status)
      .toBe(200);
    vi.useRealTimers();
    // A browser connection alone may beat the host's readiness probe. Wait for
    // the launch to complete before simulating a stop and a second launch.
    expect((await restart(true)).status).toBe(204);
    const initial = await readFile(pidPath, "utf8");
    await rm(readyPath);
    await rm(pidPath);
    process.kill(Number(initial));
    await expect
      .poll(async () => await fetch(`http://127.0.0.1:${port}`).catch(() => null))
      .toBeNull();
    const pending = restart();
    await expect.poll(() => readFile(pidPath, "utf8").catch(() => "")).toMatch(/^\d+$/);
    const next = await readFile(pidPath, "utf8");
    expect(next).not.toBe(initial);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 13_000);
    expect((await pending).status).toBe(202);
    const waiting = restart(true);
    await writeFile(readyPath, "");
    expect((await waiting).status).toBe(204);
    expect(await readFile(pidPath, "utf8")).toBe(next);
    await rm(pidPath);
    process.kill(Number(next));
    await expect
      .poll(async () => await fetch(`http://127.0.0.1:${port}`).catch(() => null))
      .toBeNull();
    expect((await restart(true)).status).toBe(503);
  } finally {
    vi.useRealTimers();
    const pid = await readFile(pidPath, "utf8").catch(() => "");
    if (pid) process.kill(Number(pid));
  }
});

it.each([false, true])(
  "restarts a stopped listener behind a live wrapper (late bind: %s)",
  async (late) => {
    const f = await fixture();
    const placeholder = createServer();
    await new Promise<void>((resolve) => placeholder.listen(0, "127.0.0.1", resolve));
    const address = placeholder.address();
    if (!address || typeof address === "string") throw new Error("Preview fixture did not listen");
    const { port } = address;
    await new Promise<void>((resolve) => placeholder.close(() => resolve()));
    const pidPath = join(f.directory, "preview-wrappers");
    const readyPath = join(f.directory, "allow-wrapper-listen");
    const checkedPath = join(f.directory, "wrapper-readiness-checked");
    const exitedPath = join(f.directory, "wrapper-child-exited");
    const listener = `
    const fs = require("node:fs");
    const timer = setInterval(() => {
      if (${late} && !fs.existsSync(${JSON.stringify(readyPath)})) return;
      clearInterval(timer);
      const server = require("node:http").createServer((_req, res) => res.end());
      server.on("connection", (socket) => {
        let received = false;
        socket.once("data", () => { received = true; });
        socket.once("end", () => { if (!received) fs.writeFileSync(${JSON.stringify(checkedPath)}, "checked"); });
      });
      server.listen(${port}, "127.0.0.1");
    }, 25);
  `;
    const recipe = {
      cwd: f.directory,
      name: "Wrapped preview",
      command: [
        process.execPath,
        "-e",
        `
      const {spawn} = require("node:child_process");
      const child = spawn(process.execPath, ["-e", ${JSON.stringify(listener)}]);
      child.once("exit", () => require("node:fs").writeFileSync(${JSON.stringify(exitedPath)}, String(child.pid)));
      require("node:fs").appendFileSync(${JSON.stringify(pidPath)}, process.pid + " " + child.pid + "\\n");
      setInterval(() => {}, 1000);
    `,
      ],
    };
    const url = new URL(previewLaunchPath({ port, protocol: "http" }), f.hostUrl);
    const authorization = "Bearer host-secret";
    const pairs = async () =>
      (await readFile(pidPath, "utf8"))
        .trim()
        .split("\n")
        .map((line) => line.split(" ").map(Number));
    const stopped = new Set<number>();
    cleanups.push(async () => {
      for (const pid of (await pairs().catch(() => [])).flat()) {
        if (!stopped.has(pid)) process.kill(pid);
      }
    });
    const launched = fetch(url, {
      method: "POST",
      headers: { authorization, "content-type": "application/json" },
      body: JSON.stringify(recipe),
    });
    if (late) {
      await expect.poll(() => pairs().catch(() => [])).toHaveLength(1);
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(Date.now() + 13_000);
        expect((await launched).status).toBe(202);
      } finally {
        vi.useRealTimers();
      }
      await writeFile(readyPath, "");
      await expect
        .poll(async () => (await fetch(`http://127.0.0.1:${port}`).catch(() => null))?.status)
        .toBe(200);
      await expect.poll(() => readFile(checkedPath, "utf8").catch(() => "")).toBe("checked");
      // The listener sees the probe before the gateway finishes recording readiness. Join
      // that launch before killing its child so the next POST really tests a restart.
      const ready = await fetch(url + "?wait=1", { method: "POST", headers: { authorization } });
      expect(ready.status).toBe(204);
      expect(await pairs()).toHaveLength(1);
    } else {
      expect((await launched).status).toBe(204);
    }
    const [[wrapper, child]] = (await pairs()) as [[number, number]];
    process.kill(child);
    stopped.add(child);
    // Windows can acknowledge termination before releasing the port. A timed-out
    // HTTP probe alone does not establish that the first listener has exited.
    await expect.poll(() => readFile(exitedPath, "utf8").catch(() => "")).toBe(String(child));
    await expect
      .poll(async () => {
        const response = await fetch(`http://127.0.0.1:${port}`, {
          signal: AbortSignal.timeout(100),
        }).catch(() => null);
        return response === null;
      })
      .toBe(true);
    expect(process.kill(wrapper, 0)).toBe(true);
    expect((await fetch(url, { method: "POST", headers: { authorization } })).status).toBe(204);
    expect(await pairs()).toHaveLength(2);
  },
  20_000,
);

it("starts a heartbeat after listen using the private host's session snapshot", async () => {
  const f = await fixture();
  const [url, request] = f.heartbeatFetch.mock.calls[0]!;
  expect(url).toBe("https://api.test/api/v1/agent/heartbeat");
  expect(request?.headers).toMatchObject({ authorization: "Bearer machine_1.agent-secret" });
  expect(JSON.parse(request!.body as string)).toMatchObject({
    version: DAEMON_VERSION,
    sessions: 0,
  });
});

it("retains the local loopback guard", () => {
  expect(() => createPersistentGateway({ ...local, host: "0.0.0.0" }, "unused", launch)).toThrow(
    /loopback/,
  );
});

// Node fetch owns Host; use the HTTP client to exercise the gateway's hostname allowlist.
function httpFetch(
  url: string,
  init: { method?: string; headers: Record<string, string>; body?: string },
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, init, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () =>
        resolve(
          new Response(
            [204, 205, 304].includes(response.statusCode!) ? null : Buffer.concat(chunks),
            {
              status: response.statusCode!,
              headers: response.headers as Record<string, string>,
            },
          ),
        ),
      );
    });
    request.on("error", reject);
    request.end(init.body);
  });
}

it("rejects unauthenticated Expect requests before inviting a body", async () => {
  const f = await fixture();
  const continued = vi.fn();
  const status = await new Promise<number>((resolve, reject) => {
    const req = httpRequest(
      f.url + "/echo",
      {
        method: "POST",
        headers: { host: f.headers.host, expect: "100-continue", "content-length": "1000000" },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode!);
      },
    );
    req.on("continue", continued);
    req.on("error", reject);
    req.flushHeaders();
  });
  expect(status).toBe(401);
  expect(continued).not.toHaveBeenCalled();
  expect(ensureSessionHost).not.toHaveBeenCalled();
});
