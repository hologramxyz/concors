import { z } from "zod";
const id = z.string().min(1);
const entry = z.object({ id, name: z.string() });
/** Sessions of the Devin organizations connected to the person's own bots. No credential is included. */
export const devinSessions = z.object({
  // Bots whose key Devin refused. Older servers omit it.
  blocked: z.array(id).default([]),
  sessions: z.array(
    z.object({
      id,
      botId: id,
      title: z.string(),
      url: z.url(),
      stage: z.enum(["Needs you", "Working", "Ready for review", "Done"]),
      updatedAt: z.string(),
    }),
  ),
});
export type DevinSession = z.infer<typeof devinSessions>["sessions"][number];
/** What the person asked their connected Grok Bots, one task per message. Grok reports no
 *  progress, so a task is waiting for its reply or has it. */
export const grokTasks = z.object({
  tasks: z.array(
    z.object({
      id,
      botId: id,
      roomId: id,
      title: z.string(),
      stage: z.enum(["Working", "Done"]),
      updatedAt: z.string(),
    }),
  ),
});
/** What the person asked any of their reply-connected bots, Devin included. A Devin connected by
 *  its own prompt has no key to list sessions with, so this is how its work is known. */
export const botTasks = z.object({
  tasks: z.array(grokTasks.shape.tasks.element.extend({ provider: z.enum(["devin", "grok-bot"]) })),
});
export type BotTask = z.infer<typeof botTasks>["tasks"][number];
export type GrokTask = z.infer<typeof grokTasks>["tasks"][number];
export const teamHome = z.object({
  botJobs: z.boolean().optional(),
  sessionJobs: z.boolean().optional(),
  botJobContinuation: z.boolean().optional(),
  chatDiscovery: z.boolean().optional(),
  chatActivity: z.boolean().optional(),
  chatShares: z.boolean().optional(),
  externalBots: z.boolean().optional(),
  externalReplies: z.boolean().optional(),
  devinSessions: z.boolean().optional(),
  grokTasks: z.boolean().optional(),
  botTasks: z.boolean().optional(),
  // Connected bots can live in a team and be shared with teammates.
  externalSharing: z.boolean().optional(),
  // The owner of a connected bot can add it to a channel, where a mention reaches it.
  externalChannels: z.boolean().optional(),
  // The owner can copy a prompt that lets their bot connect itself.
  externalSetup: z.boolean().optional(),
  // The owner can copy a prompt that lets a connected bot add its own reply connector.
  externalReplySetup: z.boolean().optional(),
  // The reply connector's address, when adding it by URL alone ends in Concors sign-in.
  externalReplySignIn: z.string().optional(),
  // Older servers omit this field. Null means the first personal bot can create a space.
  personalSpaceId: id.nullish(),
  privateBotWorkspaces: z.boolean().optional(),
  teams: z.array(entry.extend({ owner: id.nullable(), logo: z.string().nullish() })),
  invitations: z.array(entry),
  models: z.array(z.string()),
  // Older servers only send the ordered IDs.
  modelDetails: z
    .array(
      z.object({
        id,
        provider: z.string(),
        name: z.string(),
        inputPerMillion: z.number().nonnegative(),
        outputPerMillion: z.number().nonnegative(),
        contextWindow: z.number().positive(),
      }),
    )
    .optional(),
  turnReserve: z.number(),
  spent: z.number(),
  held: z.number(),
  micros: z.number(),
  ledger: z.array(
    z.object({
      bot: z.string(),
      model: z.string(),
      at: z.string(),
      status: z.string(),
      cost: z.number().nullable(),
      charged: z.number().nullable(),
    }),
  ),
});
const botTrigger = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("weekly"),
    days: z.array(z.int().min(1).max(7)).min(1).max(7),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    timezone: z.string().min(1).max(80),
  }),
  z.object({ kind: z.literal("interval"), minutes: z.int().min(15).max(1440) }),
  z.object({ kind: z.literal("webhook") }),
]);

