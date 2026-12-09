import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { finished } from "node:stream/promises";

/** Entries that make up the conversation, as the SDK's own fork reads them. */
const CONVERSATION = new Set(["user", "assistant", "attachment", "system", "progress"]);

type Entry = Record<string, unknown> & { type?: unknown; uuid?: unknown };

/** What the first pass keeps of each entry: enough to cut, chain and title the fork. */
interface Link {
  index: number;
  type: string;
  parent: string | null;
  sidechain: boolean;
}

/** Finds a session's transcript under an account's directory, whichever project holds it. */
export async function claudeTranscript(directory: string, sessionId: string) {
  let projects: string[];
  try {
    projects = await readdir(join(directory, "projects"));
  } catch {
    return null;
  }
  for (const project of projects) {
    const path = join(directory, "projects", project, `${sessionId}.jsonl`);
    try {
      return { path, project: join(directory, "projects", project), size: (await stat(path)).size };
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * The text an untitled session is named by, the SDK's way: its first prompt typed by the person,
 * not a tool result, a command or a system note. A command's name stands in when nothing else
 * does.
 */
function promptTitle(entry: Entry, fallback: { command: string }) {
  if (entry.type !== "user" || entry.isMeta === true || entry.isCompactSummary === true) return;
  const content = (entry.message as { content?: unknown } | undefined)?.content;
  const texts: string[] = [];
  if (typeof content === "string") texts.push(content);
  else if (Array.isArray(content))
    for (const block of content as { type?: unknown; text?: unknown }[]) {
      if (!block || typeof block !== "object") continue;
      if (block.type === "tool_result") return;
      if (block.type === "text" && typeof block.text === "string") texts.push(block.text);
    }
  for (const raw of texts) {
    let text = raw.replaceAll("\n", " ").trim();
    if (!text) continue;
    const command = /<command-name>(.*?)<\/command-name>/.exec(text);
    if (command) {
      fallback.command ||= command[1] ?? "";
      continue;
    }
    const bash = /<bash-input>([\s\S]*?)<\/bash-input>/.exec(text);
    if (bash) return `! ${(bash[1] ?? "").trim()}`;
    if (/^(?:\s*<[a-z][\w-]*[\s>]|\[Request interrupted by user[^\]]*\])/.test(text)) continue;
    if (text.length > 200) {
      // Cut at 200 UTF-16 units without splitting an emoji in half.
      const cut = text.slice(0, 200);
      const high = cut.charCodeAt(199) >= 0xd800 && cut.charCodeAt(199) <= 0xdbff;
      text = (high ? cut.slice(0, -1) : cut).trim() + "…";
    }
    return text;
  }
  return;
}

async function* entries(path: string) {
  const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line) as unknown;
      if (typeof entry === "object" && entry !== null) yield entry as Entry;
    } catch {
      // A line cut short by a crash; the SDK's fork skips it too.
    }
  }
}

/**
 * Forks a Claude Code transcript one line at a time, as the SDK's `forkSession` does but without
 * holding the file. The SDK reads the whole transcript into memory, and a long chat full of
 * screenshots runs to hundreds of MB, which the daemon must not load to copy it. Only each
 * entry's chain links stay in memory, then the entries are rewritten into the new session as
 * the SDK would: fresh UUIDs, the same parent chain without progress entries, the session's
 * replacements and title carried over.
 *
 * With `before`, the fork ends at the last message ahead of that prompt, so the turn it starts
 * and everything after are left out.
 */
