import { z } from "zod";

// Side channel for clients that negotiate sharing. Legacy room cards stay unchanged.
const id = z.string().min(1);
const chatTurn = z.object({ role: z.enum(["user", "assistant"]), text: z.string() });
const activity = z.strictObject({
  after: z.number().int().min(0).max(10000),
  kind: z.enum(["shell", "read", "edit", "files", "search", "mcp", "sub_agent", "tool"]),
  status: z.enum(["running", "completed", "interrupted", "failed"]),
  program: z
    .enum([
      "git",
      "pnpm",
      "npm",
      "yarn",
      "cargo",
      "go",
      "python",
      "python3",
      "node",
      "rg",
      "ls",
      "cat",
      "sed",
      "find",
      "curl",
      "make",
      "docker",
      "bun",
      "npx",
      "pytest",
      "tsc",
      "eslint",
      "vitest",
    ])
    .optional(),
  exitCode: z.number().int().nullable().optional(),
  fileCount: z.number().int().min(0).max(100).optional(),
});
export const chatSnapshot = z.object({
  activity: activity.array().max(10000).optional(),
  status: id,
  revision: z.number().int().nonnegative(),
  turns: chatTurn.array(),
});
export const shareAccess = z.enum(["read", "steer"]);
export type ShareAccess = z.infer<typeof shareAccess>;
// Who a chat was given to. Older servers only share with channels and leave both out.
const shareTo = z.object({ kind: z.enum(["channel", "person", "bot"]), id });
export type ShareTo = z.infer<typeof shareTo>;
const steerMessage = z.object({ id, userId: id, text: z.string() });
export type SteerMessage = z.infer<typeof steerMessage>;
export const snapshotReceipt = z.object({ id, steer: steerMessage.array().optional() });
export const chatShare = z.object({
  id,
  teamId: id,
  roomId: id,
  messageId: id,
  hostId: id,
  title: id,
  projectName: id,
  threadId: id.nullable(),
  actionId: id.nullable(),
  repository: id.nullable(),
  provider: id.nullable(),
  createdAt: id,
  status: id,
  saved: z.boolean(),
  revoked: z.boolean(),
  access: shareAccess.default("read"),
  to: shareTo.optional(),
  machineId: id.optional(),
  projectId: id.optional(),
  sessionId: id.optional(),
});
const artifact = z.object({
  id,
  shareId: id,
  roomId: id,
  threadId: id.nullable(),
  creatorId: id,
  actionId: id.nullable(),
  audience: z.enum(["channel", "private"]),
  title: id,
  body: z.string().nullable(),
  url: z.string().nullable(),
  createdAt: id,
});
export const shareIndex = z.object({ shares: chatShare.array(), artifacts: artifact.array() });
export type ChatShare = z.infer<typeof chatShare>;
export type ChatTurn = z.infer<typeof chatTurn>;
export type ChatSnapshot = z.infer<typeof chatSnapshot>;
export type ShareArtifact = z.infer<typeof artifact>;
export interface StartChatShare {
  id: string;
  /** A channel. A person or a bot is named instead, and gets the chat in their private chat. */
  roomId?: string;
  userId?: string;
  botId?: string;
  access?: ShareAccess;
  machineId: string;
  projectId: string;
  sessionId: string;
  title: string;
  projectName: string;
  repository?: string;
  provider?: string;
  note?: string;
  threadId?: string;
  actionId?: string;
}

export const hostShares = z.object({
  shares: z.array(
    chatShare.pick({ id: true, teamId: true, roomId: true }).extend({
      machineId: id,
      sessionId: id,
      teamName: id,
      channelName: z.string(),
      access: shareAccess.default("read"),
      to: shareTo.optional(),
    }),
  ),
});
export type HostShare = z.infer<typeof hostShares>["shares"][number];
