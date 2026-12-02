import { z } from "zod";
import { AgentModelIdSchema, AgentProviderIdSchema } from "./agents.ts";

/**
 * Bots: long-lived agents that own a job. Each one is a chat in its home workspace, with a name,
 * a picture (a letter on a colour from the terminal palette), the harness it runs with, the
 * workspaces its `concors_control` tool may reach, and how often it speaks up unasked. Its job and
 * its memory are Markdown files in its home workspace, which the person and the bot both edit.
 *
 * Supervisor is listed as a bot too (`supervisor: true`): it reaches every workspace and lives
 * outside them, in its own container, exactly as before. Clients negotiate `bots-v1`; older
 * clients never receive `bot.list`, and a bot's chat reads to them as an ordinary chat.
 */
export const BOTS_CAPABILITY = "bots-v1";
/** The terminal palette's hues, in the order new bots take them. */
export const BOT_COLORS = ["green", "cyan", "blue", "magenta", "yellow", "red"] as const;
export const BotColorSchema = z.enum(BOT_COLORS);
export type BotColor = z.infer<typeof BotColorSchema>;
/**
 * A bot's character (Dekid's drawings): a body in one of nine colours and three textures, with one
 * of five faces. Picked in New bot; a bot without one gets a character chosen from its id, so it
 * looks the same on every device (the app's `bots/character.ts`).
 */
export const BOT_LOOK_COLORS = [
  "yellow",
  "gray",
  "olive",
  "clay",
  "blue",
  "sky",
  "pink",
  "lime",
  "orange",
] as const;
export const BOT_LOOK_TEXTURES = ["soft", "smooth", "fuzzy"] as const;
export const BOT_LOOK_FACES = ["pupils", "bars", "plate", "lids", "dots"] as const;
export const BotLookSchema = z.object({
  color: z.enum(BOT_LOOK_COLORS),
  texture: z.enum(BOT_LOOK_TEXTURES),
  face: z.enum(BOT_LOOK_FACES),
});
export type BotLook = z.infer<typeof BotLookSchema>;
/** How often a bot speaks up when nobody asked: only when @'d, or a little, some, or often. */
export const BotNoiseSchema = z.enum(["mentions", "low", "medium", "high"]);
export type BotNoise = z.infer<typeof BotNoiseSchema>;
export const BOT_TEMPLATES = [
  "chief-of-staff",
  "qa-engineer",
  "seo-writer",
  "release-captain",
  "blank",
] as const;
export const BotTemplateSchema = z.enum(BOT_TEMPLATES);
export type BotTemplate = z.infer<typeof BotTemplateSchema>;
/** How many bots a machine keeps, Supervisor aside. */
export const BOT_LIMIT = 32;
/**
 * Loop limit: a bot can be woken by other bots (sending it work through `concors_control`) at
 * most this many times in the window. Wake-ups by people, schedules and webhooks do not count.
 */
export const BOT_WAKE_LIMIT = 10;
export const BOT_WAKE_WINDOW_MS = 60 * 60 * 1000;

const Id = z.string().uuid();
/** A path inside the home workspace, as the daemon chose it: `bots/<slug>.md`. */
const BotPath = z
  .string()
  .min(1)
  .max(200)
  .refine((path) => !path.startsWith("/") && !path.split("/").includes(".."), "Relative path");

/** What started one of a bot's runs: who is behind a prompt in its chat. */
export const BotRunSchema = z.object({
  id: z.string().min(1).max(200),
  at: z.string().datetime(),
  source: z.enum(["you", "mention", "schedule", "webhook", "bot"]),
  /** In plain words, for the Runs tab: "You", "Schedule: Weekly check", "Search Guy". */
  label: z.string().max(160),
  /** The chat it came from, for a mention or a bot. */
  fromSessionId: Id.optional(),
  /** Refused by the loop limit: the wake-up never reached the bot. */
  blocked: z.boolean().optional(),
});
export type BotRun = z.infer<typeof BotRunSchema>;

