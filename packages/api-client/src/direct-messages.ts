import { z } from "zod";

/*
 * Direct messages on the control plane (concors-server `modules/direct-messages`): conversations
 * between people of a team and the bots they add, outside any workspace. Only members can read a
 * conversation; the server answers anyone else as if it did not exist. See the app's
 * docs/direct-messages.md.
 */

export const DmCardStatusSchema = z.enum(["working", "needs_you", "done"]);

export const DmMemberSchema = z.object({
  id: z.string(),
  kind: z.enum(["person", "bot"]),
  /** The person, or a bot's owner. */
  userId: z.string(),
  name: z.string(),
  image: z.string().nullable(),
  machineId: z.string().optional(),
  botId: z.string().optional(),
  color: z.string().nullish(),
  ownerName: z.string().optional(),
});
export type DmMember = z.infer<typeof DmMemberSchema>;

export const DmConversationSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  title: z.string().nullable(),
  /** The title, or the other members' names. */
  name: z.string(),
  createdByUserId: z.string().nullable(),
  members: z.array(DmMemberSchema),
  lastMessage: z
    .object({ seq: z.number(), authorName: z.string(), body: z.string(), createdAt: z.string() })
    .nullable(),
  unread: z.number(),
  lastReadSeq: z.number(),
  version: z.number(),
  createdAt: z.string(),
});
export type DmConversation = z.infer<typeof DmConversationSchema>;

/** A chat shown live in a message: what it is and how far it got, or only that it is private. */
export const DmCardSchema = z.discriminatedUnion("access", [
  z.object({
    id: z.string(),
    access: z.literal("open"),
    machineId: z.string(),
    projectId: z.string(),
    sessionId: z.string(),
    name: z.string(),
    status: DmCardStatusSchema,
    filesChanged: z.number(),
    updatedAt: z.string(),
  }),
  z.object({ id: z.string(), access: z.literal("private") }),
]);
export type DmCard = z.infer<typeof DmCardSchema>;

/** One emoji on a message: how many, who, and whether the reader is among them. */
export const DmReactionSchema = z.object({
  emoji: z.string(),
  count: z.number(),
  people: z.array(z.object({ userId: z.string(), name: z.string() })),
  mine: z.boolean(),
});
export type DmReaction = z.infer<typeof DmReactionSchema>;

export const DmMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  seq: z.number(),
  /** In a channel's thread: the message it replies to. Older control planes leave these out. */
  threadId: z.string().nullable().default(null),
  replyCount: z.number().default(0),
  lastReplyAt: z.string().nullable().default(null),
  replyAuthors: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("person"), name: z.string(), image: z.string().nullable() }),
        z.object({ kind: z.literal("bot"), name: z.string(), color: z.string().nullable() }),
      ]),
    )
    .default([]),
  reactions: z.array(DmReactionSchema).default([]),
  author: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("person"),
      userId: z.string().nullable(),
      name: z.string(),
      image: z.string().nullable(),
    }),
    z.object({
      kind: z.literal("bot"),
      memberId: z.string().nullable(),
      name: z.string(),
      color: z.string().nullable(),
    }),
    z.object({ kind: z.literal("system") }),
  ]),
  body: z.string(),
  mentions: z.array(z.string()),
  cards: z.array(DmCardSchema),
  /** Bots this message tagged: pending, delivered (answering), answered, refused or failed. */
  tags: z.array(z.object({ memberId: z.string(), status: z.string() })),
  createdAt: z.string(),
});
export type DmMessage = z.infer<typeof DmMessageSchema>;

export const DmConversationListSchema = z.object({
  conversations: z.array(DmConversationSchema),
  removed: z.array(z.string()),
  cursor: z.number(),
});
export type DmConversationList = z.infer<typeof DmConversationListSchema>;
export const DmConversationResponseSchema = z.object({ conversation: DmConversationSchema });
export const DmMessageListSchema = z.object({
  messages: z.array(DmMessageSchema),
  hasMore: z.boolean(),
});
export type DmMessageList = z.infer<typeof DmMessageListSchema>;
export const DmMessageResponseSchema = z.object({ message: DmMessageSchema });

