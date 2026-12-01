import { BOT_SHAPES, botShapeAt, type WorkspaceSnapshot } from "@concors/protocol";

export { BOT_SHAPES };
export type BotShape = (typeof BOT_SHAPES)[number] | "supervisor";

/**
 * A Supervisor's mark: the original's is the logo mark, each bot's the shape saved when it was
 * made (older bots: the shape for their place in the list), so deleting a bot never changes another.
 */
export function botShape(
  workspace: Pick<WorkspaceSnapshot, "bots"> | null | undefined,
  botId: string | null,
): BotShape {
  const bots = workspace?.bots ?? [];
  const index = botId ? bots.findIndex((bot) => bot.id === botId) : -1;
  return index < 0 ? "supervisor" : botShapeAt(bots, index);
}
