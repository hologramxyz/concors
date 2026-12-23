import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { TeamRoomView } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import type { AgentConversation, AgentInfo, AgentItem } from "@concors/protocol";
import { api } from "@/auth/api";
import { apiCache } from "@/data/api-resource";
import { Resource } from "@/data/resource-cache";
import { stripMarkdown } from "@/personal/brief";
import { machineHistory } from "./machine-history";

/**
 * The line under a bot's name in the Bots list: the last message of its conversation. It is read
 * when the dock loads, so it is there when the list opens, and again when that conversation moves
 * on. It never opens a chat, marks it read or starts its agent.
 */
export interface PreviewSource {
  /** Whether a conversation is known to have messages before they are read. */
  started: boolean;
  /** Changes when there may be another last message. */
  version: string;
  room?: { team: string; room: string } | undefined;
  /** No connection, nothing to read from: whatever was read before stays. */
  local?: { connection: DaemonConnection | null; session: string } | undefined;
}

/** A message as one line of plain text. */
export function previewText(text: string) {
  // More than a row shows, and enough left once the marks are gone.
  return text
    .slice(0, 2000)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => !/^(```|~~~|[-=*_]{3,}$|\|?[\s:|-]+\|[\s:|-]*$)/.test(line))
    .map((line) => stripMarkdown(line).replace(/~~(.+?)~~/g, "$1"))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

export function lastRoomText(view: Pick<TeamRoomView, "messages">) {
  const last = view.messages.findLast((message) => !message.deletedAt && previewText(message.text));
  return last ? previewText(last.text) : "";
}

/** The last message its chat would show, so not the work between messages. */
export function lastAgentText(items: readonly AgentItem[]) {
  return lastRoomText(machineHistory(items, "", "").data);
}

export function agentPreview(
  agent: Pick<AgentInfo, "turnId" | "turnStartedAt" | "status" | "historyRevision">,
) {
  return {
    started: !!(agent.turnId || agent.turnStartedAt),
    // Not `updatedAt`, which moves all through a turn: its start and end are enough.
    version: JSON.stringify([agent.turnStartedAt, agent.status, agent.historyRevision]),
  };
}

// The last page may be all tool calls, but not many in a row are.
const PAGES = 5;
/**
 * The last message a machine has saved for a chat. Always with a cursor: a read without one also
 * starts the chat's agent, and a list must not start every bot.
 */
export async function readLastAgentText(
  read: (before: number) => Promise<Pick<AgentConversation, "items" | "hasMore">>,
) {
  let before = Number.MAX_SAFE_INTEGER;
  for (let page = 0; page < PAGES; page++) {
    const { items, hasMore } = await read(before);
    const text = lastAgentText(items);
    const first = items[0];
    if (text || !hasMore || !first) return text;
    before = first.position;
  }
  return "";
}

const agentTexts = new WeakMap<DaemonConnection, Map<string, Resource<string>>>();
function agentText(connection: DaemonConnection, sessionId: string) {
  let texts = agentTexts.get(connection);
  if (!texts) agentTexts.set(connection, (texts = new Map()));
  let resource = texts.get(sessionId);
  if (!resource) {
    resource = new Resource(() =>
      readLastAgentText(async (before) => {
        const { outcome } = await connection.requestAgent(
          { kind: "read", sessionId, before },
          crypto.randomUUID(),
        );
        if (outcome.status === "error") throw new Error(outcome.message);
        return outcome.conversation;
      }),
    );
    texts.set(sessionId, resource);
  }
  return resource;
}

// The conversation's own cache, so opening the chat has it too.
const roomView = ({ team, room }: { team: string; room: string }) =>
  apiCache().resource<TeamRoomView>("team-room:" + team + ":" + room, () =>
    api.teamRoom(team, room),
  );

function resourceOf(source: PreviewSource): Resource<string> | Resource<TeamRoomView> | null {
  if (source.local)
    return source.local.connection && agentText(source.local.connection, source.local.session);
  return source.room ? roomView(source.room) : null;
}

type Loadable = Pick<Resource<unknown>, "load" | "getSnapshot">;
/** Reads each source once per version, and again if that failed, a few at a time. */
export function createPreviewLoader(limit = 4) {
  const asked = new WeakMap<Loadable, string>();
  const waiting: (() => Promise<void>)[] = [];
  let running = 0;
  const next = () => {
    while (running < limit) {
      const job = waiting.shift();
      if (!job) return;
      running++;
      void job().finally(() => {
        running--;
        next();
      });
    }
  };
  return (resource: Loadable, version: string) => {
    const moved = asked.get(resource) !== version;
    asked.set(resource, version);
    waiting.push(async () => {
      // A read already on its way may have left before the conversation moved on.
      if (moved && resource.getSnapshot().pending) await resource.load();
      await resource.load(Infinity, moved);
    });
    next();
  };
}
const load = createPreviewLoader();

/** Reads what the list's rows need: as the dock loads, as conversations move on, as it opens. */
export function useLoadPreviews(sources: PreviewSource[], open: boolean) {
  const loadAll = useEffectEvent(() => {
    for (const source of sources) {
      // Nothing to show, and nothing to read.
      if (source.room && !source.local && !source.started) continue;
      if (source.local && source.local.connection?.state.status !== "ready") continue;
      const resource = resourceOf(source);
      if (resource) load(resource, source.version);
    }
  });
  const key = JSON.stringify(
    sources.map(({ local, room, version }) => [
      local?.session ?? room,
      local?.connection?.state.status,
      version,
    ]),
  );
  useEffect(() => loadAll(), [key, open]);
}

const noChanges = () => () => undefined;
const nothing = () => null;
/** The line, "" while it is on its way, or null for a bot with nothing to show. */
export function usePreview(source: PreviewSource): string | null {
  const resource = resourceOf(source);
  const snapshot = useSyncExternalStore<{ data: string | TeamRoomView | null } | null>(
    resource?.subscribe ?? noChanges,
    resource?.getSnapshot ?? nothing,
  );
  const data = snapshot?.data ?? null;
  if (data !== null) return (typeof data === "string" ? data : lastRoomText(data)) || null;
  // A machine that is not connected has no line on its way.
  const coming = resource && (!source.local || source.local.connection?.state.status === "ready");
  return source.started && coming ? "" : null;
}
