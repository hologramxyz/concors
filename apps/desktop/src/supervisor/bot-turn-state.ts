import { useEffect, useState } from "react";
import type { CharacterState } from "@concors/supervisor-character";
import type { AgentInfo, AgentItem } from "@concors/protocol";
import { stepKind } from "@/agents/step-groups";

/** The character's size beside the live line. */
export const TURN_CHARACTER_SIZE = 28;
/** How long Success plays before it lands (docs/states.md): the most "Worked for" waits. */
export const SUCCESS_MS = 1630;

/**
 * What the bot's character shows while its turn runs, from what the live line already knows, as
 * docs/task-events.md maps a task's events: waiting on the person is Needs input; a named step is
 * Reading, Searching, Thinking (its reasoning) or else Working; with no step, a turn that has not
 * produced anything yet is Attentive (it just received the message), one writing its reply is
 * Working (output is work), and one between steps is Thinking.
 */
export function liveCharacterState({
  step,
  waiting,
  turnItems,
}: {
  step: AgentItem | undefined;
  waiting: string | undefined;
  /** The turn's items after the person's message. */
  turnItems: readonly AgentItem[];
}): CharacterState {
  if (waiting) return "needsInput";
  const kind = step && stepKind(step);
  if (kind === "read") return "reading";
  if (kind === "search" || kind === "web") return "searching";
  if (kind === "thinking") return "thinking";
  if (step) return "working";
  const last = turnItems.at(-1);
  if (!last) return "attentive";
  if (last.kind === "assistant" && last.status === "running") return "working";
  return "thinking";
}

/**
 * Where the character is in a turn: beside the live line while the turn runs, then playing
 * Success once it finished, then leaving; a stopped turn leaves at once. `turnId` is the turn it
 * belongs to; `anchor` the row it follows ("end": after every row), kept from the live line so the
 * same character stays put when the turn ends.
 */
export type TurnPhase =
  /**
   * No character. `agentId` and `turnId` are the chat and turn it last knew of (at mount, or the
   * last it showed), so a turn that finished before the chat ever drew it working still plays
   * Success, and one already known never plays it again. Unset: not known yet.
   */
  | { kind: "none"; agentId?: string; turnId?: string }
  | { kind: "live" | "success"; turnId: string; anchor: string }
  /** `succeeded`: it leaves after Success; else the turn stopped, and it leaves at once. */
  | { kind: "leaving"; turnId: string; anchor: string; succeeded: boolean };

export const END = "end";

/** Whether this browser can draw the character at all (WebGL2); else the spinner stays. */
let webgl2: boolean | undefined;
export function canDrawCharacter(): boolean {
  if (webgl2 === undefined) {
    try {
      const context = document.createElement("canvas").getContext("webgl2");
      webgl2 = !!context;
      context?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      webgl2 = false;
    }
  }
  return webgl2;
}

/**
 * The phase after `phase`, given the chat now: live while the turn is active (following the live
 * line's row), Success when it finishes ("done"), leaving when it stops, gone when it fails (the
 * failed line has its own character) or when the chat shows no character. A turn that finished
 * so fast the chat never drew it working still plays Success, once: a finished turn the chat did
 * not know of yet. Unchanged, the same object comes back.
 */
export function nextPhase(
  phase: TurnPhase,
  {
    enabled,
    agentId,
    status,
    turnId,
    anchor,
  }: {
    enabled: boolean;
    /** The chat's session; unset while it is not known. */
    agentId: string | undefined;
    status: AgentInfo["status"] | undefined;
    turnId: string;
    anchor: string;
  },
): TurnPhase {
  // No character, noting the chat and turn; the same object while they stay the same.
  const known = (): TurnPhase => {
    if (agentId === undefined)
      return phase.kind === "none" && phase.agentId === undefined && phase.turnId === undefined
        ? phase
        : { kind: "none" };
    return phase.kind === "none" && phase.agentId === agentId && phase.turnId === turnId
      ? phase
      : { kind: "none", agentId, turnId };
  };
  if (!enabled || agentId === undefined) return known();
  if ((status === "working" || status === "needs_input") && turnId)
    return phase.kind === "live" && phase.turnId === turnId && phase.anchor === anchor
      ? phase
      : { kind: "live", turnId, anchor };
  if (phase.kind === "none") {
    // Finished between two renders: a new turn of the same chat, already done.
    const fresh =
      phase.agentId === agentId &&
      phase.turnId !== undefined &&
      !!turnId &&
      phase.turnId !== turnId;
    return fresh && status === "done" ? { kind: "success", turnId, anchor } : known();
  }
  if (phase.kind !== "live") return phase;
  if (status === "done") return { ...phase, kind: "success" };
  if (status === "failed") return { kind: "none", agentId, turnId: phase.turnId };
  return { ...phase, kind: "leaving", succeeded: false };
}

/**
 * The phase of a bot chat's character (`nextPhase`), moved on during render so no frame shows the
 * turn without it. Success lasts at most `SUCCESS_MS`.
 */
export function useTurnPhase(
  enabled: boolean,
  agent: Pick<AgentInfo, "id" | "status" | "turnId"> | undefined,
  liveAnchor: string,
): [TurnPhase, () => void] {
  // The turn it knows of when it opens, which never plays Success.
  const [phase, setPhase] = useState<TurnPhase>(() =>
    agent ? { kind: "none", agentId: agent.id, turnId: agent.turnId ?? "" } : { kind: "none" },
  );
  const next = nextPhase(phase, {
    enabled,
    agentId: agent?.id,
    status: agent?.status,
    turnId: agent?.turnId ?? "",
    anchor: liveAnchor,
  });
  if (next !== phase) setPhase(next);
  const success = phase.kind === "success" ? phase : null;
  useEffect(() => {
    if (!success) return;
    const timer = setTimeout(
      () =>
        setPhase((current) =>
          current === success ? { ...success, kind: "leaving", succeeded: true } : current,
        ),
      SUCCESS_MS,
    );
    return () => clearTimeout(timer);
  }, [success]);
  const settle = () =>
    setPhase((current) =>
      current.kind === "success" ? { ...current, kind: "leaving", succeeded: true } : current,
    );
  const gone = () =>
    setPhase((current) =>
      current.kind === "leaving"
        ? { kind: "none", ...(agent ? { agentId: agent.id, turnId: current.turnId } : {}) }
        : current,
    );
  // Success ends early when the character says it landed; leaving ends when its row has closed.
  return [phase, phase.kind === "leaving" ? gone : settle];
}
