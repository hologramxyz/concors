import { useEffect, useState } from "react";
import type { AgentItem } from "@concors/protocol";
import type { CharacterState } from "@concors/supervisor-character";
import { LIVE_VERBS, currentTool, currentToolLabel, planningNow } from "@/agents/turn-status";
import { stepKind } from "@/agents/step-groups";
import { parseToolTitle } from "@/agents/tool-label";

/**
 * What a personal bot's working row shows while its turn runs: the character's state, the loader
 * beside it and one short word after it, all read from the turn's own status (the tool it is
 * running, its checklist, what it waits for). The row never names a file, path, command, query,
 * link or tool: those are in its accessible name (`label`, read by workingLabel), so a screen
 * reader still hears exactly what the turn does. A team bot's reply streams only its text, so a
 * team bot's row only ever says "Thinking", with the pulse.
 *
 * A personal bot's row always has a word, so it never comes and goes within one turn:
 *
 * | The turn is…                                      | Word      | State      | Loader   |
 * | ------------------------------------------------- | --------- | ---------- | -------- |
 * | running no tool yet                               | Thinking  | thinking   | pulse    |
 * | writing its checklist                             | Planning  | planning   | pulse    |
 * | reading a file or fetching a page                 | Reading   | reading    | sweep    |
 * | searching files, code or the web                  | Searching | searching  | orbit    |
 * | editing or creating files, a command, other tools | Working   | working    | leapfrog |
 * | waiting for your approval or input                | Waiting   | needsInput | still    |
 */
export type WorkingLoaderKind = "pulse" | "sweep" | "orbit" | "leapfrog" | "still";

export interface WorkingFace {
  state: CharacterState;
  loader: WorkingLoaderKind;
  /** The one short word after the loader, when the row has words. */
  word?: string | undefined;
  /** What the turn is doing in full, for the row's accessible name (workingLabel). */
  label?: string | undefined;
}

/**
 * Thinking: a team bot's row whenever it works (its turn says nothing more, so no other word is made
 * up for it), and a personal bot's with no tool running yet, including the moment between your send
 * and its turn.
 */
export const THINKING: WorkingFace = {
  state: "thinking",
  loader: "pulse",
  word: LIVE_VERBS.thinking,
  label: LIVE_VERBS.thinking,
};

/** A personal bot thinking: the same face as a team bot's. */
export const THINKING_ALOUD = THINKING;

/** Whether the turn is only thinking: no tool running, no checklist, nothing it waits for. */
export const writingWords = (face: WorkingFace) =>
  face.state === "thinking" && face.word === THINKING_ALOUD.word;

const PLANNING: WorkingFace = {
  state: "planning",
  loader: "pulse",
  word: "Planning",
  label: "Planning",
};

const reading = (label: string | undefined): WorkingFace => ({
  state: "reading",
  loader: "sweep",
  word: "Reading",
  label,
});
const searching = (label: string | undefined): WorkingFace => ({
  state: "searching",
  loader: "orbit",
  word: "Searching",
  label,
});
const working = (label: string | undefined): WorkingFace => ({
  state: "working",
  loader: "leapfrog",
  word: "Working",
  label,
});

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
      word: "Waiting",
      label: waiting === "approval" ? "Waiting for your approval" : "Waiting for your input",
    };
  const tool = currentTool(items, turnId);
  if (!tool) return planningNow(items, turnId) ? PLANNING : THINKING_ALOUD;
  const label = currentToolLabel(items, turnId);
  switch (stepKind(tool)) {
    case "read":
      return reading(label);
    case "web":
      return PAGE_TOOLS.has(parseToolTitle(tool.title).tool.toLowerCase())
        ? reading(label)
        : searching(label);
    case "search":
      return searching(label);
    default:
      // Editing or creating files, a command, and every other tool (MCP and anything unlisted).
      return working(label);
  }
}

/**
 * How long a face holds when the turn says it is only thinking: between two tools, between its
 * last tool and its reply, and after you answer it (approve, decline or reply to its question), a
 * turn runs none for a moment, and "Thinking" would flash between their words.
 */
export const THINKING_HOLD = 1000;

const sameFace = (a: WorkingFace | undefined, b: WorkingFace | undefined) =>
  a === b ||
  (!!a &&
    !!b &&
    a.state === b.state &&
    a.loader === b.loader &&
    a.word === b.word &&
    a.label === b.label);

/**
 * Whether the face shown (`shown`) holds while the turn says it is only thinking (`face`): any face
 * but thinking does (a tool's, Planning, Waiting), for THINKING_HOLD. Whatever comes next that is
 * not thinking (another tool, Planning, Waiting) shows at once, and so do the reply's first words.
 */
export function holdsThinking(face: WorkingFace | undefined, shown: WorkingFace | undefined) {
  return !!face && !!shown && writingWords(face) && !writingWords(shown);
}

/**
 * The face to show for `face`: the same, except that a face gives way to thinking only once the
 * turn has thought for THINKING_HOLD (holdsThinking), so back-to-back tools go from one to the next
 * and Waiting does not flicker to Thinking as you answer. Any other change shows at once. It only
 * changes what is shown: what the turn does now is still `face`.
 */
export function useSteadyFace(face: WorkingFace | undefined) {
  const [shown, setShown] = useState(face);
  const pausing = holdsThinking(face, shown);
  if (!pausing && !sameFace(face, shown)) setShown(face);
  useEffect(() => {
    if (!pausing) return;
    const timer = window.setTimeout(() => setShown(THINKING_ALOUD), THINKING_HOLD);
    return () => window.clearTimeout(timer);
  }, [pausing]);
  return pausing ? shown : face;
}
