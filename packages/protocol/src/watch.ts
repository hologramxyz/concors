import { z } from "zod";
import { SUPERVISOR_REFERENCES_MARKER } from "./supervisor.ts";

/** Host export only. A viewer never receives a machine credential or opens a daemon connection. */
export const WATCH_EXPORT_CAPABILITY = "chat-watch-export-v1";
const id = z.string().min(1).max(256);
const uuid = z.string().uuid();
export const WatchTargetSchema = z.strictObject({
  hostId: id,
  teamId: id,
  roomId: id,
  machineId: id,
  // The workspace database identity distinguishes two machines both called "local".
  workspaceMachineId: uuid,
  projectId: uuid,
  sessionId: uuid,
});
export type WatchTarget = z.infer<typeof WatchTargetSchema>;

const operation = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("grant"), target: WatchTargetSchema }),
  z.strictObject({ kind: z.literal("snapshot"), grantId: uuid, target: WatchTargetSchema }),
  z.strictObject({ kind: z.literal("revoke"), grantId: uuid }),
]);
export type WatchOperation = z.infer<typeof operation>;
export const WatchRequestSchema = z.strictObject({
  type: z.literal("watch.request"),
  requestId: uuid,
  operation,
});
export type WatchRequest = z.infer<typeof WatchRequestSchema>;

export const WatchResultSchema = z.strictObject({
  type: z.literal("watch.result"),
  requestId: uuid,
  outcome: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("granted"), grantId: uuid }),
    z.strictObject({ kind: z.literal("revoked") }),
    z.strictObject({ kind: z.literal("error"), message: z.string() }),
    z.strictObject({
      kind: z.literal("snapshot"),
      snapshot: z.strictObject({
        revision: z.number().int().nonnegative(),
        status: z.enum([
          "idle",
          "starting",
          "working",
          "needs_input",
          "done",
          "failed",
          "interrupted",
        ]),
        turns: z
          .array(z.strictObject({ role: z.enum(["user", "assistant"]), text: z.string() }))
          .max(10_000),
      }),
    }),
  ]),
});
export type WatchResult = z.infer<typeof WatchResultSchema>;

// Omit the whole message when it looks like credentials or a private machine reference.
// This is defense in depth. The host still chooses whether the conversation is safe to share.
const sensitive = [
  /(?:^|[^\w])(?:bearer\s+|basic\s+)[\w+/.-]{8,}/i,
  /(?:token|password|passwd|secret|api[_-]?key|authorization|cookie)["']?\s*[:=]/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|AIza|xai-)[a-z0-9_-]{12,}/i,
  /\beyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/,
  /(?:\bconcors:|\battachment:|\bdata:[\w.+-]+\/|file:\/\/|https?:\/\/[^/\s]+@)/i,
];

export function watchText(text: string): string {
  const visible = text.split(SUPERVISOR_REFERENCES_MARKER, 1)[0] ?? "";
  return sensitive.some((pattern) => pattern.test(visible))
    ? "[Sensitive message omitted]"
    : visible;
}
