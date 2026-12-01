import { z } from "zod";
import { WorkspaceCommandSchema, WorkspaceProjectSchema } from "./workspace.ts";

const Id = z.string().uuid();
/** Daemons that keep bots: extra Supervisors made with "create-bot" and opened by ID. */
export const SUPERVISOR_BOTS_CAPABILITY = "supervisor-bots-v1";
/** Daemons that answer "briefs": each session's latest reply, which Overview summarizes. */
export const SUPERVISOR_BRIEFS_CAPABILITY = "supervisor-briefs-v1";
/**
 * The start of a session's latest turn: what it was asked and the last thing it replied, enough
 * for a line each, never the transcript.
 */
export const SupervisorBriefSchema = z.object({
  sessionId: Id,
  turnId: z.string().nullable(),
  prompt: z.string().max(600).default(""),
  reply: z.string().max(1200),
});
export type SupervisorBrief = z.infer<typeof SupervisorBriefSchema>;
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
    z.object({ kind: z.literal("status") }),
    z.object({ kind: z.literal("briefs"), sessionIds: z.array(Id).max(64) }),
    z.object({ kind: z.literal("revoke-sharing") }),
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
      name: z.string().trim().min(1).max(120).optional(),
      open: z.boolean().default(true),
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
