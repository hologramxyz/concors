import { SupervisorRequestSchema, SupervisorResultSchema } from "./supervisor.ts";
import { SessionChangesRequestSchema, SessionChangesResultSchema } from "./session-changes.ts";
import {
  DictationAudioSchema,
  DictationEventSchema,
  DictationRequestSchema,
  DictationResultSchema,
} from "./dictation.ts";
import { ScheduleRequestSchema, ScheduleResultSchema, ScheduleListSchema } from "./schedules.ts";
import { TriggerRequestSchema, TriggerResultSchema, TriggerListSchema } from "./triggers.ts";
import { BotListSchema, BotRequestSchema, BotResultSchema } from "./bots.ts";
import { ThemeRequestSchema, ThemeResultSchema } from "./themes.ts";
import { ResourceRequestSchema, ResourceResultSchema } from "./resources.ts";
import { PullRequestRequestSchema, PullRequestResultSchema } from "./pull-requests.ts";
import { ProviderRequestSchema, ProviderResultSchema } from "./providers.ts";
import { FileRequestSchema, FileResultSchema } from "./files.ts";
import { FileActivityMessageSchema } from "./pages.ts";
import { AgentRequestSchema, AgentResultSchema, AgentEventSchema } from "./agents.ts";
import {
  UploadChunkSchema,
  UploadEventSchema,
  UploadRequestSchema,
  UploadResultSchema,
} from "./uploads.ts";
import { ProjectRequestSchema, ProjectResultSchema, ProjectSetupsSchema } from "./projects.ts";
import { z } from "zod";
import {
  TerminalRequestSchema,
  TerminalInputSchema,
  TerminalResultSchema,
  TerminalEventSchema,
} from "./terminal.ts";

import { ClientInfoSchema } from "./client.ts";
import { DaemonInfoSchema } from "./daemon.ts";
import { HostSubscribeSchema, HostUsageMessageSchema } from "./host.ts";
import { AuthRefreshedMessageSchema } from "./auth-refresh.ts";
import { AccessStateMessageSchema } from "./access.ts";
import { DaemonHeartbeatSchema } from "./heartbeat.ts";
import { ProtocolErrorSchema } from "./errors.ts";
import { ProtocolVersionSchema } from "./version.ts";
import {
  WorkspaceCommandSchema,
  WorkspaceSubscribeSchema,
  WorkspaceSnapshotMessageSchema,
  WorkspaceResultSchema,
} from "./workspace.ts";

/*
 * WebSocket messages are JSON objects discriminated by a dotted `type` string:
 *
 *   <sender>.<event>   e.g. "client.hello", "daemon.ready"
 *
 * The handshake precedes workspace subscriptions and commands. New runtime messages extend
 * the same discriminated envelope.
 *
 *   client                                 daemon
 *     │ ── client.hello ──────────────────▶ │  validate + negotiate protocol version
 *     │ ◀────────────────── daemon.ready ── │  connection is now usable
 *     │ ◀──────────────── (or) error ────── │  followed by close
 */

// ───────────────────────────── client → daemon ─────────────────────────────

export const ClientHelloMessageSchema = z.object({
  type: z.literal("client.hello"),
  protocolVersion: ProtocolVersionSchema,
  client: ClientInfoSchema,
  capabilities: z.array(z.string().max(100)).max(64).optional(),
});
export type ClientHelloMessage = z.infer<typeof ClientHelloMessageSchema>;

export const ClientMessageSchema = z.discriminatedUnion("type", [
  ClientHelloMessageSchema,
  HostSubscribeSchema,
  WorkspaceSubscribeSchema,
  WorkspaceCommandSchema,
  TerminalRequestSchema,
  TerminalInputSchema,
  ProjectRequestSchema,
  AgentRequestSchema,
  FileRequestSchema,
  ProviderRequestSchema,
  ThemeRequestSchema,
  ScheduleRequestSchema,
  TriggerRequestSchema,
  BotRequestSchema,
  SupervisorRequestSchema,
  ResourceRequestSchema,
  PullRequestRequestSchema,
  SessionChangesRequestSchema,
  DictationRequestSchema,
  DictationAudioSchema,
  UploadRequestSchema,
  UploadChunkSchema,
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ───────────────────────────── daemon → client ─────────────────────────────

export const DaemonReadyMessageSchema = DaemonInfoSchema.extend({
  type: z.literal("daemon.ready"),
});
export type DaemonReadyMessage = z.infer<typeof DaemonReadyMessageSchema>;

export const ErrorMessageSchema = z.object({
  type: z.literal("error"),
  error: ProtocolErrorSchema,
});
export type ErrorMessage = z.infer<typeof ErrorMessageSchema>;

export const DaemonMessageSchema = z.discriminatedUnion("type", [
  DaemonReadyMessageSchema,
  AuthRefreshedMessageSchema,
  AccessStateMessageSchema,
  DaemonHeartbeatSchema,
  HostUsageMessageSchema,
  ErrorMessageSchema,
  WorkspaceSnapshotMessageSchema,
  WorkspaceResultSchema,
  TerminalResultSchema,
  ...TerminalEventSchema.options,
  ProjectResultSchema,
  ProjectSetupsSchema,
  FileResultSchema,
  FileActivityMessageSchema,
  ProviderResultSchema,
  ThemeResultSchema,
  ScheduleResultSchema,
  TriggerResultSchema,
  TriggerListSchema,
  BotResultSchema,
  BotListSchema,
  SupervisorResultSchema,
  ScheduleListSchema,
  ResourceResultSchema,
  PullRequestResultSchema,
  SessionChangesResultSchema,
  AgentResultSchema,
  ...AgentEventSchema.options,
  DictationResultSchema,
  ...DictationEventSchema.options,
  UploadResultSchema,
  ...UploadEventSchema.options,
]);
export type DaemonMessage = z.infer<typeof DaemonMessageSchema>;

// ───────────────────────────── helpers ─────────────────────────────

/** Parses raw wire text (or an already-decoded value) into a validated client message. */
export function parseClientMessage(raw: unknown): z.ZodSafeParseResult<ClientMessage> {
  return ClientMessageSchema.safeParse(decodeIfString(raw));
}

/** Parses raw wire text (or an already-decoded value) into a validated daemon message. */
export function parseDaemonMessage(raw: unknown): z.ZodSafeParseResult<DaemonMessage> {
  return DaemonMessageSchema.safeParse(decodeIfString(raw));
}

function decodeIfString(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    // Return a value that will fail schema validation with a useful issue instead of throwing.
    return { type: "<unparseable json>" };
  }
}
