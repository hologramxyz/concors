import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { createServer as createTlsServer } from "node:https";
import type { Duplex } from "node:stream";
import { createHash, timingSafeEqual } from "node:crypto";
import { tokenFromRequest, type Principal, type TokenVerifier } from "../managed/auth.ts";
import { encodeIdentity, IDENTITY_HEADER, identityFromPrincipal } from "../access/identity.ts";
import type { ManagedConfig, TlsMaterial } from "../managed/config.ts";
import type { Logger } from "../managed/log.ts";
import { collectMachineResources } from "../managed/resources.ts";
import { createHeartbeat } from "../managed/heartbeat.ts";
import { createAttentionReporter, PromptSenders } from "../managed/attention.ts";
import { createDirectMessages } from "../managed/direct-messages.ts";
import { countHostSessions } from "../managed/sessions.ts";
import { relayManagedSocket } from "./managed-relay.ts";
import { DAEMON_VERSION } from "../version.ts";
import type { Socket } from "node:net";
import type { DaemonConfig } from "../config.ts";
import { WatchLinkRevocations } from "../managed/watch-links.ts";
import {
  ensureSessionHost,
  hostBuild,
  type HostDescriptor,
  type HostLaunch,
} from "./session-host.ts";
import {
  PREVIEW_ACCESS_PATH,
  PREVIEW_AUTH_PATH,
  PREVIEW_RESERVED_PREFIX,
  PreviewSessions,
  previewTarget,
  proxyPreviewHttp,
  proxyPreviewUpgrade,
  servePreviewDenied,
  servePreviewLogin,
} from "./preview-proxy.ts";

export interface ManagedGatewayOptions {
  config: ManagedConfig;
  verifier: TokenVerifier;
  logger: Logger;
  /** Omitted only by tests. The CLI always loads the TLS pair before constructing a gateway. */
  tls?: TlsMaterial;
  heartbeatFetch?: typeof fetch;
  /** Tests only: beat sooner than every 30 seconds. */
  heartbeatIntervalMs?: number;
  /** Tests: how often a dropped connection to the host is retried by the attention reporter. */
  attentionRetryMs?: number;
  /** Bots' direct message tags and session cards (on unless a test turns them off). */
  directMessages?: boolean;
}

/** How long a yes to "may they open this preview?" is kept before the session host is asked again. */
const PREVIEW_GRANT_MS = 5000;

