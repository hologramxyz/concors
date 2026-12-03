import type { DmMessage } from "@concors/api-client";
import { dmCardStatus, type AgentInfo } from "@concors/protocol";
import type { OpenDmCard } from "./open-card";

/*
 * The chat a session card opened beside its conversation: one at a time, kept with the
 * conversation it was opened from, so another conversation never shows it. Pure, so opening,
 * swapping and closing are tested without a window.
 */

export interface DmChatPanel {
  readonly conversationId: string;
  readonly card: OpenDmCard;
}

/** A watch link clicked in the conversation: its chat, read only, in the same place. */
export interface DmWatchPanel {
  readonly conversationId: string;
  readonly watchLink: string;
}

export type DmPanel = DmChatPanel | DmWatchPanel;

/** One chat, however many cards in the conversation point at it. */
export function cardKey(card: Pick<OpenDmCard, "machineId" | "sessionId">): string {
  return `${card.machineId}:${card.sessionId}`;
}

/** What is open in the panel, as a card or link that shows it marks itself (`data-chat-key`). */
export function panelKey(panel: DmPanel): string {
  return "card" in panel ? cardKey(panel.card) : watchKey(panel.watchLink);
}
export function watchKey(id: string): string {
  return `watch:${id}`;
}

/** A card clicked: its chat opens, or replaces the one open, or closes when it is the one open. */
export function toggleChatPanel(
  current: DmPanel | null,
  conversationId: string,
  card: OpenDmCard,
): DmChatPanel | null {
  if (current?.conversationId === conversationId && panelKey(current) === cardKey(card))
    return null;
  return { conversationId, card };
}

/**
 * A watch link clicked: its chat opens in the panel, in place of whatever was open there. Clicking
 * it again leaves it open; a link reads as a link, not a switch, and Close is beside it.
 */
export function openWatchPanel(conversationId: string, watchLink: string): DmWatchPanel {
  return { conversationId, watchLink };
}

/** The panel to show beside this conversation, if any. */
export function panelFor<Panel extends DmPanel>(
  current: Panel | null,
  conversationId: string | null,
) {
  return current && current.conversationId === conversationId ? current : null;
}

/**
 * The card as the conversation has it now: names and statuses are kept current by the machine, so
 * the panel's title follows the newest copy of the card rather than the one that was clicked.
 */
export function latestCard(
  card: OpenDmCard,
  messages: readonly Pick<DmMessage, "cards">[],
): OpenDmCard {
  for (let index = messages.length - 1; index >= 0; index--)
    for (const each of messages[index]?.cards ?? [])
      if (each.access === "open" && cardKey(each) === cardKey(card)) return each;
  return card;
}

/**
 * Beside the conversation when both have room, as a sub-agent's panel sits beside its chat (half
 * each); over it when they do not, and then the conversation behind waits until it closes.
 */
export const DM_PANEL_COVERS_BELOW = 760;
export function panelCovers(width: number): boolean {
  return width > 0 && width <= DM_PANEL_COVERS_BELOW;
}

/**
 * A chat opened from a teammate's panel in the conversation's header, as a card would be: the
 * panel shows it beside the conversation the same way, on the machine it runs on.
 */
export function memberChatCard(
  agent: Pick<
    AgentInfo,
    | "id"
    | "projectId"
    | "name"
    | "paneName"
    | "tabName"
    | "status"
    | "pending"
    | "backgroundAgents"
    | "changes"
    | "updatedAt"
  >,
  machineId: string,
): OpenDmCard {
  return {
    id: `member:${machineId}:${agent.id}`,
    access: "open",
    machineId,
    projectId: agent.projectId,
    sessionId: agent.id,
    name: agent.paneName ?? agent.tabName ?? agent.name,
    status: dmCardStatus(agent),
    filesChanged: agent.changes?.files ?? 0,
    updatedAt: agent.updatedAt,
  };
}
