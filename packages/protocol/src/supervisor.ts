import { z } from "zod";
import {
  BotAppearanceSchema,
  SupervisorNameSchema,
  WorkspaceCommandSchema,
  WorkspaceProjectSchema,
} from "./workspace.ts";
import { AgentApprovalModeSchema, AgentThinkingEffortSchema } from "./agent-controls.ts";

const Id = z.string().uuid();
/** Daemons that keep bots: extra Supervisors made with "create-bot" and opened by ID. */
export const SUPERVISOR_BOTS_CAPABILITY = "supervisor-bots-v1";
/** Daemons that keep the original Supervisor's look and name, saved with "update-supervisor". */
export const SUPERVISOR_LOOK_CAPABILITY = "supervisor-look-v1";
/**
 * Daemons that post a status message when the person opens the Supervisor ("opened") or asks what
 * is going on, give each waiting item a pick and a safe or risky judgement with its explanation,
 * and answer "allow-all" under a status message.
 */
export const SUPERVISOR_STATUS_CAPABILITY = "supervisor-status-v1";
/** Daemons that keep Needs you items the person snoozed (see the "snooze" operation). */
export const SUPERVISOR_SNOOZE_CAPABILITY = "supervisor-snooze-v1";
/**
 * Daemons that answer "decline-item" (declines one request a status message listed), "suggest"
 * (messages the person might send next, and the one most likely), and record the suggestion the
 * person accepted (`said`) as their message: the one suggestion in the Supervisor's reply box.
 */
export const SUPERVISOR_QUICK_CAPABILITY = "supervisor-quick-v2";
/** How many pills sit above the composer at most. */
export const QUICK_PILLS_MAX = 3;
/** The status message's title in the Supervisor's conversation. */
export const SUPERVISOR_STATUS_TITLE = "Supervisor status";
/**
 * What an accepted "Allow…" or "Decline…" did, in a sentence, with cards for what still waits; its
 * detail is a `SupervisorLeftSchema`.
 */
export const SUPERVISOR_RESULT_TITLE = "Supervisor result";
/**
 * One plain sentence in the Supervisor's conversation when chats it watches finish with nothing
 * needed from the person: "Game QA finished: the tests pass." No detail; an app that does not know
 * the title shows its text as any other note.
 */
export const SUPERVISOR_FINISHED_TITLE = "Supervisor finished";
/** The row "Allow all" writes for the risky items it left: "Left for you: … because …". */
export const SUPERVISOR_LEFT_TITLE = "Left for you";
/**
 * One numbered item of a status message. `group`: "need-you" for safe approvals and questions,
 * "your-call" for risky requests and anything else that waits (a failure, a paused queue),
 * "finished" for a chat that finished since it was last opened.
 */
export const SupervisorStatusItemSchema = z.object({
  /** The item's key: the session and its request, or the session and its finished turn. */
  id: z.string().min(1).max(300),
  group: z.enum(["need-you", "your-call", "finished", "working"]),
  kind: z.enum(["approval", "question", "failure", "paused", "finished", "working"]),
  sessionId: Id,
  /** The request it is about, for an approval or a question. */
  pendingId: Id.optional(),
  /** The chat's name, which opens it, and its workspace. */
  chat: z.string().max(200),
  workspace: z.string().max(200).default(""),
  /** What follows the chat's name, as one sentence: "wants to run pnpm test." */
  text: z.string().max(400),
  /** The same in plain words, never a command: "wants to run its tests". */
  plain: z.string().max(400).optional(),
  /** What it asks for, as a noun: "the push to main". */
  noun: z.string().max(200).optional(),
  /** The Supervisor's pick: "allow", "decline" or one of a question's choices. Never "allow" when risky. */
  pick: z.string().max(200).optional(),
  /** One line: why it picked so, or why it is risky and what to do. */
  why: z.string().max(400).optional(),
  /** How many files a finished turn changed, when known. */
  files: z.number().int().min(0).optional(),
  /**
   * Set by "allow-all": "allowed", or "answered" for one already answered elsewhere; by
   * "decline-item": "declined".
   */
  outcome: z.enum(["allowed", "answered", "declined"]).optional(),
});
export type SupervisorStatusItem = z.infer<typeof SupervisorStatusItemSchema>;
/** A status message's detail: its items as posted, and what "Allow all" did once it ran. */
export const SupervisorStatusSchema = z.object({
  items: z.array(SupervisorStatusItemSchema).max(64),
  allowAll: z
    .object({
      at: z.string(),
      allowed: z.number().int().min(0),
      answered: z.number().int().min(0),
      left: z.number().int().min(0),
    })
    .optional(),
});
export type SupervisorStatus = z.infer<typeof SupervisorStatusSchema>;
/** The "Left for you" row's detail: the status message it ran under, and the items it left. */
export const SupervisorLeftSchema = z.object({
  statusId: z.string().max(300),
  items: z.array(SupervisorStatusItemSchema).max(64),
});
/**
 * The safe approvals "Allow all" answers under a status message: listed in "need-you", picked
 * "allow", and not yet answered by it. A snapshot of the message, never what arrived since.
 */
