import { createContext } from "react";
import type { AgentActivityStep, AgentItem } from "@concors/protocol";

/** A sub-agent to show: the tool call that started it, and which of its children. */
export interface SubAgentTarget {
  /** The call as it was when opened; the chat's own copy, kept current, is preferred. */
  item: AgentItem;
  /** Its own conversation, where the CLI has named one yet. */
  childId?: string | undefined;
  /** Its position among the call's sub-agents, when there are several. */
  index?: number | undefined;
}

/**
 * Opens a sub-agent's details beside the chat that started it. Null where none can be opened:
 * a provider that keeps no child history, or inside a sub-agent's own conversation, whose nested
 * sub-agents its parent chat cannot address.
 */
export const SubAgentViewContext = createContext<((target: SubAgentTarget) => void) | null>(null);

/** Statuses a sub-agent reports while it still works. */
export const LIVE_SUB_AGENT = ["running", "pending", "pendingInit", "inProgress"];

/**
 * The timeline rows the strip above the composer speaks for, each with the sub-agents it still
 * shows: those that ended while a sibling works on. Empty where there is no strip.
 */
export const PinnedRowsContext = createContext<ReadonlyMap<string, readonly string[]>>(new Map());

/** Each sub-agent row's steps with those taken under earlier calls of its turn, by row id. */
export const SubAgentStepsContext = createContext<
  ReadonlyMap<string, readonly AgentActivityStep[]>
>(new Map());
