import type { ChatShare, ChatTurn, ShareArtifact } from "@concors/api-client";
import type { AgentProviderId } from "@concors/protocol";

export interface ShareChoice {
  machineId: string;
  projectId: string;
  sessionId: string;
  title: string;
  projectName: string;
  repository?: string | undefined;
  status: string;
  provider?: AgentProviderId | undefined;
  roomId?: string | undefined;
  actionId?: string | undefined;
}

export interface ShareMachine {
  id: string;
  name: string;
  projects: readonly { id: string; name: string; repository?: string | null | undefined }[];
  agents: readonly AgentProviderId[];
}

export interface Destination {
  machineId: string;
  projectId: string;
  agent: AgentProviderId;
}

export interface Sharing {
  teamId: string;
  user: string;
  channels: readonly { id: string; name: string }[];
  chats: readonly ShareChoice[];
  shares: readonly ChatShare[];
  artifacts: readonly ShareArtifact[];
  destinations: readonly ShareMachine[];
  selectedId: string | null;
  select: (id: string | null) => void;
  share: (chat: ShareChoice, roomId: string, note: string) => Promise<void>;
  stop: (share: ChatShare) => Promise<void>;
  save?: ((share: ChatShare, saved: boolean) => Promise<void>) | undefined;
  fork?:
    | ((share: ChatShare, destination: Destination, turns: readonly ChatTurn[]) => Promise<void>)
    | undefined;
  start?:
    | ((
        roomId: string,
        threadId: string,
        destination: Destination,
        context: string,
        message: string,
      ) => Promise<void>)
    | undefined;
  saveArtifact?:
    | ((
        share: ChatShare,
        artifact: {
          title: string;
          audience: "private" | "channel";
          content: { body: string } | { url: string };
        },
      ) => Promise<void>)
    | undefined;
  clone?: ((machineId: string, repository: string) => void) | undefined;
  discovery?: boolean | undefined;
  source?: ((machineId: string, sessionId: string) => ChatShare | undefined) | undefined;
}