export async function forkClaudeTranscript(
  source: { path: string; project: string },
  sessionId: string,
  before?: string,
) {
  const links = new Map<string, Link>();
  let index = 0;
  let suppressed = false;
  let title: string | undefined;
  let aiTitle: string | undefined;
  let prompt: string | undefined;
  const command = { command: "" };
  for await (const entry of entries(source.path)) {
    const type = String(entry.type);
    prompt ??= promptTitle(entry, command);
    if (CONVERSATION.has(type) && typeof entry.uuid === "string") {
      links.set(entry.uuid, {
        index: index++,
        type,
        parent: typeof entry.parentUuid === "string" ? entry.parentUuid : null,
        sidechain: entry.isSidechain === true,
      });
    } else if (type === "history-suppression") suppressed = true;
    else if (type === "custom-title" && typeof entry.customTitle === "string" && entry.customTitle)
      title = entry.customTitle;
    else if (type === "ai-title" && typeof entry.aiTitle === "string" && entry.aiTitle)
      aiTitle = entry.aiTitle;
  }

  let last = Infinity;
  if (before) {
    // The message the fork ends on is the prompt's nearest user or assistant ancestor, the
    // point the SDK cuts at when it is handed the message before the prompt.
    const prompt = links.get(before);
    if (!prompt) throw new Error("Claude Code no longer has that point in its transcript");
    let id = prompt.parent;
    while (id) {
      const link = links.get(id);
      if (!link) break;
      if (!link.sidechain && (link.type === "user" || link.type === "assistant")) break;
      id = link.parent;
    }
    const end = id ? links.get(id) : undefined;
    if (!end) throw new Error("Claude Code no longer has that point in its transcript");
    last = end.index;
  }
  const kept = (link: Link | undefined): link is Link =>
    !!link && !link.sidechain && link.index <= last;
  const ids = new Map<string, string>();
  for (const [id, link] of links) if (kept(link)) ids.set(id, randomUUID());
  let lastMessage = -1;
  for (const link of links.values())
    if (kept(link) && link.type !== "progress") lastMessage = Math.max(lastMessage, link.index);
  if (lastMessage < 0) throw new Error(`Session ${sessionId} has no messages to fork`);
  /** A parent is the nearest kept ancestor that is not progress; the SDK's chain skips those. */
  const parentOf = (id: string | null) => {
    while (id) {
      const link = links.get(id);
      if (!kept(link)) return null;
      if (link.type !== "progress") return ids.get(id) ?? null;
      id = link.parent;
    }
    return null;
  };

  const forked = randomUUID();
  const now = new Date().toISOString();
  const target = join(source.project, `${forked}.jsonl`);
  const out = createWriteStream(target, { mode: 0o600, flags: "wx" });
  const write = async (entry: object) => {
    if (!out.write(JSON.stringify(entry) + "\n")) await once(out, "drain");
  };
  const replacements: unknown[] = [];
  let atis: string | undefined;
  let relocated: string | undefined;
  try {
    if (suppressed)
      await write({ type: "history-suppression", sessionId: forked, cause: "fork_inherit" });
    for await (const entry of entries(source.path)) {
      const type = String(entry.type);
      if (type === "content-replacement" && entry.sessionId === sessionId) {
        if (Array.isArray(entry.replacements)) replacements.push(...(entry.replacements as []));
        continue;
      }
      if (
        type === "atis-latch" &&
        entry.sessionId === sessionId &&
        typeof entry.atis === "string" &&
        /^[\x21-\x7e]*$/.test(entry.atis)
      ) {
        atis = entry.atis;
        continue;
      }
      if (
        type === "relocated" &&
        entry.sessionId === sessionId &&
        typeof entry.relocatedCwd === "string" &&
        entry.relocatedCwd
      ) {
        relocated = entry.relocatedCwd;
        continue;
      }
      if (typeof entry.uuid !== "string" || !CONVERSATION.has(type) || type === "progress")
        continue;
      const link = links.get(entry.uuid);
      if (!kept(link)) continue;
      const logical = entry.logicalParentUuid;
      await write({
        ...entry,
        ...(type === "system" && entry.subtype === "model_refusal_fallback"
          ? { neutralizedByFork: true }
          : {}),
        uuid: ids.get(entry.uuid),
        parentUuid: parentOf(link.parent),
        logicalParentUuid: logical == null ? logical : (ids.get(String(logical)) ?? null),
        sessionId: forked,
        timestamp: link.index === lastMessage ? now : entry.timestamp,
        isSidechain: false,
        teamName: undefined,
        agentName: undefined,
        sessionKind: undefined,
        slug: undefined,
        sourceToolAssistantUUID: undefined,
        forkedFrom: { sessionId, messageUuid: entry.uuid },
      });
    }
    if (replacements.length)
      await write({
        type: "content-replacement",
        sessionId: forked,
        replacements,
        uuid: randomUUID(),
        timestamp: now,
      });
    if (atis !== undefined) await write({ type: "atis-latch", sessionId: forked, atis });
    if (relocated) await write({ type: "relocated", sessionId: forked, relocatedCwd: relocated });
    await write({
      type: "custom-title",
      sessionId: forked,
      customTitle: `${title || aiTitle || prompt || command.command || "Forked session"} (fork)`,
      uuid: randomUUID(),
      timestamp: now,
    });
    out.end();
    await finished(out);
  } catch (error) {
    out.destroy();
    await rm(target, { force: true });
    throw error;
  }
  return forked;
}
