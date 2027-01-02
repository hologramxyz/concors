import type { DaemonInfo, DaemonStatus } from "@concors/protocol";
import {
  BOT_JOB_CAPABILITY,
  WATCH_EXPORT_CAPABILITY,
  WATCH_ACTIVITY_CAPABILITY,
  WATCH_BOT_START_CAPABILITY,
  PERSONAL_BOTS_CAPABILITY,
  WORKSPACE_BOTS_CAPABILITY,
  ATTACHMENT_UPLOADS_CAPABILITY,
  HOST_USAGE_CAPABILITY,
  RESOURCES_CAPABILITY,
  PREVIEW_NAMES_CAPABILITY,
  PREVIEW_LOGIN_CAPABILITY,
  PROJECT_ICON_CAPABILITY,
  FILE_PREVIEW_CAPABILITY,
  FILE_DOWNLOAD_CAPABILITY,
  CHAT_MOVE_CAPABILITY,
  FILE_LOCATE_CAPABILITY,
  FILE_SEARCH_CAPABILITY,
  FILE_CHANGES_CAPABILITY,
  FILE_MANAGE_CAPABILITY,
  LARGE_FILES_CAPABILITY,
  PANE_TRANSFER_CAPABILITY,
  PANE_TRANSFER_WORKSPACE_CAPABILITY,
  SCHEDULE_FOLLOWS_CHAT_CAPABILITY,
  FILE_RANGE_DOWNLOAD_CAPABILITY,
  HEARTBEAT_CAPABILITY,
  MACHINE_MCP_SERVERS_CAPABILITY,
  MACHINE_PLUGINS_CAPABILITY,
  MACHINE_PLUGINS_LIST_CAPABILITY,
  PULL_REQUESTS_CAPABILITY,
  PULL_REQUEST_ACTIONS_CAPABILITY,
  PULL_REQUEST_STATES_CAPABILITY,
  GIT_REVIEW_CAPABILITY,
  PULL_REQUEST_AUTOMATION_CAPABILITY,
  AGENT_USAGE_CAPABILITY,
  PROVIDER_SUBSCRIPTIONS_CAPABILITY,
  PROVIDER_USAGE_CAPABILITY,
  ANTIGRAVITY_SUBSCRIPTIONS_CAPABILITY,
  RECENT_AGENT_FOLDERS_CAPABILITY,
  PROTOCOL_VERSION,
  DICTATION_CAPABILITY,
  PANE_RENAME_CAPABILITY,
  AGENT_DONE_CAPABILITY,
  AGENT_PIN_DELETE_CAPABILITY,
  MCP_RELOAD_CAPABILITY,
  MCP_APPS_CAPABILITY,
  PROJECT_RENAME_CAPABILITY,
  PROJECT_CLOSE_CAPABILITY,
  TERMINAL_IMAGE_PASTE_CAPABILITY,
  TERMINAL_BIND_NEW_TAB_CAPABILITY,
  KANBAN_CAPABILITY,
  SCHEDULE_FILES_CAPABILITY,
  SUPERVISOR_CAPABILITY,
  SUPERVISOR_BRIEFS_CAPABILITY,
  TEAM_DISCOVERY_CAPABILITY,
  QUEUED_COMPLETION_CAPABILITY,
  START_IN_NEW_TAB_CAPABILITY,
  SUPERVISOR_EXPLAIN_CAPABILITY,
  SUPERVISOR_AGENT_SETTINGS_CAPABILITY,
} from "@concors/protocol";

import { DAEMON_VERSION } from "./version.ts";
import { holdsGoogleAccounts } from "./agents/providers/registry.ts";

/**
 * Process-wide daemon state. Deliberately tiny: it is the single source of truth for what the
 * daemon tells clients about itself (`daemon.ready`, future status broadcasts).
 */
export class DaemonState {
  #status: DaemonStatus = "starting";
  readonly #dictation: boolean;
  readonly #googleAccounts: boolean;

  /** Dictation is advertised only where the daemon has somewhere durable to keep its model. */
  constructor(options: { dictation?: boolean; googleAccounts?: boolean } = {}) {
    this.#dictation = options.dictation ?? false;
    this.#googleAccounts = options.googleAccounts ?? holdsGoogleAccounts();
  }

  get status(): DaemonStatus {
    return this.#status;
  }