/** A bot of one's own, by the machine it runs on. */
export interface DmBotRef {
  machineId: string;
  botId: string;
  name: string;
  color?: string | null;
}

/** One of one's chats, posted as a live card. */
export interface DmCardInput {
  machineId: string;
  projectId: string;
  sessionId: string;
  name: string;
  status: z.infer<typeof DmCardStatusSchema>;
  filesChanged: number;
  /** One's own Only me chat: the card is one's own alone from the start. */
  onlyMe?: boolean;
}

// --- channels -----------------------------------------------------------------------------------

/** When a channel's messages alert someone (docs/channels.md). */
export const ChannelAlertsSchema = z.enum(["mentions", "all", "off"]);
export type ChannelAlerts = z.infer<typeof ChannelAlertsSchema>;

/** A channel as the reader sees it: theirs, or a public one they are reading. */
export const ChannelSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  name: z.string(),
  topic: z.string().nullable(),
  private: z.boolean(),
  createdByUserId: z.string().nullable(),
  joined: z.boolean(),
  members: z.array(DmMemberSchema),
  lastMessage: z
    .object({ seq: z.number(), authorName: z.string(), body: z.string(), createdAt: z.string() })
    .nullable(),
  /** The channel's own new messages (not thread replies). */
  unread: z.number(),
  /** New messages, threads included, that @-mention the reader. */
  mentions: z.number(),
  lastReadSeq: z.number(),
  alerts: ChannelAlertsSchema,
  /** The newest unread message that alerts the reader under their Alerts setting. */
  alert: z
    .object({
      seq: z.number(),
      authorName: z.string(),
      reason: z.enum(["mention", "thread", "message"]),
      bot: z.boolean(),
      threadId: z.string().nullable(),
    })
    .nullable()
    .default(null),
  version: z.number(),
  createdAt: z.string(),
});
export type Channel = z.infer<typeof ChannelSchema>;

export const ChannelListSchema = z.object({
  channels: z.array(ChannelSchema),
  removed: z.array(z.string()),
  cursor: z.number(),
});
export type ChannelList = z.infer<typeof ChannelListSchema>;
export const ChannelResponseSchema = z.object({ channel: ChannelSchema });

export const BrowseChannelSchema = z.object({
  id: z.string(),
  name: z.string(),
  topic: z.string().nullable(),
  memberCount: z.number(),
  joined: z.boolean(),
});
export type BrowseChannel = z.infer<typeof BrowseChannelSchema>;
export const BrowseChannelsSchema = z.object({ channels: z.array(BrowseChannelSchema) });

export const ChannelThreadSchema = z.object({
  parent: DmMessageSchema,
  replies: z.array(DmMessageSchema),
  hasMore: z.boolean(),
});
export type ChannelThread = z.infer<typeof ChannelThreadSchema>;

/** Links posted in a channel, and the chats shown in it that the reader may open. */
export const ChannelFilesSchema = z.object({
  links: z.array(
    z.object({
      url: z.string(),
      messageId: z.string(),
      threadId: z.string().nullable(),
      author: z.string(),
      createdAt: z.string(),
    }),
  ),
  chats: z.array(
    z.object({
      card: z.object({
        id: z.string(),
        access: z.literal("open"),
        machineId: z.string(),
        projectId: z.string(),
        sessionId: z.string(),
        name: z.string(),
        status: DmCardStatusSchema,
        filesChanged: z.number(),
        updatedAt: z.string(),
      }),
      messageId: z.string(),
      threadId: z.string().nullable(),
    }),
  ),
});
export type ChannelFiles = z.infer<typeof ChannelFilesSchema>;
