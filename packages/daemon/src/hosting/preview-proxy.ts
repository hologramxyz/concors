import {
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { request as httpsRequest } from "node:https";
import type { Duplex } from "node:stream";
import type { Socket } from "node:net";
import { randomBytes } from "node:crypto";
import { PREVIEW_LOGIN_PATH } from "@concors/protocol";
import type { Principal, TokenVerifier } from "../managed/auth.ts";

export const PREVIEW_AUTH_PATH = PREVIEW_LOGIN_PATH;
/** Paths under here are the gateway's own on every preview host and never reach the app. */
export const PREVIEW_RESERVED_PREFIX = "/__concors/";
const PREVIEW_SCRIPT_PATH = "/__concors/preview-auth.js";
export const PREVIEW_RESTART_PATH = "/__concors/preview-restart";
const COOKIE = "__Host-concors_preview";

export interface PreviewTarget {
  port: number;
  protocol: "http" | "https";
}

export function previewTarget(
  request: IncomingMessage,
  machineHostname: string,
  gatewayPort: number,
): PreviewTarget | null {
  const authority = request.headers.host?.toLowerCase();
  if (!authority) return null;
  const host = authority.endsWith(`:${request.socket.localPort}`)
    ? authority.slice(0, -String(request.socket.localPort).length - 1)
    : authority;
  const suffix = `.${machineHostname.toLowerCase()}`;
  if (!host.endsWith(suffix)) return null;
  const label = host.slice(0, -suffix.length);
  const match = /^(?:(https)-)?(\d{1,5})$/.exec(label);
  const port = Number(match?.[2]);
  if (!match || !Number.isInteger(port) || port < 1 || port > 65535 || port === gatewayPort)
    return null;
  return { port, protocol: match[1] === "https" ? "https" : "http" };
}

/**
 * Signed-in previews. The browser holds only a random session id in its cookie; the access token
 * it was exchanged for stays in the daemon and is verified again on every request, so the preview's
 * own scripts and server never see a credential that also opens the machine.
 */
export class PreviewSessions {
  readonly #sessions = new Map<string, { token: string; expiresAt: number }>();
  readonly #verifier: TokenVerifier;
  readonly #limit: number;
  constructor(verifier: TokenVerifier, limit = 1000) {
    this.#verifier = verifier;
    this.#limit = limit;
  }

  async principal(request: IncomingMessage): Promise<Principal> {
    const id = previewCookie(request);
    const session = id ? this.#sessions.get(id) : undefined;
    if (!id || !session) throw new Error("Unauthorized");
    if (session.expiresAt <= Date.now()) {
      this.#sessions.delete(id);
      throw new Error("Unauthorized");
    }
    const principal = await this.#verifier.verify(session.token);
    if (!Number.isFinite(principal.expiresAt) || principal.expiresAt <= Date.now())
      throw new Error("Unauthorized");
    return principal;
  }

  async authorize(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let token = "";
    for await (const chunk of request) {
      token += String(chunk);
      if (token.length > 8192) {
        response.writeHead(413).end();
        return;
      }
    }
    try {
      const principal = await this.#verifier.verify(token);
      const maxAge = Math.max(0, Math.floor((principal.expiresAt - Date.now()) / 1000));
      if (!maxAge) throw new Error("Expired");
      const id = randomBytes(32).toString("base64url");
      this.#remember(id, { token, expiresAt: principal.expiresAt });
      response.setHeader(
        "set-cookie",
        `${COOKIE}=${id}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`,
      );
      response.writeHead(204).end();
    } catch {
      response.writeHead(401).end();
    }
  }

  #remember(id: string, session: { token: string; expiresAt: number }) {
    const now = Date.now();
    for (const [key, value] of this.#sessions)
      if (value.expiresAt <= now) this.#sessions.delete(key);
    // Oldest first: a flood of sign-ins signs out the earliest previews, not the newest.
    while (this.#sessions.size >= this.#limit)
      this.#sessions.delete(this.#sessions.keys().next().value ?? "");
    this.#sessions.set(id, session);
  }
}

export function servePreviewLogin(request: IncomingMessage, response: ServerResponse): void {
  response.setHeader("cache-control", "no-store");
  response.setHeader("referrer-policy", "no-referrer");
  response.setHeader(
    "content-security-policy",
    "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  );
  if (new URL(request.url ?? "/", "http://preview").pathname === PREVIEW_SCRIPT_PATH) {
    response.writeHead(200, { "content-type": "text/javascript; charset=utf-8" }).end(
      // On the reserved path the page to open comes from the fragment, same-origin only.
      `const p=new URLSearchParams(location.hash.slice(1)),t=p.get('access_token'),m=document.querySelector('[data-message]');let u=location.pathname+location.search;if(location.pathname==='${PREVIEW_AUTH_PATH}'){u='/';try{const d=new URL(p.get('path')||'/',location.origin);if(d.origin===location.origin&&!d.pathname.startsWith('${PREVIEW_RESERVED_PREFIX}'))u=d.pathname+d.search}catch{}}history.replaceState(null,'',u);if(!t){m.textContent='Open this preview from Concors.'}else fetch('${PREVIEW_AUTH_PATH}',{method:'POST',headers:{'content-type':'text/plain'},body:t}).then(r=>{if(!r.ok)throw new Error();location.replace(u)}).catch(()=>{m.textContent='Preview access expired. Open it again from Concors.'});`,
    );
    return;
  }
  response
    .writeHead(401, { "content-type": "text/html; charset=utf-8" })
    .end(
      `<!doctype html><meta name="viewport" content="width=device-width"><title>Concors preview</title><style>body{font:16px system-ui;background:#15151b;color:#eee;max-width:420px;margin:15vh auto;padding:24px}h1{font-size:20px}</style><h1>Concors preview</h1><p data-message>Opening preview…</p><script src="${PREVIEW_SCRIPT_PATH}"></script>`,
    );
}

export function proxyPreviewHttp(
  request: IncomingMessage,
  response: ServerResponse,
  target: PreviewTarget,
  canRestart: () => Promise<boolean>,
): void {
  const upstream = previewRequest(target, {
    path: request.url,
    method: request.method,
    headers: previewHeaders(request, target),
  });
  upstream.on("response", (incoming) => {
    response.writeHead(incoming.statusCode ?? 502, incoming.headers);
    incoming.on("error", () => response.destroy());
    incoming.pipe(response);
  });
  upstream.setTimeout(5000, () => upstream.destroy(new Error("Preview connection timed out")));
  upstream.on("error", async (error: NodeJS.ErrnoException) => {
    if (response.headersSent) {
      response.destroy();
    } else if (!response.destroyed) {
      response.setHeader("cache-control", "no-store");
      response.setHeader("vary", "Accept, Sec-Fetch-Dest");
      if (error.code === "ECONNREFUSED" && wantsPreviewPage(request)) {
        const restartable = await canRestart();
        if (!response.destroyed) servePreviewStopped(response, target, restartable);
      } else {
        response
          .writeHead(502, { "content-type": "text/plain; charset=utf-8" })
          .end("Preview is unavailable.");
      }
    }
  });
  response.once("close", () => upstream.destroy());
  request.on("error", () => upstream.destroy());
  request.pipe(upstream);
}

function wantsPreviewPage(request: IncomingMessage): boolean {
  const destination = request.headers["sec-fetch-dest"];
  return (
    request.method === "GET" &&
    (!destination || destination === "document") &&
    (request.headers.accept?.split(",").some((entry) => {
      const [type, ...parameters] = entry.trim().toLowerCase().split(";");
      return (
        type?.trim() === "text/html" &&
        !parameters.some((parameter) => /^q\s*=\s*0(?:\.0*)?$/.test(parameter.trim()))
      );
    }) ??
      false)
  );
}

export type PreviewFailureReason =
  "unregistered" | "folder" | "command" | "permission" | "exited" | "port" | "protocol" | "machine";

const ASK_AGENT = "Ask the agent in Concors to start the preview again.";

/**
 * What the stopped page says when Restart did not bring the preview back. Each cause names what
 * the person can do about it; only an unknown one falls back to the general sentence.
 */
export function previewFailureMessage(
  target: PreviewTarget,
  reason?: PreviewFailureReason,
  detail?: string,
): string {
  switch (reason) {
    case "unregistered":
      return `The command that started this preview is no longer saved. ${ASK_AGENT}`;
    case "folder":
      return `The project folder this preview ran from is gone. ${ASK_AGENT}`;
    case "command":
      return `The command that starts this preview was not found on the machine. ${ASK_AGENT}`;
    case "permission":
      return "The command that starts this preview is on the machine but is not allowed to run. Ask the agent in Concors to make it executable and start the preview again.";
    case "exited":
      return `The preview stopped while starting${detail ? `: ${detail}${/[.!?…]$/.test(detail) ? "" : "."}` : "."} Ask the agent in Concors to fix it and start the preview again.`;
    case "port":
      return `Port ${target.port} is not answering. Try again in a moment.`;
    case "protocol":
      return `This preview was started over ${target.protocol === "https" ? "http" : "https"}. Open its link again from Concors.`;
    case "machine":
      return "Concors is still starting on this machine. Try again in a moment.";
    default:
      return `Could not start the preview. Try again, or ask the agent in Concors to start it.`;
  }
}

function servePreviewStopped(
  response: ServerResponse,
  target: PreviewTarget,
  restartable: boolean,
): void {
  const nonce = randomBytes(16).toString("base64");
  response.writeHead(503, {
    "content-type": "text/html; charset=utf-8",
    "referrer-policy": "no-referrer",
    "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`,
  }).end(`<!doctype html>
<html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Preview stopped · Concors</title>
<style>
  :root{color-scheme:light dark}
  body{font:16px/1.5 system-ui,sans-serif;margin:0;padding:24px}
  main{max-width:30rem;margin:12vh auto}
  h1{line-height:1.2}
  p{overflow-wrap:anywhere}
  button{font:inherit;font-weight:600;padding:.5rem 1rem;color:white;background:#5142b5;border:0;border-radius:.5rem;cursor:pointer}
  button:disabled{opacity:.65;cursor:wait}
</style>
<main>
  <h1>Preview stopped</h1>
  <p role="status">${restartable ? "Restart the preview server to open this page again." : `Nothing is running on port ${target.port}. Ask the agent in Concors to start the preview again, then reload this page.`}</p>
  ${
    restartable
      ? `<button type="button">Restart</button>
  <script nonce="${nonce}">
    const button = document.querySelector('button');
    const status = document.querySelector('[role="status"]');
    button.addEventListener('click', async () => {
      button.disabled = true;
      status.textContent = 'Starting preview…';
      let signal;
      let message = ${JSON.stringify(previewFailureMessage(target))};
      try {
        signal = AbortSignal.timeout(60_000);
        const options = {method: 'POST', signal};
        let response = await fetch('${PREVIEW_RESTART_PATH}', options);
        while (response.status === 202) {
          status.textContent = 'Still starting preview…';
          response = await fetch('${PREVIEW_RESTART_PATH}?wait=1', options);
        }
        // Whatever answers on the port now is the page to show, and when nothing does, the
        // reloaded page says so without offering a restart that cannot work.
        if (response.status === 204 || response.status === 404) {
          location.reload();
          return;
        }
        if (response.status === 401) {
          status.textContent = 'Preview access expired. Open the link again from Concors.';
          return;
        }
        message = (await response.json()).message || message;
      } catch (error) {
        if (signal?.aborted)
          message = 'The preview took too long to start. Try again, or ask the agent in Concors to start it.';
        else if (error instanceof TypeError)
          message = 'Could not reach your Concors machine. Check your connection, then try again.';
      }
      status.textContent = message;
      button.disabled = false;
    });
  </script>`
      : ""
  }
</main>
</html>`);
}

export function proxyPreviewUpgrade(
  request: IncomingMessage,
  downstream: Duplex,
  head: Buffer,
  target: PreviewTarget,
  sockets: Set<Socket>,
): void {
  downstream.pause();
  const upstream = previewRequest(target, {
    path: request.url,
    method: "GET",
    headers: previewHeaders(request, target),
  });
  const timer = setTimeout(() => upstream.destroy(new Error("Preview connection timed out")), 5000);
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
    if (downstream.destroyed) {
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
      if (index % 2 === 0) result.push(`${value}: ${all[index + 1]}`);
      return result;
    }, []);
    downstream.write(`HTTP/1.1 101 Switching Protocols\r\n${headers.join("\r\n")}\r\n\r\n`);
    if (upstreamHead.length) downstream.write(upstreamHead);
    if (head.length) socket.write(head);
    downstream.pipe(socket).pipe(downstream);
    downstream.resume();
  });
  upstream.end();
}