export const BotSchema = z.object({
  id: Id,
  name: z.string().trim().min(1).max(60),
  color: BotColorSchema,
  /** Its character, when one was picked; otherwise the app picks one from its id. */
  look: BotLookSchema.optional(),
  /** The home workspace; null only for Supervisor, which lives outside the workspaces. */
  projectId: Id.nullable(),
  provider: AgentProviderIdSchema,
  model: AgentModelIdSchema.nullable(),
  /** The workspaces `concors_control` may list, read, message, start in and steer. */
  scope: z.union([z.literal("all"), z.array(Id).max(64)]),
  noise: BotNoiseSchema,
  /** Paths inside the home workspace; empty for Supervisor. */
  instructionsPath: z.union([BotPath, z.literal("")]),
  memoryPath: z.union([BotPath, z.literal("")]),
  /** The chat it talks in: the one a pane shows, else its most recent. */
  sessionId: Id.nullable(),
  template: BotTemplateSchema.optional(),
  supervisor: z.literal(true).optional(),
  /** Access the bot asked for and the person has not answered yet. */
  access: z
    .object({
      id: Id,
      projectIds: z.array(Id).min(1).max(64),
      reason: z.string().max(300),
      requestedAt: z.string().datetime(),
    })
    .nullable(),
  /** Its latest runs, newest first, each with who started it. */
  runs: z.array(BotRunSchema).max(20),
  /**
   * In direct messages, only the owner may tag it ("Only I can tag this bot"). The machine
   * refuses anyone else's tag, whatever a client shows.
   */
  onlyOwnerTags: z.boolean().optional(),
  revision: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Bot = z.infer<typeof BotSchema>;

/** One tag, as the control plane hands it to the machine. */
export const BotTagOperationSchema = z.object({
  kind: z.literal("answer-tag"),
  tagId: Id,
  botId: Id,
  conversationId: Id,
  conversationName: z.string().max(200),
  /** The message that tagged the bot. */
  text: z.string().max(16000),
  /** A person, or another bot whose answer tagged this one (which the loop limit counts). */
  by: z.object({ kind: z.enum(["person", "bot"]), name: z.string().max(120) }),
  /** Earlier messages, oldest first. */
  context: z.array(z.object({ author: z.string().max(120), body: z.string().max(4000) })).max(40),
  members: z
    .array(z.object({ kind: z.enum(["person", "bot"]), name: z.string().max(120) }))
    .max(64),
});
export type BotTagOperation = z.infer<typeof BotTagOperationSchema>;
/** How a tag ended: the bot's answer, its refusal ("Only Tong can tag me."), or a failure. */
export const BotTagAnswerSchema = z.object({
  status: z.enum(["answered", "refused", "failed"]),
  text: z.string().max(32000),
});
export type BotTagAnswer = z.infer<typeof BotTagAnswerSchema>;

export const BotOperationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("list") }),
  z.object({
    kind: z.literal("create"),
    name: z.string().trim().min(1).max(60),
    /** "What should it own?", in the person's words; it becomes the bot's first message. */
    job: z.string().trim().max(4000),
    template: BotTemplateSchema.optional(),
    projectId: Id,
    provider: AgentProviderIdSchema,
    model: AgentModelIdSchema.nullable(),
    look: BotLookSchema.optional(),
  }),
  z.object({
    kind: z.literal("update"),
    botId: Id,
    expectedRevision: z.number().int().nonnegative(),
    name: z.string().trim().min(1).max(60).optional(),
    noise: BotNoiseSchema.optional(),
    /** Only the person sets scope; a bot can only ask for it. */
    scope: z.array(Id).max(64).optional(),
    onlyOwnerTags: z.boolean().optional(),
  }),
  /** The person's answer to an access request: allow it (maybe changed), or decline it. */
  z.object({
    kind: z.literal("access"),
    botId: Id,
    accessId: Id,
    decision: z.enum(["allow", "decline"]),
    projectIds: z.array(Id).max(64).optional(),
  }),
  /**
   * Someone tagged the bot in a direct message (docs/direct-messages.md). Only the machine's own
   * gateway sends this, on a connection carrying the identity of the person who tagged, and the
   * answer comes back in the result once the bot's turn ends.
   */
  BotTagOperationSchema,
  /** Forgets the bot; its chat, files and schedules stay as they are. */
  z.object({
    kind: z.literal("delete"),
    botId: Id,
    expectedRevision: z.number().int().nonnegative(),
  }),
]);
export type BotOperation = z.infer<typeof BotOperationSchema>;
export const BotRequestSchema = z.object({
  type: z.literal("bot.request"),
  requestId: Id,
  operation: BotOperationSchema,
});
export type BotRequest = z.infer<typeof BotRequestSchema>;
export const BotListSchema = z.object({
  type: z.literal("bot.list"),
  bots: z.array(BotSchema).max(BOT_LIMIT + 1),
});
export const BotResultSchema = z.object({
  type: z.literal("bot.result"),
  requestId: Id,
  outcome: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("ok"),
      bots: z.array(BotSchema).max(BOT_LIMIT + 1),
      bot: BotSchema.optional(),
      /** For `answer-tag`: what to post in the conversation. */
      answer: BotTagAnswerSchema.optional(),
    }),
    z.object({ status: z.literal("error"), message: z.string() }),
  ]),
});
export type BotResult = z.infer<typeof BotResultSchema>;

/** A file-safe name for a bot's job and memory files. */
export function botSlug(name: string): string {
  return (
    name
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/g, "") || "bot"
  );
}

/** Whether the bot's `concors_control` may reach this workspace. */
export function botReaches(bot: Pick<Bot, "scope">, projectId: string): boolean {
  return bot.scope === "all" || bot.scope.includes(projectId);
}
