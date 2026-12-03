import { SupervisorSharingSchema } from "./supervisor.ts";
import { PersonSchema } from "./access.ts";
import {
  FileOverlapSchema,
  MAX_FILE_OVERLAPS,
  SessionChangesSummarySchema,
} from "./session-changes.ts";
import { AgentAccountActionSchema, AgentAccountSchema } from "./agent-accounts.ts";
import { z } from "zod";
import { AgentPlanUsageSchema } from "./agent-usage.ts";
import { AgentControlsSchema, AgentFeatureValueSchema } from "./agent-controls.ts";
import { ProviderIdSchema, ProviderEngineSchema, ProviderVersionSchema } from "./providers.ts";
import { providerPresets } from "./provider-presets.ts";
import { NativeSessionSchema } from "./native-sessions.ts";
import { MAX_PREVIEW_BYTES } from "./files.ts";
import {
  AgentUploadSchema,
  LEGACY_MESSAGE_ATTACHMENTS,
  MAX_MESSAGE_ATTACHMENTS,
} from "./uploads.ts";
export { NativeSessionSchema, type NativeSession } from "./native-sessions.ts";
const Id = z.string().uuid();
export const MAX_AGENT_MODELS = 4096;
export const AgentModelIdSchema = z.string().min(1).max(1024);
export const builtinAgentProviders = [
  "codex",
  "claude",
  "opencode",
  "pi",
  "copilot",
  "omp",
] as const;
export const AgentProviderIdSchema = ProviderIdSchema;
export type AgentProviderId = z.infer<typeof AgentProviderIdSchema>;
export const agentProviderNames: Record<string, string> = Object.fromEntries(
  providerPresets.map((p) => [p.id, p.label]),
);
export const agentProviderName = (id: string): string => agentProviderNames[id] ?? id;
/** What a chat is called until its first message gives it a title. */
export const UNTITLED_CHAT_NAME = "New chat";
/** Whether a chat still has the name it started with. Older chats started with their provider's. */
export function isUntitledChat(chat: {
  name: string;
  provider: string;
  providerLabel?: string | undefined;
}): boolean {
  return (
    chat.name === UNTITLED_CHAT_NAME ||
    chat.name === (chat.providerLabel ?? agentProviderName(chat.provider))
  );
}
/**
 * Whether a chat has a name someone chose: its pane's or its tab's. Without one it goes by an
 * automatic name, its first message (or "New chat" before it has one).
 */