function previewRequest(
  target: PreviewTarget,
  options: {
    path: string | undefined;
    method: string | undefined;
    headers: IncomingHttpHeaders;
  },
) {
  return (target.protocol === "https" ? httpsRequest : httpRequest)({
    host: "127.0.0.1",
    port: target.port,
    ...options,
    ...(target.protocol === "https" ? { rejectUnauthorized: false } : {}),
  });
}

function previewHeaders(request: IncomingMessage, target: PreviewTarget): IncomingHttpHeaders {
  const headers = { ...request.headers };
  headers.host = `localhost:${target.port}`;
  delete headers.authorization;
  delete headers["sec-websocket-protocol"];
  const cookie = stripPreviewCookie(request.headers.cookie);
  if (cookie) headers.cookie = cookie;
  else delete headers.cookie;
  headers["x-forwarded-host"] = request.headers.host ?? "";
  headers["x-forwarded-proto"] = "https";
  return headers;
}

function previewCookie(request: IncomingMessage): string | null {
  const value = request.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  if (!value || value.length > 8192) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function stripPreviewCookie(value: string | undefined): string | undefined {
  return value
    ?.split(";")
    .map((part) => part.trim())
    .filter((part) => !part.startsWith(`${COOKIE}=`))
    .join("; ");
}
