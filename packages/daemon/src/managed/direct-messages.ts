import { randomUUID } from "node:crypto";
import {
  AgentInfoSchema,
  BOTS_CAPABILITY,
  BotResultSchema,
  PROTOCOL_VERSION,
  dmCardStatus,
  type AgentInfo,
  type BotTagAnswer,
  type BotTagOperation,
  type DmCardStatus,
} from "@concors/protocol";
import { WebSocket, type RawData } from "ws";
import { z } from "zod";
import {
  encodeIdentity,
  identityFromPrincipal,
  IDENTITY_HEADER,
  type Identity,
} from "../access/identity.ts";
import type { HostDescriptor } from "../hosting/session-host.ts";
import { DAEMON_VERSION } from "../version.ts";
import type { TokenVerifier } from "./auth.ts";
import type { Logger } from "./log.ts";

/*
 * Direct messages, from the machine's side (docs/direct-messages.md). Conversations live on the
 * control plane; this machine only answers its bots' tags and keeps session cards live.
 *
 * It runs in the gateway beside the heartbeat, with the machine's own credential, and only ever
 * calls out: one inbox request held open up to 25 seconds, answered at once when a bot here is
 * tagged. A machine behind NAT or reached through the relay works the same.
 *
 * - **Tags.** Each carries a machine token minted for the person who tagged. It is verified here
 *   like any device's, and the bot is asked to answer on a session host connection carrying that
 *   person's identity, marked as a direct message (`channel: "dm"`): the policy lets such a
 *   connection do nothing but that, and the bot reaches only what that person may open.
 * - **Cards.** The inbox names the chats session cards show; their name, status and changed files
 *   are reported whenever they change. Only identifiers and those three things leave the machine.
 * - **Names kept with shares.** The inbox also names the workspaces and chats shared on this
 *   machine. When one is renamed, its new name is reported, so people it is shared with see it
 *   while the machine is off (docs/sharing.md). A chat made Only me is not reported.
 */

const InboxSchema = z.object({
  tags: z.array(
    z.object({
      id: z.string().uuid(),
      conversationId: z.string().uuid(),
      conversationName: z.string(),
      botId: z.string().uuid(),
      text: z.string(),
      by: z.object({ kind: z.enum(["person", "bot"]), name: z.string() }),
      tagger: z.object({ userId: z.string(), name: z.string() }),
      token: z.string(),
      context: z.array(z.object({ author: z.string(), body: z.string() })),
      members: z.array(z.object({ kind: z.enum(["person", "bot"]), name: z.string() })),
    }),
  ),
  cards: z.array(z.object({ projectId: z.string(), sessionId: z.string() })),
  /** Absent from control planes that keep no names with shares. */
  shares: z
    .object({ workspaces: z.array(z.string()), chats: z.array(z.string()) })
    .default({ workspaces: [], chats: [] }),
});
export type DirectMessageInbox = z.input<typeof InboxSchema>;

/** What the follower hears from the session host. */
export interface HostFollower {
  agent(agent: AgentInfo): void;
  /** Every workspace's id and name, again whenever one changes. */
  workspaces(workspaces: readonly { id: string; name: string }[]): void;
}

export interface CardReport {
  sessionId: string;
  /** Where the chat is now: the control plane decides who sees the card by it. */
  projectId: string;
  name: string;
  status: DmCardStatus;
  filesChanged: number;
  onlyMe: { owner: true } | { userId: string } | null;
}

/** What a session card says about a chat. */
export function cardReport(agent: AgentInfo): CardReport {
  return {
    sessionId: agent.id,
    projectId: agent.projectId,
    name: (agent.paneName ?? agent.tabName ?? agent.name).slice(0, 200),
    status: dmCardStatus(agent),
    filesChanged: agent.changes?.files ?? 0,
    onlyMe: agent.onlyMe
      ? agent.createdBy && !agent.createdBy.owner
        ? { userId: agent.createdBy.id }
        : { owner: true }
      : null,
  };
}

export interface DirectMessagesOptions {
  controlPlaneUrl: string;
  machineId: string;
  agentToken: string;
  verifier: TokenVerifier;
  host: () => Promise<HostDescriptor>;
  logger: Logger;
  fetchImpl?: typeof fetch;
  /** Asks the session host's bot to answer, as `identity`. Tests replace it. */
  answer?: (identity: Identity, operation: BotTagOperation) => Promise<BotTagAnswer>;
  /** Follows the host's chats and workspace names. Tests replace it. */
  follow?: (on: HostFollower) => { stop(): void };
  /** Waits between failed inbox requests (tests shorten). */
  retryMs?: number;
}

