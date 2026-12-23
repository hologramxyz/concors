import type { AgentItem } from "@concors/protocol";
import type { CharacterState } from "@concors/supervisor-character";
import { currentTool, currentToolLabel, planningNow } from "@/agents/turn-status";
import { stepKind } from "@/agents/step-groups";
import { parseToolTitle } from "@/agents/tool-label";

/**
 * What a personal bot's working row shows while its turn runs: the character's state, the loader
 * beside it and the words after it, all read from the turn's own status (the tool it is running,
 * its checklist, what it waits for). A team bot's reply streams only its text, so a team bot is
 * always thinking with the pulse.
 *
 * | The turn is…                             | State      | Loader   |
 * | ---------------------------------------- | ---------- | -------- |
 * | reading a file or fetching a page        | reading    | sweep    |
 * | searching files, code or the web         | searching  | orbit    |
 * | editing or creating files, running a command | working | leapfrog |
 * | writing its checklist                    | planning   | pulse    |
 * | waiting for your approval or input       | needsInput | still    |
 * | anything else, or no tool yet            | thinking   | pulse    |
 */
export type WorkingLoaderKind = "pulse" | "sweep" | "orbit" | "leapfrog" | "still";

export interface WorkingFace {
  state: CharacterState;
  loader: WorkingLoaderKind;
  /** The words after the loader: what the bot is doing, when the turn says. */
  label?: string | undefined;
}

/** A team bot, or a turn that has said nothing about what it does. */
export const THINKING: WorkingFace = { state: "thinking", loader: "pulse" };

/** Tools that fetch one page rather than search for many: reading. */
const PAGE_TOOLS = new Set(["webfetch", "web_fetch"]);

export function workingFace(
  items: AgentItem[],
  turnId: string | null | undefined,
  waiting?: "approval" | "input",
): WorkingFace {
  if (waiting)
    return {
      state: "needsInput",
      loader: "still",
      label: waiting === "approval" ? "Waiting for your approval" : "Waiting for your input",
    };
  const tool = currentTool(items, turnId);
  if (!tool) return planningNow(items, turnId) ? { state: "planning", loader: "pulse" } : THINKING;
  const label = currentToolLabel(items, turnId);
  switch (stepKind(tool)) {
    case "read":
      return { state: "reading", loader: "sweep", label };
    case "web":
      return PAGE_TOOLS.has(parseToolTitle(tool.title).tool.toLowerCase())
        ? { state: "reading", loader: "sweep", label }
        : { state: "searching", loader: "orbit", label };
    case "search":
      return { state: "searching", loader: "orbit", label };
    case "edit":
    case "create":
    case "command":
      return { state: "working", loader: "leapfrog", label };
    default:
      return { ...THINKING, label };
  }
}
