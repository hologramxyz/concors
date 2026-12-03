import { createContext } from "react";
import type { SharedMachine } from "@concors/api-client";
import type { AgentInfo } from "@concors/protocol";

/**
 * How the panel opens a chat: on the machine in view, or on the teammate's own machine. On a
 * desk that is a pane; beside a direct message it is the chat panel, so the conversation stays.
 */
export interface MemberOpeners {
  openLocal: (agent: AgentInfo) => void;
  openShared: (entry: SharedMachine, projectId: string, agent: AgentInfo) => void;
}
export const MemberOpenersContext = createContext<MemberOpeners | null>(null);
