import type { AgentItem } from "@concors/protocol";
import { mergeItems } from "@concors/client-core";
import { PLATFORM } from "@/lib/platform";
import { stripMarkdown } from "@/supervisor/brief";
import { stepKind, stepTarget } from "./step-groups";
import { toolDisplayName } from "./tool-label";

export const LIVE_VERBS = {
  tool: "Using",
  command: "Running",
  read: "Reading",
  create: "Creating",
  edit: "Editing",
  search: "Searching for",
  web: "Searching the web for",
  thinking: "Thinking",
};

const isChecklist = (item: AgentItem) =>
  item.kind === "plan" && item.presentation?.steps !== undefined;
const isTool = (item: AgentItem) =>
  item.kind === "tool" && !["thinking", "sub_agent"].includes(item.presentation?.type ?? "");

/** Only the recent turn's status rows, not its entire transcript. */
export function mergeTurnStatus(current: AgentItem[], incoming: AgentItem[]): AgentItem[] {
  const updates = incoming.filter(
    (item) => isChecklist(item) || isTool(item) || item.kind === "assistant",
  );
  if (!updates.length) return current;
  const items = mergeItems(current, updates);
  const turns = [...new Set(items.map((item) => item.turnId).reverse())].slice(0, 2);
  const kept = new Set<AgentItem>();
  for (const turn of turns) {
    const rows = items.filter((item) => item.turnId === turn);
    const plan = rows.findLast(isChecklist);
    const reply = rows.findLast((item) => item.kind === "assistant");
    if (plan) kept.add(plan);
    if (reply) kept.add(reply);
    for (const tool of rows.filter(isTool).slice(-16)) kept.add(tool);
  }
  return items.filter((item) => kept.has(item));
}

export function activeTurnPlan(items: AgentItem[], turnId: string | null | undefined) {
  const latest = items.findLast((item) => item.turnId === turnId && isChecklist(item));
  return latest?.presentation?.steps?.length ? latest : undefined;
}

export function currentToolLabel(items: AgentItem[], turnId: string | null | undefined) {
  const tool = items.findLast(
    (item) => item.turnId === turnId && item.status === "running" && isTool(item),
  );
  if (!tool) return undefined;
  const kind = stepKind(tool);
  if (!kind) return toolDisplayName(tool.title);
  const target = stepTarget(tool, kind);
  return target ? `${LIVE_VERBS[kind]} ${target}` : LIVE_VERBS[kind];
}

export interface TurnCompletion {
  summary: string;
  question?: string;
  options: string[];
}

export function isNextActionShortcut(event: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat: boolean;
}) {
  return (
    event.key === "Enter" &&
    !event.repeat &&
    !event.shiftKey &&
    !event.altKey &&
    (PLATFORM === "macos" ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)
  );
}

const offer =
  /^(?:(?:would you like|do you want|want me to|what (?:should I|would you like)|which (?:would you|should I)|shall I)\b.*\?|(?:I can (?:either|also)|choose|pick)\b.*:)$/i;
const bullet = /^(?:[-*+] |\d+[.)] )(.+)$/;
const orderedItem = /^ {0,3}(\d{1,9})([.)])[ \t]+\S/;
const listBoundary =
  /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|`{3,}|~{3,}|(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$)/;

function completionExcerpt(prose: string) {
  let inOrderedList = false;
  return prose
    .split("\n")
    .map((line) => {
      if (inOrderedList && listBoundary.test(line)) inOrderedList = false;
      const marker = orderedItem.exec(line);
      // Only a list starting at 1 can interrupt the surrounding paragraph.
      if (marker && (inOrderedList || marker[1] === "1")) {
        inOrderedList = true;
        return stripMarkdown(line.trimStart());
      }
      return stripMarkdown(line, { stripOrderedListMarker: false });
    })
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function turnCompletion(
  items: AgentItem[],
  turnId: string | null | undefined,
): TurnCompletion | undefined {
  const reply = items.findLast((item) => item.kind === "assistant" && item.turnId === turnId);
  if (reply?.status !== "completed") return undefined;
  const paragraphs = reply.text
    .replace(/^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?^[ \t]*\1[^\n]*$/gm, "")
    .trim()
    .split(/\n\s*\n/)
    .map((part) => part.trim());
  // Only a trailing list introduced by an explicit offer is a set of prompt choices.
  const tail = paragraphs.at(-1)?.split("\n") ?? [];
  const firstBullet = tail.findIndex((line) => bullet.test(line));
  const separated = firstBullet === 0;
  const question = separated ? paragraphs.at(-2) : tail[0];
  const labels = tail.slice(separated ? 0 : 1).map((line) => bullet.exec(line)?.[1]?.trim());
  const explicit =
    question &&
    offer.test(question) &&
    labels.length > 0 &&
    labels.every((label) => !!label && !label.startsWith("/") && label.length <= 100);
  const prose = (explicit ? paragraphs.slice(0, separated ? -2 : -1) : paragraphs).findLast(
    (part) => part && !/^(?:#|>|\||[-*+] |\d+[.)] |!\[)/.test(part),
  );
  const excerpt = prose ? completionExcerpt(prose) : "";
  const summary =
    excerpt.length <= 320 ? excerpt : `${excerpt.slice(0, 317).replace(/\s+\S*$/, "")}…`;
  if (!summary && !explicit) return undefined;
  return {
    summary,
    ...(explicit ? { question } : {}),
    options: explicit ? [...new Set(labels as string[])].slice(0, 2) : [],
  };
}
