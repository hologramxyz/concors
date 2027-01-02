import type { MobileState } from "@concors/client-core";
import { createContext, useContext } from "react";
import type { Host } from "@/workspace/machines";
import type { SessionPane } from "@/workspace/session-pane";
import type { DaemonConnectionHandle } from "@/daemon/use-daemon-connection";
import type { AgentInfo } from "@concors/protocol";
import type { PersonalChannel } from "@/personal/channels";
export type Destination =
  | { kind: "agent"; id: string }
  | { kind: "pane"; pane: SessionPane }
  | { kind: "project"; id: string; tab?: string }
  | { kind: "new" | "clone" | "open" }
  | {
      kind: "pull-requests";
      number?: number;
      projectId?: string | undefined;
      repository?: string | undefined;
    }
  | { kind: "teams"; then: () => void }
  | { kind: "resources" };

export interface Source {
  host: Host;
  icon?: string | null | undefined;
  indexed?: boolean;
  index?: NonNullable<MobileState["inventory"]>[number] | undefined;
  previewCount?: number;
  connection: Pick<
    DaemonConnectionHandle,
    "state" | "workspace" | "transport" | "execute" | "link" | "failed"
  >;
  agents: AgentInfo[];
  channels: PersonalChannel[];
  canEdit: boolean;
}

export interface Fleet {
  sources: Source[];
  unavailable: {
    id: string;
    label: string;
    icon?: string | null | undefined;
    status: string;
  }[];
  focused: string;
  visit: (host: Host, target: Destination) => void;
  /** What `host` could not do, for the app to show. */
  report: (error: unknown, host: Host) => void;
}
export const FleetContext = createContext<Fleet | null>(null);
export const useFleet = () => useContext(FleetContext);
export const resourceKey = (machine: string, id: string) => JSON.stringify([machine, id]);