export const teamAutomations = z.object({
  webhookBase: z.url(),
  items: z.array(
    z.object({
      id,
      name: z.string(),
      prompt: z.string(),
      trigger: botTrigger,
      enabled: z.boolean(),
      nextAt: z.string().nullable(),
      lastAt: z.string().nullable(),
      lastError: z.string().nullable(),
      status: z.enum(["reserved", "done", "failed"]).nullable(),
      callbackUrl: z.url().nullable().optional(),
      hasCallbackSecret: z.boolean().optional(),
      lastCallbackAt: z.string().nullable().optional(),
      lastCallbackStatus: z.int().nullable().optional(),
      lastCallbackError: z.string().nullable().optional(),
      runs: z
        .array(
          z.object({
            id: z.string(),
            at: z.string(),
            status: z.enum(["running", "done", "failed"]),
            error: z.string().nullable(),
            callbackStatus: z.number().nullish(),
            callbackError: z.string().nullish(),
          }),
        )
        .optional(),
    }),
  ),
});

export type TeamAutomation = z.infer<typeof teamAutomations>["items"][number];
// Mobile accepts the same bounded commands as the team API. The server validates the
// time zone against its calendar and decides whether the caller owns this bot.
export const teamAutomationCommandSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("save"),
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(80),
    prompt: z.string().trim().min(1).max(3500),
    trigger: botTrigger,
    callbackUrl: z.string().trim().url().max(2000).nullable().optional(),
    callbackSecret: z.string().trim().max(500).nullable().optional(),
  }),
  z.object({ kind: z.literal("enable"), id: z.uuid(), enabled: z.boolean() }),
  z.object({ kind: z.literal("delete"), id: z.uuid() }),
  z.object({ kind: z.literal("rotate"), id: z.uuid() }),
]);
export type TeamAutomationCommand = z.infer<typeof teamAutomationCommandSchema>;