  set status(next: DaemonStatus) {
    this.#status = next;
  }

  /** Snapshot in the exact shape the protocol expects. */
  info(): DaemonInfo {
    return {
      protocolVersion: PROTOCOL_VERSION,
      daemonVersion: DAEMON_VERSION,
      status: this.#status,
      capabilities: [
        "agent-schedules-v1",
        "webhook-triggers-v1",
        KANBAN_CAPABILITY,
        SCHEDULE_FILES_CAPABILITY,
        SUPERVISOR_CAPABILITY,
        SUPERVISOR_BRIEFS_CAPABILITY,
        TEAM_DISCOVERY_CAPABILITY,
        QUEUED_COMPLETION_CAPABILITY,
        START_IN_NEW_TAB_CAPABILITY,
        SUPERVISOR_EXPLAIN_CAPABILITY,
        SUPERVISOR_AGENT_SETTINGS_CAPABILITY,
        HOST_USAGE_CAPABILITY,
        RESOURCES_CAPABILITY,
        PREVIEW_NAMES_CAPABILITY,
        PREVIEW_LOGIN_CAPABILITY,
        "terminal-profiles",
        "color-themes",
        "project-files",
        PROJECT_ICON_CAPABILITY,
        FILE_PREVIEW_CAPABILITY,
        FILE_DOWNLOAD_CAPABILITY,
        FILE_RANGE_DOWNLOAD_CAPABILITY,
        FILE_LOCATE_CAPABILITY,
        FILE_SEARCH_CAPABILITY,
        FILE_CHANGES_CAPABILITY,
        FILE_MANAGE_CAPABILITY,
        LARGE_FILES_CAPABILITY,
        HEARTBEAT_CAPABILITY,
        MACHINE_MCP_SERVERS_CAPABILITY,
        MACHINE_PLUGINS_CAPABILITY,
        MACHINE_PLUGINS_LIST_CAPABILITY,
        PULL_REQUESTS_CAPABILITY,
        PULL_REQUEST_ACTIONS_CAPABILITY,
        PULL_REQUEST_STATES_CAPABILITY,
        GIT_REVIEW_CAPABILITY,
        PULL_REQUEST_AUTOMATION_CAPABILITY,
        "project-file-create",
        "folder-workspaces",
        "agent-chat",
        BOT_JOB_CAPABILITY,
        WATCH_EXPORT_CAPABILITY,
        WATCH_ACTIVITY_CAPABILITY,
        WATCH_BOT_START_CAPABILITY,
        PERSONAL_BOTS_CAPABILITY,
        WORKSPACE_BOTS_CAPABILITY,
        "agent-resume-sessions",
        RECENT_AGENT_FOLDERS_CAPABILITY,
        "agent-message-navigation",
        "agent-accounts",
        "agent-attention",
        AGENT_USAGE_CAPABILITY,
        "agent-composer",
        "agent-queue",
        "agent-queue-steer",
        "agent-providers",
        "provider-settings",
        PROVIDER_SUBSCRIPTIONS_CAPABILITY,
        PROVIDER_USAGE_CAPABILITY,
        ...(this.#googleAccounts ? [ANTIGRAVITY_SUBSCRIPTIONS_CAPABILITY] : []),
        "agent-native-controls",
        "agent-plan-implementation",
        "pane-rearrangement",
        "workspace-pane-rearrangement",
        CHAT_MOVE_CAPABILITY,
        PANE_TRANSFER_CAPABILITY,
        PANE_TRANSFER_WORKSPACE_CAPABILITY,
        SCHEDULE_FOLLOWS_CHAT_CAPABILITY,
        "directional-pane-split",
        PANE_RENAME_CAPABILITY,
        PROJECT_RENAME_CAPABILITY,
        PROJECT_CLOSE_CAPABILITY,
        AGENT_PIN_DELETE_CAPABILITY,
        AGENT_DONE_CAPABILITY,
        MCP_RELOAD_CAPABILITY,
        MCP_APPS_CAPABILITY,
        "terminal-recovery",
        TERMINAL_IMAGE_PASTE_CAPABILITY,
        TERMINAL_BIND_NEW_TAB_CAPABILITY,
        ATTACHMENT_UPLOADS_CAPABILITY,
        ...(this.#dictation ? [DICTATION_CAPABILITY] : []),
      ],
    };
  }
}
