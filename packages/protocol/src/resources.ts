import { z } from "zod";

export const RESOURCES_CAPABILITY = "machine-resources";
/** Previews carry a chosen name, and the `rename-preview` operation sets one. */
export const PREVIEW_NAMES_CAPABILITY = "preview-names";
export const PREVIEW_NAME_MAX = 80;
/**
 * The gateway always answers this path itself, so a preview link that carries access in its
 * fragment never loads the previewed app with it. The fragment may name the page to open (`path`).
 */
export const PREVIEW_LOGIN_PATH = "/__concors/preview-auth";
export const PREVIEW_LOGIN_CAPABILITY = "preview-login-path";
const Bytes = z.number().int().nonnegative();
const Path = z.string().max(4096);
export const PreviewProtocolSchema = z.enum(["http", "https"]);
export type PreviewProtocol = z.infer<typeof PreviewProtocolSchema>;
export const ProcessPreviewSchema = z.object({
  port: z.number().int().min(1).max(65535),
  protocol: PreviewProtocolSchema,
  /** Given by the person, or by the agent that started the server; absent when unnamed. */
  name: z.string().max(PREVIEW_NAME_MAX).optional(),
  /**
   * The chat whose commands started the server (`CONCORS_SESSION_ID` in its environment, which
   * every chat's processes inherit); absent when a person or an older daemon started it.
   */
  sessionId: z.string().uuid().optional(),
});
export type ProcessPreview = z.infer<typeof ProcessPreviewSchema>;

export const MachineProcessSchema = z.object({
  id: z.string().max(120),
  pid: z.number().int().positive(),
  parentPid: z.number().int().nonnegative(),
  name: z.string().max(160),
  directory: Path.nullable(),
  projectId: z.string().uuid().nullable(),
  cpuPercent: z.number().min(0).max(100).nullable(),
  memoryBytes: Bytes.nullable(),
  /** Memory swapped out to disk, which `memoryBytes` (RAM) leaves out; absent on older daemons. */
  swapBytes: Bytes.nullable().optional(),
  /** When the process started, in milliseconds since the epoch; absent on older daemons. */
  startedAt: z.number().int().nonnegative().nullable().optional(),
  state: z.enum(["running", "sleeping", "stopped", "zombie", "unknown"]),
  ports: z.array(z.number().int().min(1).max(65535)).max(64),
  /** HTTP services confirmed by the daemon; absent on older daemons. */
  previews: z.array(ProcessPreviewSchema).max(64).default([]),
  stopBlocked: z.string().max(500).nullable(),
});
export type MachineProcess = z.infer<typeof MachineProcessSchema>;

export const ProcessSnapshotSchema = z.object({
  sampledAt: z.number().int().nonnegative(),
  processes: z.array(MachineProcessSchema).max(4096),
  warnings: z.array(z.string().max(500)).max(20),
});
export type ProcessSnapshot = z.infer<typeof ProcessSnapshotSchema>;

export const ResourceOperationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("processes") }),
  z.object({ kind: z.literal("stop"), id: z.string().max(120) }),
  /** A blank name clears the person's choice, falling back to the agent's name or the process. */
  z.object({
    kind: z.literal("rename-preview"),
    id: z.string().max(120),
    port: z.number().int().min(1).max(65535),
    name: z.string().max(PREVIEW_NAME_MAX),
  }),
]);
export type ResourceOperation = z.infer<typeof ResourceOperationSchema>;
export const ResourceRequestSchema = z.object({
  type: z.literal("resource.request"),
  requestId: z.string().uuid(),
  operation: ResourceOperationSchema,
});
export type ResourceRequest = z.infer<typeof ResourceRequestSchema>;
export const ResourceResultSchema = z.object({
  type: z.literal("resource.result"),
  requestId: z.string().uuid(),
  outcome: z.discriminatedUnion("status", [
    z.object({ status: z.literal("processes"), snapshot: ProcessSnapshotSchema }),
    z.object({ status: z.literal("done"), message: z.string().max(1000) }),
    z.object({ status: z.literal("error"), message: z.string().max(1000) }),
  ]),
});
export type ResourceResult = z.infer<typeof ResourceResultSchema>;