const taskFields = {
  priority: z.enum(["none", "urgent", "high", "medium", "low"]).optional(),
  dueDate: z.iso.date().nullable().optional(),
  labels: z.array(z.string().trim().min(1).max(32)).max(10).optional(),
  estimate: z.number().int().min(0).max(100).nullable().optional(),
  parentId: z.uuid().nullable().optional(),
};
export const taskStage = z.enum(["backlog", "todo", "working", "review", "done"]);
export type TaskStage = z.infer<typeof taskStage>;
/** What a bot's tools produced, kept on its message and drawn as a card. */
export const teamCard = z.object({
  kind: z.enum(["task", "pr", "artifact", "action"]),
  id,
});
export type TeamCard = z.infer<typeof teamCard>;
const pr = { repository: z.string(), number: z.number().int().positive() };
export const teamOperation = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("concors_control"),
    operation: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("workspaces") }),
      z.object({ kind: z.literal("layout"), projectId: z.uuid() }),
      z.object({
        kind: z.literal("sessions"),
        projectId: z.uuid().optional(),
        query: z.string().max(500).optional(),
        offset: z.number().int().nonnegative().default(0),
      }),
    ]),
  }),
  z.object({ kind: z.literal("create_tab"), name: z.string() }),
  z.object({ kind: z.literal("rename_tab"), name: z.string(), tabId: id }),
  z.object({
    kind: z.literal("split_pane"),
    tabId: id,
    paneId: id,
    axis: z.enum(["horizontal", "vertical"]),
  }),
  z.object({
    kind: z.literal("start_session"),
    name: z.string(),
    provider: z.enum(["codex", "claude"]),
    instruction: z.string(),
  }),
  z.object({ kind: z.literal("follow_up"), sessionId: id, instruction: z.string() }),
  z.object({ kind: z.literal("interrupt_session"), sessionId: id }),
  z.object({ kind: z.literal("read_session"), sessionId: id }),
  z.object({ kind: z.literal("inspect_pr"), ...pr }),
  z.object({ kind: z.literal("review_pr"), ...pr, provider: z.enum(["claude", "codex"]) }),
  // The requester confirms a specific head. A bot can also require a particular commit.
  z.object({ kind: z.literal("merge_pr"), ...pr, sha: z.string().optional() }),
]);
/** Work a bot asked of the requester's own machine; only they are sent it. */
export const teamAction = z.object({
  id,
  turnId: id,
  machine: id,
  project: id,
  status: z.string(),
  completionStatus: z.enum(["done", "failed", "interrupted"]).nullish(),
  sessionId: id.nullish(),
  operation: teamOperation,
  createdAt: z.string().optional(),
});
export const teamView = z.object({
  members: z.array(entry.extend({ image: z.string().nullish() })),
  rooms: z.array(
    entry.extend({
      kind: z.enum(["dm", "channel"]),
      topic: z.string().default(""),
      description: z.string().default(""),
      visibility: z.enum(["public", "private"]).default("public"),
      people: id.array(),
      bots: id.array(),
      // When its latest message arrived; older servers leave it out.
      lastMentionAt: z.string().nullish(),
      lastAt: z.string().nullable().default(null),
    }),
  ),
  bots: z.array(
    entry.extend({
      owner: id,
      model: z.string(),
      appearance: z.record(z.string(), z.unknown()).nullable().default(null),
      sharedWith: id.array(),
      /** A connected bot its owner opened to everyone in the team. */
      sharedWithTeam: z.boolean().optional(),
      canDm: z.boolean(),
      externalProvider: z.enum(["devin", "grok-bot"]).optional(),
      workspaceId: id.optional(),
      role: z.string().default(""),
      instructions: z.string().default(""),
    }),
  ),
  tasks: z.array(
    z.object({
      id,
      title: z.string(),
      botId: id.nullable(),
      userId: id.nullable().default(null),
      description: z.string().nullable(),
      assigneeId: id.nullish(),
      stage: taskStage,
      ...taskFields,
      number: z.number().optional(),
      position: z.number().optional(),
      archivedAt: z.string().nullish(),
      commentCount: z.number().optional(),
      createdAt: z.string().optional(),
    }),
  ),
  pulls: z.array(
    z.object({
      id,
      repository: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
      number: z.number().int().positive(),
      title: z.string(),
      mergedAt: z.string().nullable(),
    }),
  ),
  artifacts: z.array(
    z.object({
      id,
      title: z.string(),
      url: z.url({ protocol: /^https$/ }).nullable(),
      body: z.string().nullable(),
    }),
  ),
  // This person's recent requests still waiting for their machine, from any conversation.
  actions: z.array(teamAction).default([]),
  // Email links stay in the recipient’s inbox.
  invites: z
    .array(
      z.object({
        id,
        email: z.string(),
        canRevoke: z.boolean(),
        createdAt: z.string(),
      }),
    )
    .default([]),
});
export const teamReaction = z.object({
  messageId: id,
  userId: id,
  emoji: z.string(),
});
export type TeamReaction = z.infer<typeof teamReaction>;
export const replySnapshot = z.object({
  seq: z.number().int().nonnegative(),
  text: z.string().max(8000),
  // While a tool runs: what the bot is doing ("" before it says). Absent on older servers.
  status: z.string().max(200).optional(),
});
export const replyFrame = z.union([replySnapshot, z.object({ done: z.literal(true) })]);
export const TASK_ACTIVITIES = [
  "starting",
  "thinking",
  "planning",
  "reading",
  "searching",
  "editing",
  "running",
  "working",
] as const;
/** One bot task in a channel, drawn on its one message (`messageId`) and updated in place. */
export const teamTask = z.object({
  id,
  origin: z.enum(["request", "mention"]).catch("request"),
  messageId: id,
  threadId: id,
  botId: id,
  hostId: id,
  /** The bot turn behind it, whose own reply row it replaces. */
  turnId: id.nullable(),
  name: z.string(),
  status: z.enum(["working", "needs_input", "paused", "waiting", "done", "stuck", "stopped"]),
  progress: z.string(),
  waiting: z.enum(["machine", "approval", "question"]).nullable().catch(null),
  // A newer server can name a failure this app does not know. Its line still says what happened.
  error: z
    .enum([
      "signed_out",
      "rate_limited",
      "model_unavailable",
      "credits",
      "timeout",
      "context",
      "launch",
      "access",
      "steps",
      "failed",
    ])
    .nullable()
    .catch("failed"),
  offline: z.boolean(),
  activity: z.enum(TASK_ACTIVITIES).nullable().catch("working"),
  step: z.object({ now: z.number().int(), total: z.number().int() }).nullable(),
  provider: id.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  actions: z.array(id),
  // The rest is sent to its host alone.
  doneWhen: z.string().optional(),
  detail: z.string().nullish(),
  machineId: id.nullish(),
  machineName: z.string().nullish(),
  projectId: id.nullish(),
  sessions: z.array(id).optional(),
});
export type TeamTask = z.infer<typeof teamTask>;
/** What a stopped or paused task still has on its machine. */
export const teamTaskReceipt = z.object({
  id,
  running: z.array(z.object({ id, sessionId: id.nullish() })).optional(),
});
export type TeamTaskTurn = NonNullable<z.infer<typeof teamTaskReceipt>["running"]>[number];
export const roomView = z.object({
  /** Absent in direct messages, and on servers that still post every step. */
  tasks: z.array(teamTask).optional(),
  external: z
    .object({
      state: z.enum(["ready", "sending", "working", "uncertain", "closed", "disconnected"]),
      sessionUrl: z.string().nullable(),
      replyState: z.enum(["off", "configured", "verified"]).nullish(),
      // The owner copied a setup prompt whose link the bot has not opened yet.
      replySetupPending: z.boolean().optional(),
      // This bot's own connector address: sign-in through it can only approve this bot.
      replySignIn: z.string().optional(),
      pendingReplies: z.number().int().nonnegative().optional(),
      detail: z.string().nullable(),
    })
    .optional(),
  typing: z
    .array(z.object({ userId: id, threadId: id.nullable(), expiresAt: z.iso.datetime() }))
    .optional(),
  before: z.uuid().nullish(),
  savedIds: z.array(id).optional(),
  messages: z.array(
    z.object({
      id,
      userId: id.nullable(),
      botId: id.nullable(),
      editedAt: z.string().nullish(),
      pinnedAt: z.string().nullish(),
      deletedAt: z.string().nullish(),
      threadId: id.nullable().default(null),
      text: z.string(),
      followUpNeedsCredits: z.boolean().optional(),
      cards: z.array(teamCard).default([]),
      createdAt: z.string(),
    }),
  ),
  reactions: z.array(teamReaction).default([]),
  turns: z.array(
    z.object({
      id,
      messageId: id,
      botId: id,
      status: z.string(),
      // Present only for active turns on servers that support streaming.
      stream: replySnapshot.optional(),
    }),
  ),
  actions: z.array(teamAction),
});
export type TeamRoomView = z.infer<typeof roomView>;
export type TeamMessage = TeamRoomView["messages"][number];
export type TeamView = z.infer<typeof teamView>;
export type TeamHome = z.infer<typeof teamHome>;
export type TeamOperation = z.infer<typeof teamOperation>;
export type TeamAction = z.infer<typeof teamAction>;
const people = z.array(z.string().min(1).max(256)).max(64);
const bots = z.array(z.uuid()).max(16);
const label = z.string().min(1).max(80);
const botName = z.string().regex(/^[a-z][a-z0-9_-]{0,30}$/i);
const botRole = z
  .string()
  .trim()
  .max(80)
  .regex(/^[^\r\n]*$/);
