import { z } from "zod";
import { WorkspaceCommandSchema, WorkspaceProjectSchema } from "./workspace.ts";
import { AgentApprovalModeSchema, AgentThinkingEffortSchema } from "./agent-controls.ts";

const Id = z.string().uuid();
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
const StepId = z
  .string()
  .min(1)
  .max(48)
  .regex(/^[a-zA-Z0-9_-]+$/);
const NextStep = z.object({
  id: StepId,
  label: z
    .string()
    .trim()
    .min(1)
    .max(90)
    .regex(/^[^\r\n]+$/),
  reply: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .refine((text) => !text.startsWith("/")),
});
const TaskBrief = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(90)
    .regex(/^[^\r\n]+$/),
  oneLiner: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[^\r\n]+$/),
  summary: z
    .string()
    .trim()
    .min(1)
    .max(3000)
    .describe(
      "One or two short paragraphs on the outcome, uncertainty and any decision needed. Avoid lists, headings and raw URLs.",
    ),
  attachmentNames: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(255)
        .regex(/^[^/\\\r\n]+$/),
    )
    .max(3)
    .optional()
    .describe(
      "Exact names of relevant attachments from this turn, in display order. No paths or URLs.",
    ),
});
export const SupervisorNextStepsProposalSchema = z.object({
  task: TaskBrief.optional(),
  nextSteps: z.array(NextStep).min(1).max(4).optional(),
  recommendedStepId: StepId.optional(),
});
export const SupervisorBriefNextStepsSchema = z
  .object({
    task: TaskBrief.optional().catch(undefined),
    nextSteps: z.array(NextStep.optional().catch(undefined)).max(4).optional().catch(undefined),
    recommendedStepId: StepId.optional().catch(undefined),
  })
  .transform(({ task, nextSteps, recommendedStepId }) => {
    const ids = new Set<string>();
    const valid = nextSteps?.filter((step): step is z.infer<typeof NextStep> => {
      if (!step || ids.has(step.id)) return false;
      ids.add(step.id);
      return true;
    });
    return {
      ...(task ? { task } : {}),
      ...(valid?.length ? { nextSteps: valid } : {}),
      ...(recommendedStepId && ids.has(recommendedStepId) ? { recommendedStepId } : {}),
    };
  });

export type TaskProposal = z.infer<typeof SupervisorBriefNextStepsSchema>;

/** The latest turn's request and reply preview, with optional structured follow-ups. */
export const SupervisorBriefSchema = z
  .object({
    sessionId: Id,
    turnId: z.string().nullable(),
    prompt: z.string().max(600).default(""),
    reply: z.string().max(1200),
    /** Distinct files changed by completed tools this turn. Older daemons omit it. */
    files: z.number().int().min(0).optional(),
  })
  .and(SupervisorBriefNextStepsSchema);
export type SupervisorBrief = z.infer<typeof SupervisorBriefSchema>;
/**
 * A reply that says nothing: "No response requested.", in any case, with or without its stop.
 * Claude gives one to a message that asked for nothing; the Supervisor chat never shows it.
 */
export function emptyReply(text: string): boolean {
  return /^no response requested\.?$/i.test(text.trim());
}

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
/** Read-only discovery shared by Supervisor's MCP tool and the signed-in team client. */
export const TEAM_DISCOVERY_CAPABILITY = "team-discovery-v1";
export const SupervisorDiscoverySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("workspaces") }),
  z.object({ kind: z.literal("layout"), projectId: Id }),
  z.object({
    kind: z.literal("sessions"),
    projectId: Id.optional(),
    query: z.string().max(500).optional(),
    offset: z.number().int().min(0).default(0),
  }),
]);
export type SupervisorDiscovery = z.infer<typeof SupervisorDiscoverySchema>;

export const SupervisorRequestSchema = z.object({
  type: z.literal("supervisor.request"),
  requestId: Id,
  operation: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("open") }),
    z.object({ kind: z.literal("team-discovery"), operation: SupervisorDiscoverySchema }),
    z.object({ kind: z.literal("status") }),
    z.object({ kind: z.literal("briefs"), sessionIds: z.array(Id).max(64) }),
    z.object({ kind: z.literal("revoke-sharing") }),
    /**
     * A waiting item's written explanation, answered once it is written, skipped, has failed or
     * took too long. `key` names the item (see `supervisorExplainKey`).
     */
    z.object({ kind: z.literal("explain"), sessionId: Id, key: z.string().min(1).max(300) }),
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
      discovery: z.string().max(8000).optional(),
      briefs: z.array(SupervisorBriefSchema).max(64).optional(),
      /**
       * What "explain" asked for: its text; "skipped" for a question's that would only restate the
       * question; "failed" when there is none to show.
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
           * dialog offers on Tab. Absent from older daemons and when it has none.
           */
          answer: z.string().max(400).optional(),
        })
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
    ...SupervisorDiscoverySchema.options,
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