export function hasChosenChatName(chat: {
  paneName?: string | undefined;
  tabName?: string | undefined;
}): boolean {
  return !!(chat.paneName?.trim() || chat.tabName?.trim());
}
export const AgentModelSchema = z.object({
  id: AgentModelIdSchema,
  label: z.string(),
  resolvedModel: AgentModelIdSchema.optional(),
  isDefault: z.boolean().optional(),
  description: z.string().optional(),
  efforts: z.array(z.string()),
  defaultEffort: z.string().nullable(),
  supportsImages: z.boolean().optional(),
  contextWindow: z.number().positive().optional(),
  serviceTiers: z
    .array(z.object({ id: z.string(), label: z.string(), description: z.string() }))
    .max(20)
    .optional(),
});
export const AgentProviderCatalogSchema = z.object({
  id: AgentProviderIdSchema,
  revision: z.string().max(100).optional(),
  models: z.array(AgentModelSchema).max(MAX_AGENT_MODELS),
  label: z.string().optional(),
  loaded: z.boolean().optional(),
  error: z.string().optional(),
  /** False for a provider offered before its CLI is on the machine; choosing it offers the install. */
  installed: z.boolean().optional(),
  /** New models often need a newer CLI, so the picker surfaces pending updates. */
  version: ProviderVersionSchema.optional(),
});
export type AgentProviderCatalog = z.infer<typeof AgentProviderCatalogSchema>;
export const AgentQuestionSchema = z.object({
  id: z.string(),
  header: z.string(),
  question: z.string(),
  isSecret: z.boolean().default(false),
  required: z.boolean().optional(),
  multiline: z.boolean().optional(),
  placeholder: z.string().max(1000).optional(),
  defaultValue: z.string().max(16000).optional(),
  multiSelect: z.boolean().optional(),
  allowOther: z.boolean().optional(),
  options: z
    .array(z.object({ label: z.string(), description: z.string() }))
    .nullable()
    .default(null),
});
export type AgentQuestion = z.infer<typeof AgentQuestionSchema>;
export const AgentPendingSchema = z.object({
  id: Id,
  turnId: z.string(),
  asynchronous: z.boolean().optional(),
  sourceItemId: z.string().max(4096).optional(),
  kind: z.enum(["approval", "questions", "elicitation"]),
  title: z.string(),
  approvalKind: z.enum(["tool", "plan", "mode"]).optional(),
  /**
   * Set on an approval only an Admin (or the machine's owner) may answer: running a shell command,
   * or reading or changing a secret file (`isSecretPath`). Steer answers everything else.
   */
  adminOnly: z.enum(["command", "secret"]).optional(),
  plan: z.string().max(16000).optional(),
  actions: z
    .array(
      z.object({
        id: z.string().min(1).max(512),
        label: z.string().min(1).max(100),
        decision: z.enum(["accept", "decline", "cancel"]),
      }),
    )
    .max(32)
    .optional(),
  elicitation: z
    .object({ schema: z.record(z.string(), z.unknown()), url: z.string().url().optional() })
    .optional(),
  decisionLabels: z
    .object({
      accept: z.string().max(100).optional(),
      decline: z.string().max(100).optional(),
      cancel: z.string().max(100).optional(),
    })
    .optional(),
  summary: z.string().default(""),
  detail: z.string(),
  decisions: z.array(z.enum(["accept", "decline", "cancel"])),
  questions: z.array(AgentQuestionSchema).max(32),
});
export type AgentPending = z.infer<typeof AgentPendingSchema>;
export const AgentSettingsSchema = z.object({
  model: AgentModelIdSchema.nullable().default(null),
  effort: z.string().min(1).max(100).nullable().default(null),
  mode: z.enum(["default", "auto-review", "full-access"]).default("default"),
  planMode: z.boolean().optional(),
  serviceTier: z.string().max(100).nullable().optional(),
  nativeMode: z.string().min(1).max(512).nullable().optional(),
  features: z.record(z.string().max(128), AgentFeatureValueSchema).optional(),
});
export type AgentSettings = z.infer<typeof AgentSettingsSchema>;
/** Images an agent can show in one reply. */
export const MAX_MESSAGE_IMAGES = 8;
/** A file sent inline in a message, as clients did before uploads: at most 1 MB, three a message. */
export const AgentAttachmentSchema = z.object({
  name: z.string().min(1).max(200),
  mime: z.string().max(100),
  data: z
    .string()
    .max(1400000)
    .regex(/^[A-Za-z0-9+/]*={0,2}$/),
});
export type AgentAttachment = z.infer<typeof AgentAttachmentSchema>;
/** Opening an uploaded attachment sends it whole, so only files up to a preview's size open. */
export const MAX_ATTACHMENT_READ_BYTES = MAX_PREVIEW_BYTES;
/** An attachment read back too large for `AgentAttachmentSchema`, which older clients still parse. */
export const AgentFileSchema = AgentAttachmentSchema.extend({
  data: z
    .string()
    .max(Math.ceil(MAX_ATTACHMENT_READ_BYTES / 3) * 4)
    .regex(/^[A-Za-z0-9+/]*={0,2}$/),
});
export type AgentFile = z.infer<typeof AgentFileSchema>;
/**
 * What a sent message carries: files inline (older clients) and files uploaded ahead. Both are
 * optional; together they stay under the sanity bound.
 */
