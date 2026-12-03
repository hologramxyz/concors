import { once } from "node:events";
import { tmpdir } from "node:os";
import { createServer, request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { WebSocket, WebSocketServer } from "ws";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { createDaemonServer } from "../server.ts";
import { DAEMON_VERSION } from "../version.ts";
import { createTokenVerifier } from "../managed/auth.ts";
import { createLogger } from "../managed/log.ts";
import { createPersistentGateway } from "./gateway.ts";
import { ensureSessionHost } from "./session-host.ts";
import { decodeIdentity, IDENTITY_HEADER } from "../access/identity.ts";
import { ProcessInventory } from "../host/processes.ts";

vi.mock("./session-host.ts", () => ({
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

async function fixture(ttl = "15m", options: { heartbeatIntervalMs?: number } = {}) {
  const runtime = createDaemonServer(local, { internalToken: "host-secret" });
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
  const sign = (lifetime: string, subject = "user_1", claims: Record<string, unknown> = {}) =>
    new SignJWT({ sub: subject, sid: "session_1", org: "org_1", ...claims })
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
  const gateway = createPersistentGateway(local, "unused", launch, {
    config,
    verifier,
    logger: createLogger((line) => logs.push(line)),
    heartbeatFetch,
    ...options,
    // Their own tests: managed/direct-messages*.test.ts.
    directMessages: false,
  });
  const advertised = new URL(await gateway.listen());
  cleanups.push(() => gateway.close());
  const url = `http://127.0.0.1:${advertised.port}`;
  const headers = { host: config.hostname, authorization: `Bearer ${token}` };
  await expect.poll(() => heartbeatFetch.mock.calls.length).toBeGreaterThanOrEqual(1);
  forwarded.length = 0;
  vi.mocked(ensureSessionHost).mockClear();
  return { gateway, url, headers, token, sign, logs, forwarded, stop, heartbeatFetch };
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

it("opens a preview to a teammate only when it runs in what was shared with them", async () => {
  const f = await fixture();
  // The preview's server is this test process, so it runs in this folder.
  const previewServer = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" }).end("<h1>Preview app</h1>");
  });
  const previewSockets = new WebSocketServer({ server: previewServer });
  previewSockets.on("connection", (socket) => socket.send("hello"));
  await new Promise<void>((resolve) => previewServer.listen(0, "127.0.0.1", resolve));
  cleanups.push(
    () =>
      new Promise<void>((resolve, reject) =>
        previewServer.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  const address = previewServer.address();
  if (!address || typeof address === "string") throw new Error("Preview fixture did not listen");
  const listenerDirectory = vi
    .spyOn(ProcessInventory.prototype, "listenerDirectory")
    .mockImplementation(async (port) => (port === address.port ? process.cwd() : undefined));
  cleanups.push(async () => listenerDirectory.mockRestore());
  const here = "11111111-1111-4111-8111-111111111111";
  const elsewhere = "22222222-2222-4222-8222-222222222222";
  const owner = new DaemonConnection({
    endpoint: describeDaemonEndpoint("wss://m-test.concors.app/ws"),
    client: { kind: "test", name: "gateway", version: "0.0.0" },
    protocols: [`concors.bearer.${f.token}`],
    webSocketFactory: (_url, protocols) =>
      new WebSocket(f.url.replace("http:", "ws:") + "/ws", protocols, {
        headers: { host: f.headers.host },
      }) as never,
  });
  cleanups.push(async () => owner.disconnect());
  await owner.connect();
  let snapshot: WorkspaceSnapshot | null = null;
  owner.subscribeWorkspace((next) => (snapshot = next));
  await expect.poll(() => snapshot).not.toBeNull();
  for (const [projectId, directory] of [
    [here, process.cwd()],
    [elsewhere, tmpdir()],
  ] as const) {
    const result = await owner.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: snapshot!.epoch,
      operation: { kind: "project.add", projectId, name: projectId.slice(0, 4), directory },
    });
    expect(result.outcome.status).toBe("accepted");
  }
  await expect.poll(() => snapshot!.projects.length).toBe(2);

  const open = async (token: string, port = address.port) => {
    const host = `${port}.${f.headers.host}`;
    const login = await httpFetch(f.url + "/__concors/preview-auth", {
      method: "POST",
      headers: { host, "content-type": "text/plain" },
      body: token,
    });
    expect(login.status).toBe(204);
    const cookie = login.headers.get("set-cookie")!.split(";", 1)[0]!;
    const page = await httpFetch(f.url + "/", { headers: { host, cookie } });
    return { status: page.status, text: await page.text(), host, cookie };
  };
  const watcher = await f.sign("15m", "user_2", {
    name: "Dashk",
    grants: [{ p: here, r: "watch" }],
  });
  const shared = await open(watcher);
  expect(shared.status).toBe(200);
  expect(shared.text).toContain("Preview app");
  const socket = new WebSocket(f.url.replace("http:", "ws:") + "/hmr", [], {
    headers: { host: shared.host, cookie: shared.cookie },
  });
  cleanups.push(async () => socket.terminate());
  const [message] = await once(socket, "message");
  expect(message.toString()).toBe("hello");

  // Shared something else on the machine: the preview stays closed, its socket too.
  const outsider = await f.sign("15m", "user_3", {
    name: "Simone",
    grants: [{ p: elsewhere, r: "admin" }],
  });
  const unshared = await open(outsider);
  expect(unshared.status).toBe(403);
  expect(unshared.text).toContain("not shared with you");
  expect(unshared.text).not.toContain("Preview app");
  expect(await refused(f.url + "/hmr", { host: unshared.host, cookie: unshared.cookie })).toBe(403);

  // Access taken away: the next token carries no grant for it.
  const revoked = await f.sign("15m", "user_2", { name: "Dashk", grants: [] });
  expect((await open(revoked)).status).toBe(403);

  // A guessed address: a port nobody serves answers the same as one not shared.
  const nothing = createServer();
  await new Promise<void>((resolve) => nothing.listen(0, "127.0.0.1", resolve));
  const unused = (nothing.address() as { port: number }).port;
  await new Promise<void>((resolve) => nothing.close(() => resolve()));
  const guessed = await open(watcher, unused);
  expect(guessed.status).toBe(403);
  expect(guessed.text).toContain("not shared with you");

  // The owner opens any preview, as before.
  expect((await open(f.token)).status).toBe(200);
}, 20_000);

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

const GRANTS = [{ p: "11111111-1111-4111-8111-111111111111", r: "watch" }];

it("tells the host who a teammate is, from their token and nothing the client sends", async () => {
  const f = await fixture();
  const guest = await f.sign("15m", "user_2", { name: "Dashk", grants: GRANTS });
  const forged = Buffer.from(
    JSON.stringify({ id: "user_2", name: "Dashk", owner: true, grants: [] }),
  ).toString("base64url");
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint("wss://m-test.concors.app/ws"),
    client: { kind: "test", name: "gateway", version: "0.0.0" },
    protocols: [`concors.bearer.${guest}`],
    webSocketFactory: (_url, protocols) =>
      new WebSocket(f.url.replace("http:", "ws:") + "/ws", protocols, {
        headers: { host: f.headers.host, [IDENTITY_HEADER]: forged },
      }) as never,
  });
  cleanups.push(async () => connection.disconnect());
  connection.subscribeWorkspace(() => undefined);
  await connection.connect();
  const upgrade = f.forwarded.find((entry) => entry.url === "/ws");
  const header = upgrade?.headers[IDENTITY_HEADER];
  expect(typeof header).toBe("string");
  expect(decodeIdentity(header as string)).toEqual({
    person: { id: "user_2", name: "Dashk" },
    owner: false,
    grants: GRANTS,
  });
  await expect.poll(() => connection.access?.you).toEqual({ id: "user_2", name: "Dashk" });
  expect(connection.access?.owner).toBe(false);
}, 10_000);

it("marks the owner's token as the owner's, and a token from before sharing too", async () => {
  const f = await fixture();
  for (const [token, name] of [
    [await f.sign("15m", "user_1", { own: true, name: "Tong" }), "Tong"],
    [f.token, ""],
  ] as const) {
    f.forwarded.length = 0;
    const ws = new WebSocket(f.url.replace("http:", "ws:") + "/ws", [`concors.bearer.${token}`], {
      headers: { host: f.headers.host },
    });
    await once(ws, "open");
    ws.close();
    const header = f.forwarded.find((entry) => entry.url === "/ws")?.headers[IDENTITY_HEADER];
    expect(decodeIdentity(header as string)).toEqual({
      person: { id: "user_1", name, owner: true },
      owner: true,
      grants: [],
    });
  }
});

it("refuses tokens with conflicting access claims", async () => {
  const f = await fixture();
  const conflicting = await f.sign("15m", "user_2", { own: true, grants: GRANTS });
  expect(
    await refused(f.url + "/ws", { host: f.headers.host }, [`concors.bearer.${conflicting}`]),
  ).toBe(401);
});

it("keeps teammates off the plain HTTP routes, which report on the whole machine", async () => {
  const f = await fixture();
  const guest = await f.sign("15m", "user_2", { grants: GRANTS });
  const response = await httpFetch(f.url + "/activity", {
    headers: { host: f.headers.host, authorization: `Bearer ${guest}` },
  });
  expect(response.status).toBe(403);
});

it("reconnects a teammate whose access changed instead of renewing it in place", async () => {
  const f = await fixture();
  const first = await f.sign("15m", "user_2", { grants: GRANTS });
  const ws = new WebSocket(f.url.replace("http:", "ws:") + "/ws", [`concors.bearer.${first}`], {
    headers: { host: f.headers.host },
  });
  await once(ws, "open");
  const replies: unknown[] = [];
  ws.on("message", (data) => replies.push(JSON.parse(String(data))));
  const same = await f.sign("15m", "user_2", { grants: GRANTS });
  ws.send(JSON.stringify({ type: "auth.refresh", token: same }));
  await expect
    .poll(() => replies)
    .toContainEqual(expect.objectContaining({ type: "auth.refreshed", ok: true }));
  const closed = once(ws, "close");
  const revoked = await f.sign("15m", "user_2", {
    grants: [{ ...GRANTS[0], r: "steer" }],
  });
  ws.send(JSON.stringify({ type: "auth.refresh", token: revoked }));
  const [code] = await closed;
  expect(code).toBe(4401);
}, 10_000);

it("lets a watch link read its chat, and cuts it as soon as the link is turned off", async () => {
  const f = await fixture("15m", { heartbeatIntervalMs: 200 });
  const link = "wl8fQ2xYbN4kLm7Pq3Rs";
  const grants = [
    {
      p: "11111111-1111-4111-8111-111111111111",
      s: "22222222-2222-4222-8222-222222222222",
      r: "watch",
    },
  ];
  const token = await f.sign("5m", "user_3", { name: "Simone", grants, link });
  const ws = new WebSocket(f.url.replace("http:", "ws:") + "/ws", [`concors.bearer.${token}`], {
    headers: { host: f.headers.host },
  });
  cleanups.push(async () => {
    ws.terminate();
  });
  await once(ws, "open");
  const header = f.forwarded.find((entry) => entry.url === "/ws")?.headers[IDENTITY_HEADER];
  expect(decodeIdentity(header as string)).toEqual({
    person: { id: "user_3", name: "Simone" },
    owner: false,
    grants,
    channel: "link",
  });
  // A watch link never opens the machine's plain HTTP routes.
  const http = await httpFetch(f.url + "/activity", {
    headers: { host: f.headers.host, authorization: `Bearer ${token}` },
  });
  expect(http.status).toBe(403);

  const closed = once(ws, "close");
  f.heartbeatFetch.mockImplementation(
    async () => new Response(JSON.stringify({ revokedWatchLinks: [link] })),
  );
  const [code] = await closed;
  expect(code).toBe(4401);
  // Its token stops working here at once, not when it expires.
  expect(await refused(f.url + "/ws", { host: f.headers.host }, [`concors.bearer.${token}`])).toBe(
    401,
  );
}, 10_000);
