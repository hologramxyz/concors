import type { DaemonConnection } from "@concors/daemon-client";
import {
  ATTACHMENT_UPLOADS_CAPABILITY,
  LEGACY_MESSAGE_ATTACHMENTS,
  type AgentAttachment,
  type AgentUpload,
  type SessionChangeFile,
} from "@concors/protocol";
import type { Channel, ChannelFiles, DmMessage } from "@concors/api-client";
import type { OpenDmCard } from "@/direct-messages/open-card";
import { linkLabel, linksIn, shortTitle, threadMarkdown } from "./model";

/*
 * Starting a chat from a channel (docs/channels.md). The agent gets only what the person brings
 * along, and only what they can see: the thread's text, links posted in the channel, chats shown
 * there that they can open, and the files those chats changed on this machine. Each comes to the new chat as a file on its first message, so
 * the chat shows them as chips and the agent reads them like any attachment; nothing else of the
 * channel reaches the machine. The chat is an ordinary one on the machine this window is
 * connected to, in a workspace the person may start chats in, which decides as it always does.
 */

export type BringKind = "thread" | "link" | "chat" | "file";

/**
 * A chip's kind travels with its file as Markdown's `variant` parameter (RFC 7763), so the new
 * chat's first message shows each chip with the icon it had here (`agents/attachment-kind.ts`).
 */
export const BRING_MIME: Record<BringKind, string> = {
  thread: "text/markdown; variant=concors-thread",
  link: "text/markdown; variant=concors-link",
  chat: "text/markdown; variant=concors-chat",
  file: "text/markdown; variant=concors-file",
};

/** What a chat from the channel made: its changed files, or the chat itself when none are known. */
export type MadeByChat =
  { kind: "file"; card: OpenDmCard; file: SessionChangeFile } | { kind: "chat"; card: OpenDmCard };

/**
 * Asks this window's machine for the files each of its chats changed; a chat on another machine,
 * or one that changed nothing, stays a chat.
 */
export async function madeByChats(
  connection: DaemonConnection | null,
  machineId: string | null,
  chats: ChannelFiles["chats"],
): Promise<MadeByChat[]> {
  const lists = await Promise.all(
    chats.map(async ({ card }): Promise<MadeByChat[]> => {
      if (!connection || card.machineId !== machineId) return [{ kind: "chat", card }];
      try {
        const result = await connection.requestChanges(
          { kind: "list", sessionId: card.sessionId },
          crypto.randomUUID(),
        );
        if (result.outcome.status !== "listed" || !result.outcome.changes.files.length)
          return [{ kind: "chat", card }];
        return result.outcome.changes.files.map((file) => ({ kind: "file", card, file }));
      } catch {
        return [{ kind: "chat", card }];
      }
    }),
  );
  return lists.flat();
}

export interface BringItem {
  key: string;
  kind: BringKind;
  /** Its chip: "Thread: Hold the signup email", "concors.dev/pricing", "Launch post". */
  label: string;
  /** What the agent reads. */
  content: string;
}

/** What can be brought along from a thread (or the channel), thread first. */
export function bringOptions(input: {
  channel: Pick<Channel, "name">;
  thread: readonly DmMessage[] | null;
  files: ChannelFiles | null;
  /** The files chats here changed on this machine, with their diffs (`madeByChats`). */
  changes?: readonly { card: OpenDmCard; file: SessionChangeFile }[];
}): BringItem[] {
  const items: BringItem[] = [];
  const [parent] = input.thread ?? [];
  if (input.thread && parent)
    items.push({
      key: "thread",
      kind: "thread",
      label: `Thread: ${shortTitle(parent.body || "a chat")}`,
      content: threadMarkdown(input.channel, input.thread),
    });
  const seen = new Set<string>();
  const threadLinks = (input.thread ?? []).flatMap((m) => linksIn(m.body));
  for (const url of [...threadLinks, ...(input.files?.links ?? []).map((l) => l.url)]) {
    if (seen.has(url)) continue;
    seen.add(url);
    items.push({
      key: `link:${url}`,
      kind: "link",
      label: linkLabel(url),
      content: `Link posted in #${input.channel.name}: ${url}\n`,
    });
  }
  for (const { card, file } of input.changes ?? [])
    items.push({
      key: `file:${card.machineId}:${card.sessionId}:${file.path}`,
      kind: "file",
      label: file.path.split("/").at(-1) ?? file.path,
      content: [
        `# File: ${file.path}`,
        "",
        `Changed by the chat "${card.name}", shown in #${input.channel.name}` +
          (file.lineCountsUnavailable
            ? ` (${file.status}, line counts unavailable).`
            : ` (${file.status}, +${file.added} -${file.removed}).`),
        "",
        ...(file.binary
          ? ["A binary file; its change is not shown."]
          : [
              "```diff",
              file.diff,
              "```",
              ...(file.truncated ? ["", "The change is cut short."] : []),
            ]),
        "",
      ].join("\n"),
    });
  for (const chat of input.files?.chats ?? [])
    items.push({
      key: `chat:${chat.card.machineId}:${chat.card.sessionId}`,
      kind: "chat",
      label: chat.card.name,
      content: [
        `# Chat: ${chat.card.name}`,
        "",
        `A chat shown in #${input.channel.name}.`,
        `Status: ${chat.card.status.replace("_", " ")}. Files changed: ${chat.card.filesChanged}.`,
        "",
      ].join("\n"),
    });
  return items;
}

