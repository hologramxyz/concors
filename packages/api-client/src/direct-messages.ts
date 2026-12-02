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

export const DmMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  seq: z.number(),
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
