import { z } from "zod";
const id = z.string().min(1);
const job = z.object({
  id,
  teamId: id,
  roomId: id,
  threadId: id,
  botId: id,
  hostId: id,
  goal: id,
  doneWhen: id,
  /** The done condition is the server's own: nobody typed it, so it is not shown as theirs. */
  doneWhenUnset: z.boolean().optional(),
  /** Given through Share: it has a note to edit and no done condition to show. */
  shared: z.boolean().optional(),
  status: z.enum(["working", "needs_input", "paused", "waiting", "done", "stuck", "stopped"]),
  progress: z.string(),
  autoContinue: z.boolean(),
  steps: z.number().int(),
  maxSteps: z.number().int(),
  createdAt: id,
  updatedAt: id,
  actions: id.array(),
  machineId: id.optional(),
  projectId: id.optional(),
  sessions: id.array().optional(),
});
export const botJobs = z.object({ jobs: job.array() });
export type BotJob = z.infer<typeof job>;
export type StartBotJob = Pick<
  BotJob,
  "id" | "roomId" | "threadId" | "botId" | "goal" | "doneWhen" | "autoContinue" | "maxSteps"
> & { machineId: string; projectId: string; provider: "codex" | "claude" };
export type UpdateBotJob =
  | { kind: "pause" | "resume" | "stop" | "done" }
  | { kind: "edit"; doneWhen: string }
  // A shared chat has a note and no done condition to edit.
  | { kind: "edit"; goal: string };
