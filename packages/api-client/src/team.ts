import { z } from "zod";
const id = z.string().min(1);
const entry = z.object({ id, name: z.string() });
export const teamHome = z.object({
  teams: z.array(entry.extend({ owner: id.nullable() })),
  invitations: z.array(entry),
  models: z.array(z.string()),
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
  tasks: z.array(z.object({ id, title: z.string(), stage: z.enum(["todo", "working", "done"]) })),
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
export type TeamCommand =
  | { kind: "invite"; email: string }
  | { kind: "bot"; name: string; model: string; instructions: string; people: string[] }
  | { kind: "share"; botId: string; people: string[] }
  | { kind: "room"; type: "dm" | "channel"; name: string; people: string[]; bots: string[] }
  | { kind: "add"; roomId: string; people: string[]; bots: string[] };
export interface TeamBinding {
  machine: string;
  project: string;
  layout: string;
}
export const teamReceipt = z.object({ id });
