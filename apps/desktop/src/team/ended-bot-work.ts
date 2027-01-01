/**
 * What a bot left in a chat after it lost the chat. Ending its access, by deleting the share
 * message, stopping access, lowering it to Can read or pressing Stop, stops its job on the
 * server. The instruction it already queued lives in the machine's queue, and the turn it
 * started may be waiting on an approval, so the host's app takes both away: nothing a bot asked
 * for runs once it may no longer steer.
 *
 * This does not decide who may steer. The server does, and says so by stopping the job.
 */
import type { BotJob } from "@concors/api-client";
import type { AgentInfo, AgentOperation } from "@concors/protocol";
import { botInstruction } from "@/agents/bot-instruction";

type Job = Pick<BotJob, "id" | "hostId" | "machineId" | "status" | "actions" | "sessions"> &
  Partial<Pick<BotJob, "shared" | "goal" | "progress">>;
type Chat = Pick<AgentInfo, "id" | "queue" | "status"> &
  Partial<Pick<AgentInfo, "turnId" | "queuePaused">>;
/** An instruction handed to a chat whose turn has not been reported as finished. */
export interface Delivered {
  id: string;
  sessionId: string;
}
export interface EndedBotWork {
  /** Queued instructions to take out. */
  remove: Extract<AgentOperation, { kind: "queue-remove" }>[];
  /** Running turns to interrupt, once the machine confirms `id` has not finished. */
  /**
   * `noteChanged` is the job whose turn ended for a changed note in a chat whose queue was running: ending
   * it pauses that queue, which handing back then resumes.
   */
  interrupt: { id: string; sessionId: string; turnId: string; noteChanged?: string }[];
  /**
   * Turns waiting on an approval that this window did not hand over, so only the chat itself can
   * say whether the turn is the bot's under the old note. Another window of the same person, or
   * the app before a restart, handed it over.
   */
  ask: { sessionId: string; turnId: string; goal: string; noteChanged?: string }[];
  /** Chats whose queue only a note change paused, now that the bot has been handed back. */
  resume: string[];
  /** Chats the host has since resumed themselves, so a later pause there is their own. */
  forget: string[];
}

/** Whether a queued instruction carries this note, so a note cut short does not match its old self. */
function underNote(text: string, goal: string) {
  const note = botInstruction(text)?.note;
  return note === undefined || note === goal || note.startsWith(goal + "\nDone when ");
}

export function endedBotWork(
  jobs: Job[],
  chats: Chat[],
  delivered: Delivered[],
  user: string,
  machine: string,
  /** Chats whose queue a note change paused, and for which job (`clearEndedBotWork` keeps it). */
  noteChanged: ReadonlyMap<string, string> = new Map(),
): EndedBotWork {
  const work: EndedBotWork = { remove: [], interrupt: [], ask: [], resume: [], forget: [] };
  for (const job of jobs) {
    if (job.hostId !== user || job.machineId !== machine) continue;
    for (const chat of chats) {
      // Only handing that job back resumes the queue. Another bot given the chat later does not.
      if (noteChanged.get(chat.id) !== job.id) continue;
      // The turn is still ending while the chat waits on its approval.
      if (chat.status === "needs_input") continue;
      if (!chat.queuePaused || (job.status !== "paused" && job.status !== "working"))
        work.forget.push(chat.id);
      else if (job.status === "working") work.resume.push(chat.id);
    }
    // Changing a shared chat's note pauses its bot. What it queued under the old note goes, and
    // handing back sends the new one. Any other pause keeps its instruction for the resume.
    const goal = job.status === "paused" && job.shared ? job.goal : undefined;
    const reworded = !!goal;
    if (job.status !== "stopped" && job.status !== "done" && !reworded) continue;
    for (const chat of chats) {
      if (!job.sessions?.includes(chat.id)) continue;
      const queued = (chat.queue ?? []).filter(
        (q) => job.actions.includes(q.id) && !(reworded && underNote(q.text, goal)),
      );
      for (const q of queued)
        work.remove.push({ kind: "queue-remove", sessionId: chat.id, id: q.id });
      // Only one turn runs at a time. An instruction that left the queue unfinished is it.
      const running = delivered.find(
        (d) =>
          d.sessionId === chat.id &&
          job.actions.includes(d.id) &&
          !chat.queue?.some((q) => q.id === d.id),
      );
      // After a changed note, a turn still working is left to finish, but an approval it waits
      // on would run the old note, so that one ends. Once it has, the job no longer says so.
      const statuses =
        !reworded || job.progress?.startsWith("Note changed")
          ? reworded
            ? ["needs_input"]
            : ["starting", "working", "needs_input"]
          : [];
      if (running && chat.turnId && statuses.includes(chat.status))
        work.interrupt.push({
          id: running.id,
          sessionId: chat.id,
          turnId: chat.turnId,
          ...(reworded && !chat.queuePaused && { noteChanged: job.id }),
        });
      else if (goal && chat.turnId && statuses.includes(chat.status))
        work.ask.push({
          sessionId: chat.id,
          turnId: chat.turnId,
          goal,
          ...(!chat.queuePaused && { noteChanged: job.id }),
        });
    }
  }
  return work;
}

/** A bot shows Working while its instruction sits in a queue the host paused. */
export function heldByQueue(
  job: Pick<BotJob, "status" | "actions">,
  chat: Pick<AgentInfo, "queue" | "queuePaused">,
) {
  return (
    job.status === "working" &&
    !!chat.queuePaused &&
    !!chat.queue?.some((q) => job.actions.includes(q.id))
  );
}

type Request = (operation: AgentOperation) => Promise<{
  status: string;
  queuedCompletion?: unknown;
  conversation?: { items: { kind: string; turnId: string; text: string }[] };
}>;

/**
 * Applies `endedBotWork` on one machine. A failure is retried on the next look. `noteChanged` is
 * kept between looks: the chats whose queue this paused by ending a turn for a changed note.
 */
export async function clearEndedBotWork(
  work: EndedBotWork,
  request: Request,
  noteChanged = new Map<string, string>(),
) {
  for (const id of work.forget) noteChanged.delete(id);
  for (const sessionId of work.resume) {
    noteChanged.delete(sessionId);
    await request({ kind: "queue-pause", sessionId, paused: false }).catch(() => undefined);
  }
  for (const operation of work.remove) await request(operation).catch(() => undefined);
  for (const { id, sessionId, turnId, noteChanged: changed } of work.interrupt) {
    // The bot's turn may have ended and the host started their own since the last look.
    const done = await request({ kind: "queue-completion", sessionId, id }).catch(() => null);
    if (!done || done.status !== "ok" || done.queuedCompletion) continue;
    if (changed) noteChanged.set(sessionId, changed);
    await request({ kind: "interrupt", sessionId, turnId }).catch(() => undefined);
  }
  for (const { sessionId, turnId, goal, noteChanged: changed } of work.ask) {
    const read = await request({ kind: "read", sessionId }).catch(() => null);
    const asked = read?.conversation?.items.filter((i) => i.kind === "user") ?? [];
    // The message that began the waiting turn, or the latest one where the chat does not say.
    const text = (asked.findLast((i) => i.turnId === turnId) ?? asked.at(-1))?.text;
    // The host's own turn, or the bot's under the note as it now reads, keeps its approval.
    if (!text || !botInstruction(text) || underNote(text, goal)) continue;
    if (changed) noteChanged.set(sessionId, changed);
    await request({ kind: "interrupt", sessionId, turnId }).catch(() => undefined);
  }
}
