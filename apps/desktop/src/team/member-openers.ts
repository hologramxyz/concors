import { createContext } from "react";
import type { SharedMachine } from "@concors/api-client";
import type { AgentInfo } from "@concors/protocol";

/** How the panel opens a chat: on the machine in view, or on the teammate's own machine. */
export interface MemberOpeners {
  openLocal: (sessionId: string) => void;
  openShared: (entry: SharedMachine, projectId: string, agent: AgentInfo) => void;
}
export const MemberOpenersContext = createContext<MemberOpeners | null>(null);