const responsibilities = z.string().trim().min(1).max(1800);
export const devinOrganizationIdSchema = z
  .string()
  .trim()
  .regex(/^org[_-][a-zA-Z0-9_-]{1,128}$/);
export const teamCommandSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("connect_bot"),
    appearance: z.record(z.string(), z.unknown()).nullable().optional(),
    name: botName,
    connection: z.union([
      z.object({
        provider: z.literal("devin"),
        organization: devinOrganizationIdSchema,
        maxAcu: z.number().int().min(1).max(100),
        key: z.string().min(8).max(2048),
      }),
      z.object({
        provider: z.enum(["devin", "grok-bot"]),
        webhook: z.url(),
        key: z.string().min(8).max(2048),
      }),
    ]),
    people: people.optional(),
    everyone: z.boolean().optional(),
  }),
  z.object({ kind: z.literal("disconnect_bot"), botId: z.uuid() }),
  z.object({
    kind: z.literal("share_artifact"),
    source: z.union([
      z.strictObject({ id: z.uuid() }),
      z.strictObject({
        title: z.string().trim().min(1).max(120),
        url: z.url({ protocol: /^https$/ }).max(2048),
      }),
    ]),
  }),
  z.object({
    kind: z.literal("update_artifact"),
    id: z.uuid(),
    title: z.string().trim().min(1).max(120),
    content: z.union([
      z.strictObject({ body: z.string().trim().min(1).max(4000) }),
      z.strictObject({ url: z.url({ protocol: /^https$/ }).max(2048) }),
    ]),
  }),
  z.object({ kind: z.literal("delete_artifact"), id: z.uuid() }),
  z.object({
    kind: z.literal("typing"),
    roomId: z.uuid(),
    threadId: z.uuid().nullable(),
    active: z.boolean(),
  }),
  z.object({
    kind: z.literal("profile"),
    name: z.string().trim().min(1).max(80),
    logo: z.string().max(16384).nullable(),
  }),
  z.object({ kind: z.literal("invite"), email: z.email().max(254) }),
  z.object({ kind: z.literal("resend_invite"), id: z.uuid() }),
  z.object({ kind: z.literal("revoke_invite"), id: z.uuid() }),
  z.object({
    kind: z.literal("bot"),
    workspaceId: id.optional(),
    name: botName,
    role: botRole.optional(),
    model: z.string().min(1).max(256),
    instructions: responsibilities,
    appearance: z.record(z.string(), z.unknown()).nullable().optional(),
    people,
  }),
  z.object({
    kind: z.literal("configure_bot"),
    botId: z.uuid(),
    name: botName.optional(),
    role: botRole.optional(),
    instructions: responsibilities.optional(),
    model: z.string().min(1).max(256).optional(),
    appearance: z.record(z.string(), z.unknown()).nullable().optional(),
  }),
  z.object({
    kind: z.literal("share"),
    botId: z.uuid(),
    people,
    everyone: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("room"),
    introduce: z.boolean().optional(),
    type: z.enum(["dm", "channel"]),
    name: label,
    topic: z.string().max(250).optional(),
    description: z.string().max(1000).optional(),
    visibility: z.enum(["public", "private"]).optional(),
    people,
    bots,
  }),
  z.object({
    kind: z.literal("update_room"),
    roomId: z.uuid(),
    name: label.optional(),
    topic: z.string().max(250).optional(),
    description: z.string().max(1000).optional(),
    visibility: z.enum(["public", "private"]).optional(),
    expectedVisibility: z.enum(["public", "private"]).optional(),
  }),
  z.object({ kind: z.literal("add"), roomId: z.uuid(), people, bots }),
  z.object({ kind: z.literal("remove_bot"), roomId: z.uuid(), botId: z.uuid() }),
  z.object({
    kind: z.literal("task"),
    ...taskFields,
    title: z.string().min(1).max(120),
    description: z.string().max(4000).optional(),
    stage: taskStage,
    assigneeId: id.nullish(),
  }),
  z.object({
    kind: z.literal("update_task"),
    ...taskFields,
    archived: z.boolean().optional(),
    stage: taskStage.optional(),
    id: z.uuid(),
    title: z.string().min(1).max(120).optional(),
    description: z.string().max(4000).optional(),
    assigneeId: id.nullish(),
  }),
  z.object({
    kind: z.literal("move_task"),
    beforeId: z.uuid().nullish(),
    id: z.uuid(),
    stage: taskStage,
  }),
  z.object({
    kind: z.literal("edit_message"),
    roomId: z.uuid(),
    messageId: z.uuid(),
    text: z.string().trim().min(1).max(4000),
  }),
  z.object({ kind: z.literal("delete_message"), roomId: z.uuid(), messageId: z.uuid() }),
  z.object({
    kind: z.literal("save_message"),
    roomId: z.uuid(),
    messageId: z.uuid(),
    active: z.boolean(),
  }),
  z.object({
    kind: z.literal("pin_message"),
    roomId: z.uuid(),
    messageId: z.uuid(),
    active: z.boolean(),
  }),
  z.object({
    kind: z.literal("react"),
    active: z.boolean().optional(),
    roomId: z.uuid(),
    messageId: z.uuid(),
    emoji: z.string().min(1).max(32),
  }),
]);
export type TeamCommand = z.infer<typeof teamCommandSchema>;
export interface TeamBinding {
  machine: string;
  daemonId: string;
}
export const teamReceipt = z.object({ id });

export const botSetupInputSchema = z.object({
  provider: z.enum(["devin", "grok-bot"]),
  name: botName,
  appearance: z.record(z.string(), z.unknown()).nullable().optional(),
  people: people.optional(),
  everyone: z.boolean().optional(),
});
export type BotSetupInput = z.infer<typeof botSetupInputSchema>;
export const botSetupSchema = z.object({
  id,
  state: z.enum(["waiting", "joined", "manual", "connected", "expired"]),
  detail: z.string().nullable(),
  botId: id.nullable(),
});
export type BotSetup = z.infer<typeof botSetupSchema>;