/** Restartable transport only. The detached host is the sole owner of sessions and SQLite. */
export function createPersistentGateway(
  config: DaemonConfig,
  directory: string,
  launch: HostLaunch,
  managed?: ManagedGatewayOptions,
  /**
   * A loopback gateway is reachable by every account on the computer. Given a token (the desktop
   * app makes one each time it starts its gateway), only clients presenting it may connect.
   */
  localToken?: string,
) {
  if (!managed && !["127.0.0.1", "localhost", "::1"].includes(config.host))
    throw new Error(
      "Session gateways must bind to loopback. Use an authenticated tunnel for remote access.",
    );
  // Read once, and only when a host is actually needed: the build its host must be running.
  let build: Promise<string> | null = null;
  let pending: Promise<HostDescriptor> | null = null;
  let closing = false;
  const sockets = new Set<Socket>();
  const host = () =>
    (pending ??= (build ??= hostBuild(launch))
      .then((expected) => ensureSessionHost(directory, launch, expected))
      .finally(() => {
        pending = null;
      }));
  // Watch links turned off lately, from the heartbeat's answer (managed/watch-links.ts).
  const watchLinks = new WatchLinkRevocations();
  const heartbeat = managed
    ? createHeartbeat({
        ...managed.config,
        onRevokedWatchLinks: (links) => watchLinks.revoke(links),
        ...(managed.heartbeatIntervalMs ? { intervalMs: managed.heartbeatIntervalMs } : {}),
        version: DAEMON_VERSION,
        collectResources: collectMachineResources,
        countSessions: async () => countHostSessions(await host()),
        logger: managed.logger,
        ...(managed.heartbeatFetch ? { fetchImpl: managed.heartbeatFetch } : {}),
      })
    : undefined;
  // Who sent each chat's latest prompt, so its push notification reaches them (see attention.ts).
  const senders = new PromptSenders();
  const attention = managed
    ? createAttentionReporter({
        ...managed.config,
        host,
        senders,
        logger: managed.logger,
        ...(managed.heartbeatFetch ? { fetchImpl: managed.heartbeatFetch } : {}),
        ...(managed.attentionRetryMs ? { retryMs: managed.attentionRetryMs } : {}),
      })
    : undefined;
  // Bots' tags in direct messages, and session cards (see direct-messages.ts).
  const directMessages =
    managed && managed.directMessages !== false
      ? createDirectMessages({
          ...managed.config,
          verifier: managed.verifier,
          host,
          logger: managed.logger,
          ...(managed.heartbeatFetch ? { fetchImpl: managed.heartbeatFetch } : {}),
        })
      : undefined;
  const bindHost = managed ? "0.0.0.0" : config.host;
  const bindPort = managed ? managed.config.port : config.port;
  const previews = managed ? new PreviewSessions(managed.verifier) : undefined;

  /** Recent answers that someone may open a preview, so a page's many requests ask once. */
  const previewGrants = new Map<string, number>();
  /**
   * Whether this person may open the preview on `port`. The owner always may; anyone else only
   * what their grants reach, which the session host decides from where the server runs
   * (access/policy.ts `canOpenPreview`). Anything going wrong refuses.
   */
  async function mayOpenPreview(principal: Principal, port: number): Promise<boolean> {
    if (principal.access.kind === "owner") return true;
    // A watch link shows its chat only, never a preview (docs/watch-links.md).
    if (principal.access.link) return false;
    const identity = encodeIdentity(identityFromPrincipal(principal));
    const key = `${port} ${identity}`;
    const now = Date.now();
    if ((previewGrants.get(key) ?? 0) > now) return true;
    try {
      const runtime = await host();
      const response = await fetch(
        `http://127.0.0.1:${runtime.port}${PREVIEW_ACCESS_PATH}?port=${port}`,
        {
          headers: { authorization: `Bearer ${runtime.token}`, [IDENTITY_HEADER]: identity },
          signal: AbortSignal.timeout(5000),
        },
      );
      await response.arrayBuffer();
      if (!response.ok) return false;
    } catch {
      return false;
    }
    for (const [entry, until] of previewGrants) if (until <= now) previewGrants.delete(entry);
    if (previewGrants.size >= 1000) previewGrants.clear();
    previewGrants.set(key, now + PREVIEW_GRANT_MS);
    return true;
  }

  async function authenticate(req: IncomingMessage): Promise<Principal> {
    const token = tokenFromRequest(req);
    if (!token || !managed) throw new Error("Unauthorized");
    const principal = await managed.verifier.verify(token);
    if (!Number.isFinite(principal.expiresAt) || principal.expiresAt <= Date.now())
      throw new Error("Unauthorized");
    // A watch link turned off lately: its tokens stop working here at once, not at expiry.
    if (principal.access.kind === "guest" && watchLinks.revoked(principal.access.link))
      throw new Error("Unauthorized");
    return principal;
  }
  function ownHost(req: IncomingMessage): boolean {
    const header = req.headers.host?.toLowerCase();
    const hostname = managed?.config.hostname;
    return (
      hostname !== undefined &&
      (header === hostname || header === `${hostname}:${req.socket.localPort}`)
    );
  }
  function logConnection(
    principal: Principal,
    connection: IncomingMessage | Duplex | ServerResponse,
  ) {
    const fields = { sub: principal.userId, sid: principal.sessionId };
    managed?.logger.info(fields, "managed client connected");
    connection.once("close", () => managed?.logger.info(fields, "managed client disconnected"));
  }
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    if (managed) {
      const preview = previews && previewTarget(req, managed.config.hostname, bindPort);
      if (previews && preview) {
        const path = new URL(req.url ?? "/", "http://preview").pathname;
        // Concors' own paths never reach the app, signed in or not: the login page there reads
        // access from the link, which must not stay in the address bar of the app's page.
        if (path.startsWith(PREVIEW_RESERVED_PREFIX)) {
          if (path === PREVIEW_AUTH_PATH && req.method === "POST")
            await previews.authorize(req, res);
          else if (req.method === "GET") servePreviewLogin(req, res);
          else res.writeHead(404).end();
          return;
        }
        let principal: Principal;
        try {
          principal = await previews.principal(req);
        } catch {
          if (req.method === "GET") servePreviewLogin(req, res);
          else res.writeHead(401).end();
          return;
        }
        if (!(await mayOpenPreview(principal, preview.port))) {
          servePreviewDenied(res);
          return;
        }
        const expiry = setTimeout(
          () => res.destroy(),
          Math.max(0, principal.expiresAt - Date.now()),
        );
        expiry.unref();
        res.once("close", () => clearTimeout(expiry));
        if (req.headers.expect === "100-continue") res.writeContinue();
        proxyPreviewHttp(req, res, preview);
        return;
      }
      let principal: Principal | undefined;
      const webhook =
        req.method === "POST" &&
        /^\/hooks\/[A-Za-z0-9_-]+(?:\?|$)/.test(req.url ?? "") &&
        ownHost(req);
      if (!webhook && (req.method !== "GET" || req.url !== "/health")) {
        try {
          principal = await authenticate(req);
        } catch {
          res.writeHead(401).end();
          return;
        }
      }
      if (!ownHost(req)) {
        res.writeHead(403).end();
        return;
      }
      // Plain HTTP routes report on the whole machine; people it was shared with use the socket,
      // where every request is checked against their grants.
      if (principal && principal.access.kind !== "owner") {
        res.writeHead(403).end();
        return;
      }
      if (principal || webhook) {
        if (principal) {
          const expiry = setTimeout(
            () => res.destroy(),
            Math.max(0, principal.expiresAt - Date.now()),
          );
          expiry.unref();
          res.once("close", () => clearTimeout(expiry));
        }
        let path: string;
        try {
          path = publicPath(req);
        } catch {
          res.writeHead(404).end();
          return;
        }
        if (closing || req.destroyed || res.destroyed) {
          res.writeHead(503).end();
          return;
        }
        try {
          const runtime = await host();
          if (closing || res.destroyed) return;
          if (principal) logConnection(principal, res);
          const upstream = httpRequest(
            {
              host: "127.0.0.1",
              port: runtime.port,
              path,
              method: req.method,
              headers: managedHeaders(req, runtime),
            },
            (response) => {
              const headers = { ...response.headers };
              delete headers["x-concors-host"];
              res.writeHead(response.statusCode ?? 502, headers);
              response.on("error", () => res.destroy());
              response.pipe(res);
            },
          );
          upstream.setTimeout(5000, () => upstream.destroy());
          upstream.on("error", () => {
            if (!res.headersSent) res.writeHead(502).end();
            else res.destroy();
          });
          res.once("close", () => upstream.destroy());
          req.on("error", () => upstream.destroy());
          if (req.headers.expect === "100-continue") res.writeContinue();
          req.pipe(upstream);
        } catch {
          res.writeHead(503).end();
        }
        return;
      }
    }
    if (req.method !== "GET" || req.url !== "/health") {
      res.writeHead(404).end();
      return;
    }
    try {
      await host();
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ status: "ok", ...(managed ? { version: DAEMON_VERSION } : {}) }));
    } catch {
      res.writeHead(503, { "content-type": "application/json" }).end(
        JSON.stringify({
          status: "reconnecting",
          ...(managed ? { version: DAEMON_VERSION } : {}),
        }),
      );
    }
  };
  const server = managed?.tls ? createTlsServer(managed.tls, handle) : createServer(handle);
  // Node otherwise sends 100 Continue before the request handler can authenticate it.
  if (managed) {
    server.on("checkContinue", handle);
    server.on("checkExpectation", handle);
  }
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.on("upgrade", (req, downstream, head) => {
    downstream.on("error", () => downstream.destroy());
    void upgrade(req, downstream, head).catch(() => downstream.destroy());
  });
  async function upgrade(req: IncomingMessage, downstream: Duplex, head: Buffer) {
    let principal: Principal | undefined;
    if (managed) {
      downstream.pause();
      const preview = previews && previewTarget(req, managed.config.hostname, bindPort);
      if (previews && preview) {
        try {
          principal = await previews.principal(req);
        } catch {
          rejectUpgrade(downstream, 401);
          return;
        }
        if (!(await mayOpenPreview(principal, preview.port))) {
          rejectUpgrade(downstream, 403);
          return;
        }
        const expiry = setTimeout(
          () => downstream.destroy(),
          Math.max(0, principal.expiresAt - Date.now()),
        );
        expiry.unref();
        downstream.once("close", () => clearTimeout(expiry));
        proxyPreviewUpgrade(req, downstream, head, preview, sockets);
        return;
      }
      try {
        principal = await authenticate(req);
      } catch {
        rejectUpgrade(downstream, 401);
        return;
      }
      if (!ownHost(req)) {
        rejectUpgrade(downstream, 403);
        return;
      }
    } else if (localToken && !sameSecret(tokenFromRequest(req), localToken)) {
      rejectUpgrade(downstream, 401);
      return;
    }
    if (
      (managed ? new URL(req.url ?? "/", "http://daemon").pathname !== "/ws" : req.url !== "/ws") ||
      closing
    ) {
      downstream.destroy();
      return;
    }
    downstream.pause();
    void host()
      .then((runtime) => {
        if (closing || downstream.destroyed) return;
        if (managed && principal) {
          // Message-level so access can expire with a close frame, or be renewed in place.
          const authenticated = principal;
          relayManagedSocket({
            req,
            downstream,
            head,
            host: runtime,
            principal: authenticated,
            verifier: managed.verifier,
            senders,
            revocations: watchLinks,
            track: (socket) => {
              sockets.add(socket);
              socket.once("close", () => sockets.delete(socket));
            },
            onConnected: () => logConnection(authenticated, downstream),
          });
          return;
        }
        const upstream = httpRequest({
          host: "127.0.0.1",
          port: runtime.port,
          path: "/ws",
          method: "GET",
          headers: {
            ...withoutIdentity(req.headers),
            host: `127.0.0.1:${runtime.port}`,
            authorization: `Bearer ${runtime.token}`,
          },
        });
        const timer = setTimeout(
          () => upstream.destroy(new Error("Session host connection timed out")),
          5000,
        );
        downstream.once("close", () => upstream.destroy());
        upstream.on("error", () => {
          clearTimeout(timer);
          downstream.destroy();
        });
        upstream.on("response", (response) => {
          clearTimeout(timer);
          response.resume();
          downstream.destroy();
        });
        upstream.on("upgrade", (response, socket, upstreamHead) => {
          clearTimeout(timer);
          if (closing || downstream.destroyed) {
            socket.destroy();
            return;
          }
          sockets.add(socket);
          socket.on("close", () => {
            sockets.delete(socket);
            downstream.destroy();
          });
          socket.on("error", () => downstream.destroy());
          downstream.on("error", () => socket.destroy());
          downstream.once("close", () => socket.destroy());
          const headers = response.rawHeaders.reduce<string[]>((result, value, index, all) => {
            if (index % 2 === 0 && value.toLowerCase() !== "x-concors-host")
              result.push(`${value}: ${all[index + 1]}`);
            return result;
          }, []);
          downstream.write(`HTTP/1.1 101 Switching Protocols\r\n${headers.join("\r\n")}\r\n\r\n`);
          if (upstreamHead.length) downstream.write(upstreamHead);
          if (head.length) socket.write(head);
          // Stream backpressure bounds buffering, including while the client is temporarily slow.
          downstream.pipe(socket).pipe(downstream);
          downstream.resume();
        });
        upstream.end();
      })
      .catch(() => downstream.destroy());
  }
  return {
    async listen(): Promise<string> {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(bindPort, bindHost, () => {
          server.off("error", reject);
          resolve();
        });
      });
      try {
        await host();
      } catch (error) {
        for (const socket of sockets) socket.destroy();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        throw error;
      }
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Gateway did not start");
      heartbeat?.start();
      attention?.start();
      directMessages?.start();
      const hostname = managed ? managed.config.hostname : config.host;
      return `${managed?.tls ? "https" : "http"}://${hostname.includes(":") ? `[${hostname}]` : hostname}:${address.port}`;
    },
    async close(): Promise<void> {
      closing = true;
      heartbeat?.stop();
      await attention?.stop();
      await directMessages?.stop();
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

/** Machine credentials and browser origins terminate here, before the private host. */
function managedHeaders(req: IncomingMessage, runtime: HostDescriptor) {
  const headers: Record<string, string | string[]> = {
    host: `127.0.0.1:${runtime.port}`,
    authorization: `Bearer ${runtime.token}`,
  };
  if (req.method === "POST" && /^\/hooks\/[A-Za-z0-9_-]+(?:\?|$)/.test(req.url ?? "")) {
    headers["x-concors-webhook-secret"] = req.headers.authorization ?? "";
    for (const name of ["idempotency-key", "x-concors-source"]) {
      const value = req.headers[name];
      if (value !== undefined) headers[name] = value;
    }
  }
  for (const name of [
    "content-type",
    "content-length",
    "accept",
    "upgrade",
    "connection",
    "sec-websocket-key",
    "sec-websocket-version",
    "sec-websocket-extensions",
  ]) {
    const value = req.headers[name];
    if (value !== undefined) headers[name] = value;
  }
  return headers;
}

function publicPath(req: IncomingMessage): string {
  const url = new URL(req.url ?? "/", "http://daemon");
  // Never expose the session host's maintenance API using its private credential.
  const decoded = new URL(decodeURIComponent(url.pathname), "http://daemon").pathname;
  if (decoded === "/internal" || decoded.startsWith("/internal/")) throw new Error("Private route");
  url.searchParams.delete("token");
  return url.pathname + url.search;
}

function rejectUpgrade(socket: Duplex, status: 401 | 403) {
  socket.end(
    `HTTP/1.1 ${status} ${status === 401 ? "Unauthorized" : "Forbidden"}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
  const timer = setTimeout(() => socket.destroy(), 1000);
  timer.unref();
  socket.once("close", () => clearTimeout(timer));
}

/** A local client never says who it is: the identity header is the managed gateway's alone. */
function withoutIdentity(headers: IncomingMessage["headers"]): IncomingMessage["headers"] {
  const { [IDENTITY_HEADER]: _identity, ...rest } = headers;
  return rest;
}

/** Compares secrets in constant time; digests first, so their lengths do not leak either. */
function sameSecret(presented: string | null, expected: string): boolean {
  if (!presented) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(presented), digest(expected));
}
