import { createContext, useCallback, useEffect, useState } from "react";
import type { CharacterState } from "@concors/supervisor-character";
import type { AgentInfo, AgentItem } from "@concors/protocol";
import { stepKind } from "@/agents/step-groups";

/** How long Success plays before it lands (docs/states.md): the most "Worked for" waits. */
export const SUCCESS_MS = 1630;

/**
 * What the Supervisor's character shows while its turn runs, from what the live line already knows, as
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
 * Where the character is in a turn: acting the turn while it runs, then playing Success once it
 * finished, then resting. `turnId` is the turn it belongs to.
 */
export type TurnPhase =
  /**
   * Not in a turn. `agentId` and `turnId` are the chat and turn it last knew of (at mount, or the
   * last it showed), so a turn that finished before the chat ever drew it working still plays
   * Success, and one already known never plays it again. Unset: not known yet.
   */
  | { kind: "none"; agentId?: string; turnId?: string }
  | { kind: "live" | "success"; turnId: string };

/** What the Supervisor's own turn is doing, for the character at the top of its page. */
export interface SupervisorTurn {
  state: CharacterState;
  /** Ends Success early, when the character says it landed. */
  land: () => void;
}

/**
 * Set by the Supervisor's page: its own chat reports its turn here (null when it closes), so the
 * character at the top of the page acts it. Only that chat reports; workspace chats never do.
 */
export const SupervisorTurnContext = createContext<((turn: SupervisorTurn | null) => void) | null>(
  null,
);

/**
 * The floating character's state for the Supervisor's own turn: the live state while it runs,
 * Success once when it finishes, Error while its failed line is the last thing in the chat, and
 * otherwise idle (stopped, or resting).
 */
export function supervisorTurnState(
  phase: TurnPhase,
  live: CharacterState,
  failed: boolean,
): CharacterState {
  if (phase.kind === "live") return live;
  if (phase.kind === "success") return "success";
  return failed ? "error" : "idle";
}

/**
 * The smallest the Supervisor's character is drawn: its sidebar row's, the size of the other rows'
 * icons (`size-4`, 13px). Under it, its flat avatar.
 */
export const CHARACTER_MIN = 13;

/** Whether this browser can draw the character at all (WebGL2); else the flat avatar stays. */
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
 * The phase after `phase`, given the chat now: live while the turn is active, Success when it
 * finishes ("done"), and resting when it stops or fails (the failed line shows Error itself) or
 * when the chat shows no character. A turn that finished so fast the chat never drew it working
 * still plays Success, once: a finished turn the chat did not know of yet. Unchanged, the same
 * object comes back.
 */
export function nextPhase(
  phase: TurnPhase,
  {
    enabled,
    agentId,
    status,
    turnId,
  }: {
    enabled: boolean;
    /** The chat's session; unset while it is not known. */
    agentId: string | undefined;
    status: AgentInfo["status"] | undefined;
    turnId: string;
  },
): TurnPhase {
  // Resting, noting the chat and turn; the same object while they stay the same.
  const rest = (turn = turnId): TurnPhase => {
    if (agentId === undefined)
      return phase.kind === "none" && phase.agentId === undefined && phase.turnId === undefined
        ? phase
        : { kind: "none" };
    return phase.kind === "none" && phase.agentId === agentId && phase.turnId === turn
      ? phase
      : { kind: "none", agentId, turnId: turn };
  };
  if (!enabled || agentId === undefined) return rest();
  if ((status === "working" || status === "needs_input") && turnId)
    return phase.kind === "live" && phase.turnId === turnId ? phase : { kind: "live", turnId };
  if (phase.kind === "none") {
    // Finished between two renders: a new turn of the same chat, already done.
    const fresh =
      phase.agentId === agentId &&
      phase.turnId !== undefined &&
      !!turnId &&
      phase.turnId !== turnId;
    return fresh && status === "done" ? { kind: "success", turnId } : rest();
  }
  if (phase.kind === "success") return phase;
  if (status === "done") return { kind: "success", turnId: phase.turnId };
  return rest(phase.turnId);
}

/**
 * The phase of the Supervisor's character (`nextPhase`), moved on during render so no frame shows the
 * turn without it. Success lasts at most `SUCCESS_MS`; the returned function ends it early (when
 * the character says it landed).
 */
export function useTurnPhase(
  enabled: boolean,
  agent: Pick<AgentInfo, "id" | "status" | "turnId"> | undefined,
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
  });
  if (next !== phase) setPhase(next);
  const success = phase.kind === "success" ? phase : null;
  const agentId = agent?.id;
  const land = useCallback(
    () =>
      setPhase((current) =>
        current.kind === "success"
          ? { kind: "none", ...(agentId ? { agentId, turnId: current.turnId } : {}) }
          : current,
      ),
    [agentId],
  );
  useEffect(() => {
    if (!success) return;
    const timer = setTimeout(land, SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [success, land]);
  return [phase, land];
}
