import { useEffect, useState } from "react";
import type { AgentItem } from "@concors/protocol";
import type { CharacterState } from "@concors/supervisor-character";
import { LIVE_VERBS, currentTool, currentToolLabel, planningNow } from "@/agents/turn-status";
import { stepKind } from "@/agents/step-groups";
import { parseToolTitle } from "@/agents/tool-label";

/**
 * What a personal bot's working row shows while its turn runs: the character's state, the loader
 * beside it and the words after it, all read from the turn's own status (the tool it is running,
 * its checklist, what it waits for). A team bot's reply streams only its text, so a team bot is
 * always thinking with the pulse, and says nothing.
 *
 * A personal bot's row always has words, so they never come and go within one turn: "Thinking"
 * before any tool, "Planning" while it writes its checklist, then what the tool does.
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

/** A team bot: its turn says nothing about what it does, so its row has no words. */
export const THINKING: WorkingFace = { state: "thinking", loader: "pulse" };

/** A personal bot with no tool running yet, including the moment between your send and its turn. */
export const THINKING_ALOUD: WorkingFace = { ...THINKING, label: LIVE_VERBS.thinking };

/**
 * Whether the turn is writing words rather than doing something: no tool running, no checklist,
 * nothing it waits for. A personal bot's reply at the foot of such a turn is the one being written.
 */
export const writingWords = (face: WorkingFace) =>
  face.state === "thinking" && face.label === THINKING_ALOUD.label;

const PLANNING: WorkingFace = { state: "planning", loader: "pulse", label: "Planning" };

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
  if (!tool) return planningNow(items, turnId) ? PLANNING : THINKING_ALOUD;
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

/**
 * How long a tool's face holds when the turn says it is only thinking: between two tools, or
 * between its last tool and its reply, a turn runs none for a moment, and "Thinking" would flash
 * between their words.
 */
export const THINKING_HOLD = 1000;

const sameFace = (a: WorkingFace | undefined, b: WorkingFace | undefined) =>
  a === b || (!!a && !!b && a.state === b.state && a.loader === b.loader && a.label === b.label);

/**
 * The face to show for `face`: the same, except that a tool's face gives way to thinking only once
 * the turn has thought for THINKING_HOLD, so back-to-back tools go from one to the next. Any other
 * change shows at once. It only changes what is shown: what the turn does now is still `face`.
 */
export function useSteadyFace(face: WorkingFace | undefined) {
  const [shown, setShown] = useState(face);
  const pausing =
    !!face && !!shown && writingWords(face) && !writingWords(shown) && shown.state !== "needsInput";
  if (!pausing && !sameFace(face, shown)) setShown(face);
  useEffect(() => {
    if (!pausing) return;
    const timer = window.setTimeout(() => setShown(THINKING_ALOUD), THINKING_HOLD);
    return () => window.clearTimeout(timer);
  }, [pausing]);
  return pausing ? shown : face;
}