const WAIT_SECONDS = 25;
const REQUEST_TIMEOUT_MS = 40_000;
const ANSWER_TIMEOUT_MS = 12 * 60 * 1000;
const CONCURRENT_TAGS = 4;

export function createDirectMessages(options: DirectMessagesOptions) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const agentBase = `${options.controlPlaneUrl}/api/v1/agent`;
  const base = `${agentBase}/dm`;
  const authorization = `Bearer ${options.machineId}.${options.agentToken}`;
  const answer = options.answer ?? ((identity, op) => askHost(options.host, identity, op));
  let stopped = true;
  let controller: AbortController | undefined;
  let loop: Promise<void> | undefined;
  const working = new Set<string>();
  const jobs = new Set<Promise<void>>();
  /** Chats cards show, and what was last reported about each. */
  const watched = new Set<string>();
  const reported = new Map<string, string>();
  const latest = new Map<string, AgentInfo>();
  let following: { stop(): void } | undefined;
  let flush: ReturnType<typeof setTimeout> | undefined;
  /** What is shared on this machine, the latest workspace names, and the names last reported. */
  let shared = { workspaces: new Set<string>(), chats: new Set<string>() };
  let workspaceNames = new Map<string, string>();
  const reportedNames = new Map<string, string>();

  async function post(path: string, body: unknown) {
    const response = await fetchImpl(
      path.startsWith("/shares/") ? `${agentBase}${path}` : `${base}${path}`,
      {
        method: "POST",
        headers: { authorization, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      },
    );
    await response.arrayBuffer();
    if (!response.ok && response.status !== 404)
      throw new Error(`control plane ${response.status}`);
  }

  async function handle(tag: DirectMessageInbox["tags"][number]) {
    let result: BotTagAnswer;
    try {
      const principal = await options.verifier.verify(tag.token);
      // The token must be for the person the tag names; anything else is not answered.
      if (principal.userId !== tag.tagger.userId || principal.expiresAt <= Date.now())
        throw new Error("tag token does not match");
      const identity: Identity = { ...identityFromPrincipal(principal), channel: "dm" };
      result = await answer(identity, {
        kind: "answer-tag",
        tagId: tag.id,
        botId: tag.botId,
        conversationId: tag.conversationId,
        conversationName: tag.conversationName.slice(0, 200),
        text: tag.text.slice(0, 16000),
        by: { kind: tag.by.kind, name: tag.by.name.slice(0, 120) },
        context: tag.context.slice(-40).map((m) => ({
          author: m.author.slice(0, 120),
          body: m.body.slice(0, 4000),
        })),
        members: tag.members
          .slice(0, 64)
          .map((m) => ({ kind: m.kind, name: m.name.slice(0, 120) })),
      });
    } catch (error) {
      options.logger.warn(
        { tagId: tag.id, err: error instanceof Error ? error.message : "" },
        "tag not answered",
      );
      result = { status: "failed", text: "I could not answer on my machine just now." };
    }
    await post(`/tags/${tag.id}/answer`, {
      status: result.status,
      text: result.text.slice(0, 16000),
    });
  }

  function start(tag: DirectMessageInbox["tags"][number]) {
    if (working.has(tag.id)) return;
    working.add(tag.id);
    const job = handle(tag)
      .catch(() => options.logger.warn({ tagId: tag.id }, "tag answer could not be posted"))
      .finally(() => {
        working.delete(tag.id);
        jobs.delete(job);
      });
    jobs.add(job);
  }

  function watch(inbox: z.infer<typeof InboxSchema>) {
    for (const card of inbox.cards) watched.add(card.sessionId);
    shared = { workspaces: new Set(inbox.shares.workspaces), chats: new Set(inbox.shares.chats) };
    if ((watched.size || shared.workspaces.size || shared.chats.size) && !following) {
      following = (options.follow ?? ((on) => followHost(options.host, on)))({
        agent(agent) {
          latest.set(agent.id, agent);
          if (watched.has(agent.id) || shared.chats.has(agent.id)) schedule();
        },
        workspaces(workspaces) {
          workspaceNames = new Map(workspaces.map((item) => [item.id, item.name]));
          schedule();
        },
      });
    }
    schedule();
  }

  function schedule() {
    if (flush || stopped) return;
    flush = setTimeout(() => {
      flush = undefined;
      void report();
    }, 1000);
    flush.unref?.();
  }

  async function report() {
    await reportCards();
    await reportNames();
  }

  async function reportNames() {
    const workspaces: { projectId: string; name: string }[] = [];
    const chats: { sessionId: string; name: string }[] = [];
    for (const projectId of shared.workspaces) {
      const name = workspaceNames.get(projectId)?.trim().slice(0, 200);
      if (name && reportedNames.get(projectId) !== name) workspaces.push({ projectId, name });
    }
    for (const sessionId of shared.chats) {
      const agent = latest.get(sessionId);
      // An Only me chat is nobody else's to see, so its name stays here.
      const name = agent && !agent.onlyMe ? agent.name.trim().slice(0, 200) : "";
      if (name && reportedNames.get(sessionId) !== name) chats.push({ sessionId, name });
    }
    if (!workspaces.length && !chats.length) return;
    try {
      await post("/shares/names", { workspaces, chats });
      for (const item of workspaces) reportedNames.set(item.projectId, item.name);
      for (const item of chats) reportedNames.set(item.sessionId, item.name);
    } catch {
      // Tried again on the next change, or after the next inbox.
    }
  }

  async function reportCards() {
    const changed: CardReport[] = [];
    for (const sessionId of watched) {
      const agent = latest.get(sessionId);
      if (!agent) continue;
      const card = cardReport(agent);
      const key = JSON.stringify(card);
      if (reported.get(sessionId) !== key) changed.push(card);
    }
    if (!changed.length) return;
    try {
      await post("/cards", { sessions: changed });
      for (const card of changed) reported.set(card.sessionId, JSON.stringify(card));
    } catch {
      // Tried again on the next change, or after the next inbox.
    }
  }

  async function run() {
    let failures = 0;
    while (!stopped) {
      controller = new AbortController();
      try {
        const busy = jobs.size >= CONCURRENT_TAGS;
        const response = await fetchImpl(`${base}/inbox?wait=${busy ? 0 : WAIT_SECONDS}`, {
          headers: { authorization },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        });
        if (response.status === 404) {
          // A control plane without direct messages: ask again much later.
          await response.arrayBuffer();
          await pause(5 * 60_000);
          continue;
        }
        if (!response.ok) throw new Error(`inbox ${response.status}`);
        const inbox = InboxSchema.parse(await response.json());
        failures = 0;
        for (const tag of inbox.tags) start(tag);
        watch(inbox);
        if (busy) await Promise.race([...jobs, pause(5000)]);
      } catch {
        if (stopped) return;
        failures += 1;
        if (failures === 1 || failures % 10 === 0)
          options.logger.warn({ failures }, "direct messages inbox unavailable");
        await pause(Math.min((options.retryMs ?? 5000) * failures, 60_000));
      }
    }
  }

  function pause(ms: number) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      timer.unref?.();
      controller?.signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      loop = run();
    },
    async stop() {
      stopped = true;
      controller?.abort();
      clearTimeout(flush);
      following?.stop();
      following = undefined;
      await loop;
      await Promise.allSettled(jobs);
    },
  };
}