const messageFiles = {
  attachments: z.array(AgentAttachmentSchema).max(LEGACY_MESSAGE_ATTACHMENTS).optional(),
  uploads: z.array(AgentUploadSchema).max(MAX_MESSAGE_ATTACHMENTS).optional(),
};
const hasContent = (v: {
  text: string;
  attachments?: unknown[] | undefined;
  uploads?: unknown[] | undefined;
}) => v.text.length > 0 || !!v.attachments?.length || !!v.uploads?.length;
const withinBound = (v: { attachments?: unknown[] | undefined; uploads?: unknown[] | undefined }) =>
  (v.attachments?.length ?? 0) + (v.uploads?.length ?? 0) <= MAX_MESSAGE_ATTACHMENTS;
const tooMany = `Attach up to ${MAX_MESSAGE_ATTACHMENTS} files per message`;
/** The latest steps a sub-agent row keeps; its full conversation stays with the CLI. */
export const SUB_AGENT_STEPS = 40;
/** How many running sub-agents one read of a conversation reports; the newest are kept. */
export const MAX_LIVE_SUB_AGENTS = 16;
export const AgentActivityStepSchema = z.object({
  id: z.string().max(200),
  /** The tool it ran, as the CLI names it. */
  title: z.string().max(100),
  /** What it ran on: a file, a command, a search. */
  text: z.string().max(300),
  status: z.enum(["running", "completed", "failed"]),
  /** Which of several sub-agents one tool call started took the step. */
  childId: z.string().max(200).optional(),
});
export type AgentActivityStep = z.infer<typeof AgentActivityStepSchema>;
const AgentPresentationSchema = z.object({
  type: z.enum(["shell", "files", "mcp", "search", "sub_agent", "plan", "thinking"]),
  command: z.string().max(16000).optional(),
  cwd: z.string().optional(),
  output: z.string().max(16000).optional(),
  input: z.string().max(16000).optional(),
  exitCode: z.number().nullable().optional(),
  fileOperation: z.enum(["read", "edit"]).optional(),
  files: z
    .array(z.object({ path: z.string(), diff: z.string().max(16000) }))
    .max(100)
    .optional(),
  steps: z
    .array(
      z.object({
        step: z.string(),
        status: z.string(),
        id: z.string().optional(),
        activeForm: z.string().optional(),
      }),
    )
    .max(100)
    .optional(),
  children: z
    .array(z.object({ id: z.string(), status: z.string(), message: z.string().nullable() }))
    .max(100)
    .optional(),
  /** A sub-agent's kind as its CLI names it, such as Claude Code's "Explore". */
  agentType: z.string().max(100).optional(),
  /** What a sub-agent has done so far, oldest first; only the latest steps are kept. */
  activity: z.array(AgentActivityStepSchema).max(SUB_AGENT_STEPS).optional(),
  /**
   * A sub-agent left working in the background: its call returned at once, so it outlives the
   * turn that started it and its row stays live until the CLI says it finished.
   */
  background: z.boolean().optional(),
});
export type AgentPresentation = z.infer<typeof AgentPresentationSchema>;
export const AgentInfoSchema = z.object({
  supervisor: z.literal(true).optional(),
  supervisorSharing: SupervisorSharingSchema.nullable().optional(),
  /**
   * The bot this chat belongs to (see `bots.ts`). Older daemons drop it, and the chat goes back to
   * being an ordinary one, without the bot's tools.
   */
  botId: Id.optional(),
  id: Id,
  projectId: Id,
  // Provider-specific conversations that can be restored in the same pane.
  providerGroupId: Id.optional(),
  provider: AgentProviderIdSchema,
  engine: ProviderEngineSchema.optional(),
  providerLabel: z.string().max(100).optional(),
  name: z.string(),
  // The custom names of its pane, and of its tab when alone in it, so a closed chat reopens as it was.
  paneName: z.string().max(120).optional(),
  tabName: z.string().max(120).optional(),
  directory: z.string(),
  model: z.string().nullable(),
  settings: AgentSettingsSchema.optional(),
  supportsPlan: z.boolean().optional(),
  controls: AgentControlsSchema.optional(),
  models: z.array(AgentModelSchema).max(MAX_AGENT_MODELS).optional(),
  queue: z
    .array(
      z.object({
        id: Id,
        text: z.string().max(16000),
        attachments: z
          .array(z.object({ name: z.string(), mime: z.string() }))
          .max(MAX_MESSAGE_ATTACHMENTS),
        queuedAt: z.string().datetime(),
        /** Who queued it; it runs on their AI login when it is delivered. */
        by: PersonSchema.optional(),
      }),
    )
    .max(20)
    .optional(),
  queuePaused: z.boolean().optional(),
  historyRevision: z.number().int().nonnegative().optional(),
  context: z
    .object({
      used: z.number().nonnegative(),
      limit: z.number().positive().nullable(),
      total: z.number().nonnegative().nullable(),
    })
    .nullable()
    .optional(),
  threadId: z.string().nullable(),
  // An explicitly selected native session must never fall back to a new empty thread.
  nativeImport: z.boolean().optional(),
  turnId: z.string().nullable(),
  status: z.enum(["idle", "starting", "working", "needs_input", "done", "failed", "interrupted"]),
  /** Kept at the top of its workspace, and never removed to make room for a new chat. */
  pinned: z.boolean().optional(),
  /** Who started the chat. Absent for chats from before sharing, which are the owner's. */
  createdBy: PersonSchema.optional(),
  /** "Only me": hidden from everyone but `createdBy`, even inside a shared workspace. */
  onlyMe: z.literal(true).optional(),
  /**
   * A bot's chat for one direct message conversation, where it answers tags
   * (docs/direct-messages.md). Kept apart from the bot's own chat, so it never carries what the
   * owner discussed there. Older clients drop it.
   */
  dmThread: z.object({ conversationId: Id, conversationName: z.string().max(200) }).optional(),
  /**
   * Whose AI login the chat's CLI runs on: the person who sent its latest prompt, when that is not
   * the machine's owner (absent: the machine's own login). Nobody's prompt runs on someone else's.
   */
  runAs: PersonSchema.optional(),
  /**
   * Sub-agents the chat left working in the background. They outlive the turn that started them,
   * so a chat can be done, and free to take a message, while some still run.
   */
  backgroundAgents: z.number().int().min(0).optional(),
  error: z.string().nullable(),
  /**
   * The account behind the chat reached a plan limit during its last turn, so the chat can offer
   * the machine's other subscriptions. It describes the account in use, so a new turn or an
   * account switch clears it. `resetsAt` is ISO 8601 when the provider says.
   */
  limit: z
    .object({ resetsAt: z.string().max(40).nullable() })
    .nullable()
    .optional(),
  startedAt: z.string().datetime(),
  turnStartedAt: z.string().datetime().nullable(),
  updatedAt: z.string().datetime(),
  revision: z.number().int().nonnegative(),
  pending: z.array(AgentPendingSchema).max(16),
  attention: z
    .object({
      id: Id,
      kind: z.enum(["done", "needs_input"]),
      createdAt: z.string().datetime(),
      seen: z.boolean(),
    })
    .nullable()
    .default(null),
  /**
   * The files this session changed and has not committed (session-changes.ts); absent when none.
   * Older clients drop it.
   */
  changes: SessionChangesSummarySchema.optional(),
  /** Files another session in the same checkout is also changing; absent when none. */
  fileOverlaps: z.array(FileOverlapSchema).max(MAX_FILE_OVERLAPS).optional(),
});
export type AgentInfo = z.infer<typeof AgentInfoSchema>;
export const AgentOriginSchema = z.object({ supervisorId: Id, deliveryId: Id });
/** Who started a prompt in a bot's chat, in plain words, for its label and its Runs tab. */
export const AgentStartedBySchema = z.object({
  kind: z.enum(["you", "mention", "schedule", "webhook", "bot"]),
  label: z.string().max(160),
});
export const AgentItemSchema = z.object({
  startedBy: AgentStartedBySchema.optional(),
  /** The person who wrote a prompt, or answered an approval or question. */
  by: PersonSchema.optional(),
  trigger: z.object({ triggerId: Id, eventId: Id, source: z.string().max(40) }).optional(),
  origin: AgentOriginSchema.optional(),
  id: z.string(),
  sessionId: Id,
  turnId: z.string(),
  position: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative().default(0),
  kind: z.enum(["user", "assistant", "tool", "plan", "system"]),
  title: z.string(),
  text: z.string(),
  detail: z.string(),
  presentation: AgentPresentationSchema.optional(),
  attachments: z
    .array(
      z.object({
        name: z.string().max(200),
        mime: z.string().max(100),
        /** For an image the agent showed, the destination written in its Markdown. */
        source: z.string().max(4096).optional(),
      }),
    )
    .max(MAX_MESSAGE_ATTACHMENTS)
    .optional(),
  status: z.enum(["running", "completed", "failed", "interrupted"]),
  createdAt: z.string().datetime(),
});
export type AgentItem = z.infer<typeof AgentItemSchema>;
export const AgentConversationSchema = z.object({
  agent: AgentInfoSchema,
  items: z.array(AgentItemSchema).max(80),
  hasMore: z.boolean(),
  // Optional for compatibility with daemons that only support backward paging.
  hasNewer: z.boolean().optional(),
  /**
   * The sub-agents still running, wherever they sit in the history: one that started long ago is
   * outside the page in `items`, yet the chat keeps showing it. Absent from older daemons.
   */
  liveSubAgents: z.array(AgentItemSchema).max(MAX_LIVE_SUB_AGENTS).optional(),
});
export type AgentConversation = z.infer<typeof AgentConversationSchema>;
export const AgentMessageIndexSchema = z.object({
  messages: z
    .array(
      z.object({
        id: z.string(),
        position: z.number().int().nonnegative(),
        preview: z.string().max(240),
      }),
    )
    .max(200),
  hasMore: z.boolean(),
});
export type AgentMessageIndex = z.infer<typeof AgentMessageIndexSchema>;
export const AgentOperationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("open-session"),
    sessionId: Id,
  }),
  z.object({
    kind: z.literal("resume-session"),
    sessionId: Id,
    provider: AgentProviderIdSchema,
    nativeSessionId: z.string().min(1).max(4096),
    expectedRevision: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal("read-attachment"),
    sessionId: Id,
    itemId: z.string().max(4096),
    index: z
      .number()
      .int()
      .min(0)
      .max(MAX_MESSAGE_ATTACHMENTS - 1),
  }),
  z.object({
    kind: z.literal("implement-plan"),
    sessionId: Id,
    itemId: z.string().min(1).max(4096),
    expectedRevision: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal("child-history"),
    sessionId: Id,
    itemId: z.string().min(1).max(4096),
    childId: z.string().min(1).max(4096),
  }),
  z.object({ kind: z.literal("mcp-status"), sessionId: Id }),
  /**
   * Signing in to an MCP server: `start` returns the page to sign in on; `callback` hands over the
   * address the browser ended on, for a server that returns to the machine itself (which a browser
   * elsewhere cannot reach); `check` reconnects the server to pick up a sign-in made on that page.
   */
  z.object({
    kind: z.literal("mcp-auth"),
    sessionId: Id,
    server: z.string().min(1).max(256),
    action: z.enum(["start", "callback", "check"]),
    callbackUrl: z.string().url().max(8192).optional(),
  }),
  z.object({ kind: z.literal("sessions-list"), sessionId: Id }),
  z.object({
    kind: z.literal("import-session"),
    sessionId: Id,
    nativeSessionId: z.string().min(1).max(4096),
    expectedRevision: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal("fork-session"),
    sessionId: Id,
    /** Keep the chat up to the end of this turn; omitted keeps all of it. */
    turnId: z.string().min(1).max(4096).optional(),
    expectedRevision: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal("rewind"),
    sessionId: Id,
    turnId: z.string().min(1),
    mode: z.enum(["conversation", "files", "both"]),
    expectedRevision: z.number().int().nonnegative(),
  }),
  z
    .object({
      kind: z.literal("steer"),
      origin: AgentOriginSchema.optional(),
      sessionId: Id,
      turnId: z.string().min(1),
      text: z.string().trim().max(16000),
      ...messageFiles,
    })
    .refine(hasContent, "Add a message or attachment")
    .refine(withinBound, tooMany),
  z
    .object({
      kind: z.literal("queue-add"),
      origin: AgentOriginSchema.optional(),
      sessionId: Id,
      text: z.string().trim().max(16000),
      ...messageFiles,
    })
    .refine(hasContent, "Add a message or attachment")
    .refine(withinBound, tooMany),
  z.object({ kind: z.literal("queue-remove"), sessionId: Id, id: Id }),
  /** Moves a queued follow-up into the running turn instead of waiting for it to end. */
  z.object({
    kind: z.literal("queue-steer"),
    sessionId: Id,
    id: Id,
    turnId: z.string().min(1),
  }),
  z.object({ kind: z.literal("queue-pause"), sessionId: Id, paused: z.boolean() }),
  z.object({
    kind: z.literal("provider-catalog"),
    sessionId: Id,
    provider: AgentProviderIdSchema.optional(),
  }),
  z.object({ kind: z.literal("account"), sessionId: Id, action: AgentAccountActionSchema }),
  /** What is left of the plan behind this session's provider. */
  z.object({ kind: z.literal("usage"), sessionId: Id }),
  z.object({
    kind: z.literal("switch-provider"),
    sessionId: Id,
    provider: AgentProviderIdSchema,
    model: AgentModelIdSchema.nullable(),
    expectedRevision: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal("start"),
    provider: AgentProviderIdSchema.optional(),
    epoch: Id,
    projectId: Id,
    tabId: Id,
    paneId: Id,
    expectedVersion: z.number().int().nonnegative(),
    model: AgentModelIdSchema.optional(),
  }),
  z
    .object({
      kind: z.literal("read"),
      sessionId: Id,
      before: z.number().int().nonnegative().optional(),
      after: z.number().int().nonnegative().optional(),
    })
    .refine((read) => read.before === undefined || read.after === undefined, {
      message: "Read history in one direction at a time",
    }),
  z.object({
    kind: z.literal("list-messages"),
    sessionId: Id,
    before: z.number().int().positive().optional(),
  }),
  z.object({ kind: z.literal("seen"), sessionId: Id, attentionId: Id }),
  z.object({ kind: z.literal("pin"), sessionId: Id, pinned: z.boolean() }),
  /** "Only me": only the chat's creator may change it. Needs `TEAM_ACCESS_CAPABILITY`. */
  z.object({ kind: z.literal("privacy"), sessionId: Id, onlyMe: z.boolean() }),
  /** Lists a chat that no pane shows under another workspace. It keeps running in its own folder. */
  z.object({ kind: z.literal("move"), sessionId: Id, projectId: Id }),
  /** Deletes a chat that no pane shows, with its messages, images and attachments. */
  z.object({ kind: z.literal("delete"), sessionId: Id }),
  z.object({
    kind: z.literal("configure"),
    sessionId: Id,
    settings: AgentSettingsSchema,
    expectedRevision: z.number().int().nonnegative(),
  }),
  z.object({ kind: z.literal("refresh-models"), sessionId: Id }),
  z.object({
    kind: z.literal("command"),
    sessionId: Id,
    name: z.string().min(1).max(128),
    args: z.string().max(16000).default(""),
  }),
  z
    .object({
      kind: z.literal("send"),
      origin: AgentOriginSchema.optional(),
      sessionId: Id,
      text: z.string().trim().max(16000),
      ...messageFiles,
    })
    .refine(hasContent, "Add a message or attachment")
    .refine(withinBound, tooMany),
  z.object({ kind: z.literal("interrupt"), sessionId: Id, turnId: z.string().min(1) }),
  z.object({
    kind: z.literal("respond"),
    sessionId: Id,
    pendingId: Id,
    actionId: z.string().min(1).max(512).optional(),
    decision: z.enum(["accept", "decline", "cancel"]).optional(),
    answers: z.record(z.string(), z.array(z.string().max(16000)).max(128)).optional(),
  }),
]);
export type AgentOperation = z.infer<typeof AgentOperationSchema>;
export const AgentRequestSchema = z.object({
  type: z.literal("agent.request"),
  requestId: Id,
  operation: AgentOperationSchema,
  sharing: SupervisorSharingSchema.optional(),
});
export type AgentRequest = z.infer<typeof AgentRequestSchema>;
export const AgentResultSchema = z.object({
  type: z.literal("agent.result"),
  requestId: Id,
  outcome: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("ok"),
      conversation: AgentConversationSchema,
      providers: z.array(AgentProviderCatalogSchema).max(128).optional(),
      sessions: z.array(NativeSessionSchema).max(100).optional(),
      childItems: z.array(AgentItemSchema).max(80).optional(),
      servers: z
        .array(z.object({ name: z.string(), status: z.string() }))
        .max(100)
        .optional(),
      /**
       * Where to sign in to an MCP server, and whether the page returns to the machine itself, in
       * which case a browser on another computer lands on an address to paste back.
       */
      mcpSignIn: z.object({ url: z.string().url(), callback: z.boolean() }).optional(),
      account: AgentAccountSchema.optional(),
      attachment: AgentAttachmentSchema.optional(),
      /** An uploaded attachment too large for `attachment`; older clients ignore it. */
      file: AgentFileSchema.optional(),
      messageIndex: AgentMessageIndexSchema.optional(),
      usage: AgentPlanUsageSchema.optional(),
    }),
    z.object({ status: z.literal("error"), message: z.string() }),
  ]),
});
export type AgentResult = z.infer<typeof AgentResultSchema>;
/** The most chats a machine keeps; a new one past it removes the oldest closed, unpinned ones. */
export const AGENT_SESSION_LIMIT = 128;
/** From this many saved chats, clients suggest reviewing the closed ones. */
export const AGENT_SESSION_WARNING = 110;
/** The daemon accepts `pin` and `delete`, and skips pinned chats when it makes room. */
export const AGENT_PIN_DELETE_CAPABILITY = "agent-pin-delete";
export const RetiredAgentSchema = z.object({
  id: Id,
  projectId: Id,
  name: z.string().max(200),
  /** Who could see the chat, as on `AgentInfo`, so only they are told it was removed. */
  createdBy: PersonSchema.optional(),
  onlyMe: z.literal(true).optional(),
  botId: Id.optional(),
  supervisor: z.literal(true).optional(),
});
export type RetiredAgent = z.infer<typeof RetiredAgentSchema>;
export const AgentEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("agent.list"),
    agents: z.array(AgentInfoSchema).max(AGENT_SESSION_LIMIT),
    /** Old closed chats just removed to make room for a new one. */
    retired: z.array(RetiredAgentSchema).max(AGENT_SESSION_LIMIT).optional(),
  }),
  z.object({ type: z.literal("agent.state"), agent: AgentInfoSchema }),
  z.object({ type: z.literal("agent.item"), item: AgentItemSchema }),
]);
export type AgentEvent = z.infer<typeof AgentEventSchema>;