/** The pre-filled pick: the thread and the links in it. */
export function defaultBring(options: readonly BringItem[], thread: readonly DmMessage[] | null) {
  const inThread = new Set((thread ?? []).flatMap((m) => linksIn(m.body)).map((u) => `link:${u}`));
  return options.filter((item) => item.kind === "thread" || inThread.has(item.key));
}

function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Waits until the new chat can take its first message. */
function ready(connection: DaemonConnection, sessionId: string, timeout = 60_000) {
  return new Promise<void>((resolve, reject) => {
    const check = () => {
      const agent = connection.agents.find((a) => a.id === sessionId);
      if (agent && agent.status !== "starting") {
        cleanup();
        resolve();
      }
    };
    const off = connection.onAgent(check);
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("The chat did not start in time"));
    }, timeout);
    const cleanup = () => {
      off();
      clearTimeout(timer);
    };
    check();
  });
}

/**
 * Starts the chat and sends its first message with what was brought along. Answers the new chat's
 * id and name, for its card in the thread.
 */
export async function startChat(
  connection: DaemonConnection,
  input: {
    projectId: string;
    provider: string | null;
    text: string;
    bring: readonly BringItem[];
    name: string;
  },
): Promise<{ sessionId: string; name: string }> {
  const workspace = connection.workspace;
  const project = workspace?.projects.find((p) => p.id === input.projectId);
  if (!workspace || !project) throw new Error("That workspace is not on this machine any more");
  const tabId = crypto.randomUUID(),
    paneId = crypto.randomUUID();
  const name = input.name.trim().slice(0, 120) || "Chat";
  const created = await connection.executeWorkspace({
    type: "workspace.command",
    commandId: crypto.randomUUID(),
    epoch: workspace.epoch,
    operation: {
      kind: "tab.create",
      projectId: project.id,
      expectedVersion: project.version,
      tabId,
      paneId,
      name,
      profile: "chat",
    },
  });
  if (created.outcome.status !== "accepted") throw new Error(created.outcome.message);
  const started = await connection.requestAgent(
    {
      kind: "start",
      epoch: workspace.epoch,
      projectId: project.id,
      tabId,
      paneId,
      expectedVersion: project.version + 1,
      ...(input.provider ? { provider: input.provider } : {}),
    },
    crypto.randomUUID(),
  );
  if (started.outcome.status === "error") throw new Error(started.outcome.message);
  if (started.outcome.status !== "ok") throw new Error("Could not start the chat");
  const sessionId = started.outcome.conversation.agent.id;
  await ready(connection, sessionId);
  const uploads =
    connection.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(ATTACHMENT_UPLOADS_CAPABILITY);
  const files: { attachments?: AgentAttachment[]; uploads?: AgentUpload[] } = {};
  if (uploads)
    files.uploads = await Promise.all(
      input.bring.map((item) =>
        connection.upload(new Blob([item.content], { type: "text/markdown" }), {
          name: item.label.slice(0, 200),
          mime: BRING_MIME[item.kind],
        }),
      ),
    );
  else
    files.attachments = input.bring.slice(0, LEGACY_MESSAGE_ATTACHMENTS).map((item) => ({
      name: item.label.slice(0, 200),
      mime: BRING_MIME[item.kind],
      data: base64(item.content),
    }));
  const sent = await connection.requestAgent(
    { kind: "send", sessionId, text: input.text, ...files },
    crypto.randomUUID(),
  );
  if (sent.outcome.status === "error") throw new Error(sent.outcome.message);
  return { sessionId, name };
}
