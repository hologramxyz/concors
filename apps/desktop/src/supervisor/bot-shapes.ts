import type { WorkspaceSnapshot } from "@concors/protocol";

/** Bots take these shapes in the order they were made, then the list repeats. */
export const BOT_SHAPES = [
  "circle",
  "square",
  "triangle",
  "diamond",
  "hexagon",
  "pentagon",
] as const;
export type BotShape = (typeof BOT_SHAPES)[number] | "supervisor";

/**
 * A Supervisor's icon: the original keeps its own, each bot the shape for its place in the list.
 * Bots are kept oldest first and never removed, so a bot keeps its shape across restarts without
 * saving one.
 */
export function botShape(
  workspace: Pick<WorkspaceSnapshot, "bots"> | null | undefined,
  botId: string | null,
): BotShape {
  const index = botId ? (workspace?.bots?.findIndex((bot) => bot.id === botId) ?? -1) : -1;
  return index < 0 ? "supervisor" : (BOT_SHAPES[index % BOT_SHAPES.length] ?? "circle");
}
