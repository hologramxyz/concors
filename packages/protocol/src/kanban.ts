import { z } from "zod";
export const KANBAN_CAPABILITY = "team-kanban-v1";
// Team and user identity stay in the signed-in client, never in model input.
export const KanbanInputSchema = z
  .object({
    action: z.enum(["list", "get", "create", "update", "move", "members"]),
    id: z.uuid().optional(),
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(4000).optional(),
    assigneeId: z.string().min(1).max(200).nullable().optional(),
    stage: z.enum(["backlog", "todo", "working", "review", "done"]).optional(),
    query: z.string().trim().max(120).optional(),
    offset: z.number().int().nonnegative().max(100000).optional(),
  })
  .strict();
export type KanbanInput = z.infer<typeof KanbanInputSchema>;
export const KanbanBindSchema = z.object({ type: z.literal("kanban.bind"), sessionId: z.uuid() });
export const KanbanCallSchema = z.object({
  type: z.literal("kanban.call"),
  sessionId: z.uuid(),
  requestId: z.uuid(),
  input: KanbanInputSchema,
});
export const KanbanResultSchema = z.object({
  type: z.literal("kanban.result"),
  requestId: z.uuid(),
  text: z.string().max(64000),
  isError: z.boolean(),
});