export function allowAllItems(status: SupervisorStatus): SupervisorStatusItem[] {
  if (status.allowAll) return [];
  return status.items.filter(
    (item) =>
      item.group === "need-you" &&
      item.kind === "approval" &&
      item.pick === "allow" &&
      !!item.pendingId &&
      !item.outcome,
  );
}
const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** A status message's headings with their counts, and their items, in the order it shows them. */
export function supervisorStatusGroups(items: readonly SupervisorStatusItem[]) {
  const need = items.filter((item) => item.group === "need-you");
  const call = items.filter((item) => item.group === "your-call");
  const finished = items.filter((item) => item.group === "finished");
  return [
    {
      group: "need-you" as const,
      heading: counted(need.length, "needs you", "need you"),
      items: need,
    },
    {
      group: "your-call" as const,
      heading: counted(call.length, "needs your call", "need your call"),
      items: call,
    },
    { group: "finished" as const, heading: "Finished", items: finished },
  ].filter((section) => section.items.length);
}
/** What "Allow all" did, in one line: "Allowed 3. 1 left for you." */
export function allowAllLine(result: NonNullable<SupervisorStatus["allowAll"]>): string {
  return [
    `Allowed ${result.allowed}.`,
    result.answered ? `${result.answered} already answered elsewhere.` : "",
    result.left ? `${result.left} left for you.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
/** What a status message with nothing in it says. */
export const SUPERVISOR_STATUS_EMPTY = "Nothing needs you right now, and nothing new has finished.";
const supervisorAgentSettings = {
  effort: AgentThinkingEffortSchema.optional(),
  mode: AgentApprovalModeSchema.optional(),
};
/** Daemons that answer "briefs": each session's latest reply, which Overview summarizes. */
export const SUPERVISOR_BRIEFS_CAPABILITY = "supervisor-briefs-v1";
export const SUPERVISOR_AGENT_SETTINGS_CAPABILITY = "supervisor-agent-settings-v1";
/**
 * Daemons that answer "explain": one or two plain sentences on what an item waiting on the person
 * is, written once by a small model of the chat's own provider.
 */
export const SUPERVISOR_EXPLAIN_CAPABILITY = "supervisor-explain-v1";
/**
 * What a chat can wait on the person for, as Needs you lists it: an open request (an approval or
 * a question), a failed turn, or a paused queue with instructions in it.
 */
export type SupervisorExplainItem = "request" | "failed" | "paused";
/**
 * The key "explain" names one waiting item by: the session's ID, then its open request's ID,
 * "failed:" and the failed turn's ID, or "paused:" and the first queued instruction's ID. Null when
 * the session is not waiting on that item.
 */
export function supervisorExplainKey(
  agent: {
    id: string;
    status: string;
    turnId: string | null;
    pending: readonly { id: string; kind: string }[];
    queue?: readonly { id: string }[] | undefined;
    queuePaused?: boolean | undefined;
  },
  item: SupervisorExplainItem,
): string | null {
  const pending = agent.pending[0];
  if (item === "request")
    return pending && (pending.kind === "approval" || pending.kind === "questions")
      ? `${agent.id}:${pending.id}`
      : null;
  if (item === "failed")
    return agent.status === "failed" ? `${agent.id}:failed:${agent.turnId ?? "none"}` : null;
  const head = agent.queuePaused ? agent.queue?.[0] : undefined;
  return head ? `${agent.id}:paused:${head.id}` : null;
}
/**
 * The start of a session's latest turn: what it was asked and the last thing it replied, enough
 * for a line each, never the transcript.
 */
export const SupervisorBriefSchema = z.object({
  sessionId: Id,
  turnId: z.string().nullable(),
  prompt: z.string().max(600).default(""),
  reply: z.string().max(1200),
  /** How many files the turn changed. Absent from older daemons. */
  files: z.number().int().min(0).optional(),
});
export type SupervisorBrief = z.infer<typeof SupervisorBriefSchema>;
/**
 * A reply that says nothing: "No response requested.", in any case, with or without its stop.
 * Claude gives one to a message that asked for nothing; the Supervisor chat never shows it.
 */
export function emptyReply(text: string): boolean {
  return /^no response requested\.?$/i.test(text.trim());
}

/** Why a hand-off to or from a deleted bot ended. */
export const BOT_DELETED = "Bot deleted";

/**
 * Where a message to Supervisor ends and the agents and workspaces it @-mentions begin, one JSON
 * line each. What follows is for the model to resolve, so previews of the message stop here.
 */
export const SUPERVISOR_REFERENCES_MARKER = "\n\nConcors references (resolve by ID):\n";
/** The native iOS host supplies the recipients it actually disclosed, never the model. */
export const SupervisorSharingSchema = z.object({
  revision: z.number().int().nonnegative(),
  providers: z.array(z.string().min(1).max(128)).max(64),
});
export type SupervisorSharing = z.infer<typeof SupervisorSharingSchema>;

export const SupervisorDeliverySchema = z.object({
  id: Id,
  supervisorId: Id,
  sessionId: Id,
  projectId: Id,
  text: z.string().max(16000),
  status: z.enum([
    "pending",
    "queued",
    "working",
    "needs_input",
    "done",
    "failed",
    "interrupted",
    "cancelled",
  ]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  error: z.string().max(4000).optional(),
});
export type SupervisorDelivery = z.infer<typeof SupervisorDeliverySchema>;
/** A request one bot handed another, as the daemon records it. */
export const SupervisorHandoffSchema = z.object({
  id: Id,
  /** The asking and asked bots' containers, and their conversations when it was sent. */
  askerId: Id,
  askerSessionId: Id,
  askedId: Id,
  askedSessionId: Id,
  /** Every bot the request passed through, the first asker first and the asked bot last. */
  chain: z.array(Id).min(2).max(8),
  /** The request's first line. */
  title: z.string().max(240),
  status: z.enum(["in progress", "needs you", "done", "failed"]),
  error: z.string().max(4000).optional(),
  /** The start of the asked bot's reply, once it finished. */
  reply: z.string().max(600).optional(),
  /**
   * The delivery carrying the request now, when the asker repeated it and this record was reused;
   * absent while it is the record's own ID.
   */
  deliveryId: Id.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SupervisorHandoff = z.infer<typeof SupervisorHandoffSchema>;
/** What "suggest" answers: messages the person might send next, and the likeliest. */
export const SupervisorSuggestionsSchema = z.object({
  status: z.enum(["ready", "failed"]),
  messages: z.array(z.string().min(1).max(80)).max(QUICK_PILLS_MAX),
  next: z.string().min(1).max(120).optional(),
});
export type SupervisorSuggestions = z.infer<typeof SupervisorSuggestionsSchema>;
export const SupervisorRequestSchema = z.object({
  type: z.literal("supervisor.request"),
  requestId: Id,
  operation: z.discriminatedUnion("kind", [
    /** Without `botId`, the original Supervisor. */
    z.object({ kind: z.literal("open"), botId: Id.optional() }),
    z.object({
      kind: z.literal("create-bot"),
      name: z.string().trim().min(1).max(60),
      /** Optional; an empty role is the same as none. */
      role: z.string().trim().max(200).optional(),
    }),
    /** Renames a bot and sets its role; an empty role clears it. Not the original Supervisor. */
    z.object({
      kind: z.literal("update-bot"),
      botId: Id,
      name: z.string().trim().min(1).max(60),
      role: z.string().trim().max(200).optional(),
    }),
    /**
     * Deletes a bot: its conversations, with whatever waits in them, go; the chats it owns move to
     * the original Supervisor; its open hand-offs fail. Not the original Supervisor.
     */
    z.object({ kind: z.literal("delete-bot"), botId: Id }),
    /**
     * Saves the original Supervisor's look (see `SUPERVISOR_LOOK_CAPABILITY`), and its name when one
     * is given; without one the saved name stays.
     */
    z.object({
      kind: z.literal("update-supervisor"),
      appearance: BotAppearanceSchema,
      name: SupervisorNameSchema.optional(),
    }),
    z.object({ kind: z.literal("status") }),
    z.object({ kind: z.literal("briefs"), sessionIds: z.array(Id).max(64) }),
    /**
     * A waiting item's written explanation, answered once it is written, skipped, has failed or
     * took too long. `key` names the item (see `supervisorExplainKey`).
     */
    z.object({ kind: z.literal("explain"), sessionId: Id, key: z.string().min(1).max(300) }),
    /**
     * Runs a failed turn again, from Needs you: a failed hand-off is sent to the asked bot again
     * under its own record; anything else resends the message the failed turn was working on.
     */
    z.object({ kind: z.literal("retry"), sessionId: Id }),
    z.object({ kind: z.literal("revoke-sharing") }),
    /**
     * The person opened the Supervisor: a status message is posted in its conversation when
     * something changed since they last looked, and never twice for the same state.
     */
    z.object({ kind: z.literal("opened") }),
    /**
     * Allows the safe approvals a status message listed (see `allowAllItems`), skips any already
     * answered, and leaves the risky ones for the person, saying so in a row.
     */
    z.object({
      kind: z.literal("allow-all"),
      itemId: z.string().min(1).max(300),
      /**
       * The suggestion the person accepted and sent unchanged ("Allow the 2 safe requests"),
       * recorded as their message in the Supervisor's conversation; no model turn runs for it.
       */
      said: z.string().trim().min(1).max(200).optional(),
    }),
    /**
     * Declines one approval a status message listed (`entryId`, one of its items), as its "Decline"
     * button would, and marks it declined in the message. Nothing else is answered.
     */
    z.object({
      kind: z.literal("decline-item"),
      itemId: z.string().min(1).max(300),
      entryId: z.string().min(1).max(300),
      /** As "allow-all"'s: the accepted suggestion, recorded as the person's message. */
      said: z.string().trim().min(1).max(200).optional(),
    }),
    /**
     * What the person might send the Supervisor next, from the small model: up to three short
     * messages, and the one most likely when there is one. Failed when the model gave none in time.
     */
    z.object({ kind: z.literal("suggest") }),
    /**
     * Snoozes a Needs you item (`key`: its request's ID, or "session:turn" for a failure or a
     * paused queue) until `until`, or with `until` null until its chat changes; `clear` brings it
     * back at once, which Undo does. Kept by the daemon, so it survives a restart.
     */
    z.object({
      kind: z.literal("snooze"),
      sessionId: Id,
      key: z.string().min(1).max(300),
      until: z.string().datetime().nullable(),
      clear: z.boolean().optional(),
    }),
  ]),
});
export type SupervisorRequest = z.infer<typeof SupervisorRequestSchema>;
export type SupervisorOperation = SupervisorRequest["operation"];
export const SupervisorResultSchema = z.object({
  type: z.literal("supervisor.result"),
  requestId: Id,
  outcome: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("ok"),
      project: WorkspaceProjectSchema.optional(),
      deliveries: z.array(SupervisorDeliverySchema).max(128),
      briefs: z.array(SupervisorBriefSchema).max(64).optional(),
      /** The chats each Supervisor conversation follows. Absent from daemons without bots. */
      watches: z
        .array(z.object({ supervisorId: Id, sessionId: Id }))
        .max(1024)
        .optional(),
      /**
       * Each Supervisor's last message, by its container's ID: the newest message in the
       * conversation it shows, cut short. Absent from daemons without bots.
       */
      latest: z
        .array(z.object({ projectId: Id, text: z.string().max(300) }))
        .max(17)
        .optional(),
      /**
       * Which Supervisor each chat belongs to, by the Supervisor's container ID: the one that
       * started it, or else the first that sent it work. Absent from daemons without bots.
       */
      owners: z
        .array(z.object({ sessionId: Id, projectId: Id }))
        .max(1024)
        .optional(),
      /** Every hand-off between bots, newest first. Absent from daemons without hand-offs. */
      handoffs: z.array(SupervisorHandoffSchema).max(128).optional(),
      /**
       * What "explain" asked for: its text, "skipped" for a question's that would only restate
       * the question, or "failed" when there is none to show.
       */
      explanation: z
        .object({
          key: z.string().max(300),
          status: z.enum(["ready", "failed", "skipped"]),
          text: z.string().max(300).optional(),
          /**
           * The Supervisor's pick: "allow", "decline" or one of a question's choices. Absent when
           * the small model gave none or failed, and never "allow" for a risky request.
           */
          pick: z.string().max(200).optional(),
          /** Safe or risky (see the daemon's rules); risky whenever the model step failed. */
          risk: z.enum(["safe", "risky"]).optional(),
          /** One line: why it is risky, or why the pick. */
          why: z.string().max(400).optional(),
          /**
           * For a question with no choices, the answer Supervisor would give, which the Needs you
           * dialog's answer box starts with. Absent from older daemons and when it has none.
           */
          answer: z.string().max(400).optional(),
        })
        .optional(),
      /** What "suggest" asked for: failed when the small model gave none in time. */
      suggestions: SupervisorSuggestionsSchema.optional(),
      /**
       * The Needs you items snoozed now, each until its time or, with none, until its chat
       * changes. Absent from daemons without snoozing.
       */
      snoozed: z
        .array(z.object({ sessionId: Id, key: z.string().max(300), until: z.string().nullable() }))
        .max(256)
        .optional(),
    }),
    z.object({ status: z.literal("error"), message: z.string() }),
  ]),
});
export type SupervisorResult = z.infer<typeof SupervisorResultSchema>;

/** One typed contract for MCP and the local command bridge. The calling session is authenticated separately. */
export const SupervisorControlSchema = z.object({
  /** Optional: names a change so that retrying it returns the first result instead of repeating it. */
  requestId: Id.optional(),
  operation: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("workspaces") }),
    z.object({ kind: z.literal("layout"), projectId: Id }),
    z.object({
      kind: z.literal("sessions"),
      projectId: Id.optional(),
      query: z.string().max(500).optional(),
      offset: z.number().int().min(0).default(0),
    }),
    z.object({
      kind: z.literal("read"),
      sessionId: Id,
      before: z.number().int().min(0).optional(),
    }),
    /**
     * Another bot's own conversation (by its container ID) and what it waits on the person for,
     * read-only: nothing can be answered, approved or sent as that bot.
     */
    z.object({
      kind: z.literal("read-bot"),
      botId: Id,
      before: z.number().int().min(0).optional(),
    }),
    z.object({
      kind: z.literal("send"),
      sessionId: Id,
      text: z.string().trim().min(1).max(16000),
      whenBusy: z.enum(["queue", "reject", "steer"]).default("queue"),
    }),
    z.object({
      kind: z.literal("start"),
      projectId: Id,
      provider: z.string().min(1).max(128),
      model: z.string().max(1024).optional(),
      ...supervisorAgentSettings,
      name: z.string().trim().min(1).max(120).optional(),
      open: z.boolean().default(true),
    }),
    z
      .object({
        kind: z.literal("configure"),
        sessionId: Id,
        ...supervisorAgentSettings,
      })
      .refine((op) => op.effort !== undefined || op.mode !== undefined, {
        message: "Choose a thinking effort or approval mode to change.",
      }),
    z.object({ kind: z.literal("workspace"), command: WorkspaceCommandSchema }),
    z.object({ kind: z.literal("open-session"), sessionId: Id }),
    z.object({
      kind: z.literal("interrupt"),
      sessionId: Id,
      turnId: z.string().min(1),
      confirmed: z.literal(true),
    }),
    z.object({ kind: z.literal("queue-remove"), sessionId: Id, id: Id }),
    z.object({ kind: z.literal("status") }),
    /**
     * Hands a request to another bot (by its container ID). It arrives in that bot's chat from
     * this one; its reply comes back here as a notice.
     */
    z.object({
      kind: z.literal("ask-bot"),
      botId: Id,
      text: z.string().trim().min(1).max(16000),
    }),
    /** What every bot is doing: its conversation, the chats it owns, and every hand-off. */
    z.object({ kind: z.literal("team") }),
    z.object({ kind: z.literal("capabilities") }),
    z.object({ kind: z.literal("watch"), sessionId: Id, enabled: z.boolean().default(true) }),
    z.object({
      kind: z.literal("wait"),
      sessionIds: z.array(Id).min(1).max(8),
      timeoutMs: z.number().int().min(1).max(25000).default(20000),
      on: z.enum(["attention", "change"]).default("attention"),
    }),
  ]),
});
export type SupervisorControl = z.infer<typeof SupervisorControlSchema>;
