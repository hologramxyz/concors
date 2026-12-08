import { z } from "zod";
const id = z.string().min(1);
const entry = z.object({ id, name: z.string() });
export const teamHome = z.object({
  teams: z.array(entry.extend({ owner: id.nullable() })),
  invitations: z.array(entry),
  models: z.array(z.string()),
  checkoutAvailable: z.boolean(),
  micros: z.number(),
  ledger: z.array(
    z.object({
      model: z.string(),
      at: z.string(),
      status: z.string(),
      cost: z.number().nullable(),
      charged: z.number().nullable(),
    }),
  ),
});
export const teamView = z.object({
  members: z.array(entry),
  rooms: z.array(
    entry.extend({ kind: z.enum(["dm", "channel"]), people: id.array(), bots: id.array() }),
  ),
  bots: z.array(
    entry.extend({ owner: id, model: z.string(), sharedWith: id.array(), canDm: z.boolean() }),
  ),
  tasks: z.array(
    z.object({
      id,
      title: z.string(),
      botId: id.nullable(),
      description: z.string().nullable(),
      stage: z.enum(["backlog", "todo", "working", "review", "done"]),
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
});
const pr = { repository: z.string(), number: z.number().int().positive() };
export const teamOperation = z.discriminatedUnion("kind", [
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
  z.object({ kind: z.literal("merge_pr"), ...pr, sha: z.string() }),
]);
export const roomView = z.object({
  messages: z.array(
    z.object({
      id,
      userId: id.nullable(),
      botId: id.nullable(),
      text: z.string(),
      createdAt: z.string(),
    }),
  ),
  turns: z.array(z.object({ id, messageId: id, botId: id, status: z.string() })),
  actions: z.array(
    z.object({
      id,
      turnId: id,
      machine: id,
      project: id,
      status: z.string(),
      operation: teamOperation,
    }),
  ),
});
export type TeamView = z.infer<typeof teamView>;
export type TeamHome = z.infer<typeof teamHome>;
export type TeamOperation = z.infer<typeof teamOperation>;
export type TeamAction = z.infer<typeof roomView>["actions"][number];
const people = z.array(z.string().min(1).max(256)).max(64);
const bots = z.array(z.uuid()).max(16);
const label = z.string().min(1).max(80);
export const teamCommandSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("invite"), email: z.email().max(254) }),
  z.object({
    kind: z.literal("bot"),
    name: z.string().regex(/^[a-z][a-z0-9_-]{0,30}$/i),
    model: z.string().min(1).max(256),
    instructions: z.string().min(1).max(1800),
    people,
  }),
  z.object({
    kind: z.literal("configure_bot"),
    botId: z.uuid(),
    model: z.string().min(1).max(256),
  }),
  z.object({ kind: z.literal("share"), botId: z.uuid(), people }),
  z.object({ kind: z.literal("room"), type: z.enum(["dm", "channel"]), name: label, people, bots }),
  z.object({ kind: z.literal("add"), roomId: z.uuid(), people, bots }),
]);
export type TeamCommand = z.infer<typeof teamCommandSchema>;
export interface TeamBinding {
  machine: string;
  project: string;
  layout: string;
}
export const teamReceipt = z.object({ id });