/** One session host connection, as the given person, for one answer. */
async function askHost(
  host: () => Promise<HostDescriptor>,
  identity: Identity,
  operation: BotTagOperation,
): Promise<BotTagAnswer> {
  const descriptor = await host();
  const requestId = randomUUID();
  return new Promise<BotTagAnswer>((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${descriptor.port}/ws`, {
      headers: {
        authorization: `Bearer ${descriptor.token}`,
        [IDENTITY_HEADER]: encodeIdentity(identity),
      },
      handshakeTimeout: 5000,
    });
    const timer = setTimeout(() => {
      socket.terminate();
      reject(new Error("The bot took too long to answer."));
    }, ANSWER_TIMEOUT_MS);
    timer.unref();
    const finish = (error?: Error, answer?: BotTagAnswer) => {
      clearTimeout(timer);
      socket.close();
      if (answer) resolve(answer);
      else reject(error ?? new Error("The session host closed the connection."));
    };
    socket.on("open", () =>
      socket.send(
        JSON.stringify({
          type: "client.hello",
          capabilities: [BOTS_CAPABILITY, "agent-providers-v2"],
          protocolVersion: PROTOCOL_VERSION,
          client: { kind: "cli", name: "concors-direct-messages", version: DAEMON_VERSION },
        }),
      ),
    );
    socket.on("message", (data: RawData) => {
      const text = data.toString();
      if (/^\s*\{\s*"type"\s*:\s*"daemon\.ready"/.test(text)) {
        socket.send(JSON.stringify({ type: "workspace.subscribe" }));
        socket.send(JSON.stringify({ type: "bot.request", requestId, operation }));
        return;
      }
      if (!/^\s*\{\s*"type"\s*:\s*"(bot\.result|error)"/.test(text.slice(0, 64))) return;
      try {
        const parsed = JSON.parse(text) as { type: string };
        if (parsed.type === "error") return finish(new Error("The session host refused the tag."));
        const result = BotResultSchema.parse(parsed);
        if (result.requestId !== requestId) return;
        if (result.outcome.status === "error") return finish(new Error(result.outcome.message));
        finish(undefined, result.outcome.answer ?? { status: "failed", text: "No answer." });
      } catch (error) {
        finish(error instanceof Error ? error : new Error("Unreadable answer"));
      }
    });
    socket.on("error", (error) => finish(error));
    socket.on("close", () => finish());
  });
}

/** Who follows chats for session cards: nobody's grants, and only the `cards` channel's reach. */
const CARDS_IDENTITY: Identity = {
  person: { id: "concors-session-cards", name: "Session cards" },
  owner: false,
  grants: [],
  channel: "cards",
};

/** Follows every chat's state, and workspace names, on the session host, reconnecting when it drops. */
function followHost(host: () => Promise<HostDescriptor>, on: HostFollower): { stop(): void } {
  let stopped = false;
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const again = () => {
    if (stopped) return;
    retry = setTimeout(() => void connect(), 5000);
    retry.unref();
  };
  async function connect() {
    let descriptor: HostDescriptor;
    try {
      descriptor = await host();
    } catch {
      return again();
    }
    if (stopped) return;
    const next = new WebSocket(`ws://127.0.0.1:${descriptor.port}/ws`, {
      headers: {
        authorization: `Bearer ${descriptor.token}`,
        // Listens only, but sees every chat's state, so a card of an Only me chat says whose it
        // is (access/policy.ts, the `cards` channel).
        [IDENTITY_HEADER]: encodeIdentity(CARDS_IDENTITY),
      },
      handshakeTimeout: 5000,
    });
    socket = next;
    next.on("open", () =>
      next.send(
        JSON.stringify({
          type: "client.hello",
          capabilities: ["agent-providers-v2"],
          protocolVersion: PROTOCOL_VERSION,
          client: { kind: "cli", name: "concors-session-cards", version: DAEMON_VERSION },
        }),
      ),
    );
    next.on("message", (data: RawData) => {
      const text = data.toString();
      if (/^\s*\{\s*"type"\s*:\s*"daemon\.ready"/.test(text)) {
        next.send(JSON.stringify({ type: "workspace.subscribe" }));
        return;
      }
      const head = text.slice(0, 64);
      try {
        if (/^\s*\{\s*"type"\s*:\s*"agent\.state"/.test(head))
          on.agent(AgentInfoSchema.parse((JSON.parse(text) as { agent: unknown }).agent));
        else if (/^\s*\{\s*"type"\s*:\s*"workspace\.snapshot"/.test(head)) {
          const { snapshot } = JSON.parse(text) as {
            snapshot: { projects?: { id?: unknown; name?: unknown }[] };
          };
          on.workspaces(
            (snapshot.projects ?? []).flatMap((project) =>
              typeof project.id === "string" && typeof project.name === "string"
                ? [{ id: project.id, name: project.name }]
                : [],
            ),
          );
        }
        // The whole list comes again when a chat changes who sees it (made Only me, say).
        else if (/^\s*\{\s*"type"\s*:\s*"agent\.list"/.test(head))
          for (const agent of (JSON.parse(text) as { agents: unknown[] }).agents) {
            const parsed = AgentInfoSchema.safeParse(agent);
            if (parsed.success) on.agent(parsed.data);
          }
      } catch {
        // A message this version cannot read is skipped.
      }
    });
    next.on("error", () => next.terminate());
    next.on("close", () => {
      if (socket === next) socket = null;
      again();
    });
  }
  void connect();
  return {
    stop() {
      stopped = true;
      clearTimeout(retry);
      socket?.terminate();
    },
  };
}
