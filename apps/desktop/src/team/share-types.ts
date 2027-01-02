import type { Channel } from "./channel-label";
import type { ChatShare, ChatTurn, ShareAccess, ShareArtifact, ShareTo } from "@concors/api-client";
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
  /** The channel a bot started the chat from, and the request that started it. */
  roomId?: string | undefined;
  actionId?: string | undefined;
  /** The bot that started the chat for its owner. */
  startedBy?: string | undefined;
  /** Its machine shares it only with `roomId`. */
  roomOnly?: boolean | undefined;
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

/** Someone a chat can be given to. A channel is already in `channels`. */
export interface ShareRecipient {
  kind: "person" | "bot";
  id: string;
  name: string;
  image?: string | null | undefined;
  appearance?: Record<string, unknown> | null | undefined;
  /** Why this one cannot be chosen yet, shown beside the name. */
  unavailable?: string | undefined;
  /** The owner's Personal space, for a private bot: its chats and access stay there. */
  team?: string | undefined;
}

export interface Sharing {
  teamId: string;
  user: string;
  channels: readonly (Channel & { id: string })[];
  chats: readonly ShareChoice[];
  shares: readonly ChatShare[];
  artifacts: readonly ShareArtifact[];
  destinations: readonly ShareMachine[];
  selectedId: string | null;
  select: (id: string | null) => void;
  /** Teammates and bots, offered in the same list as channels. */
  recipients?: readonly ShareRecipient[] | undefined;
  share: (chat: ShareChoice, to: ShareTo, access: ShareAccess, note: string) => Promise<void>;
  setAccess?: ((share: ChatShare, access: ShareAccess) => Promise<void>) | undefined;
  /** A message from someone with steer access. The host's app puts it in the chat. */
  steer?: ((share: ChatShare, text: string) => Promise<void>) | undefined;
  stop: (share: ChatShare) => Promise<void>;
  refresh?: (() => Promise<void>) | undefined;
  save?: ((share: ChatShare, saved: boolean) => Promise<void>) | undefined;
  fork?:
    | ((share: ChatShare, destination: Destination, turns: readonly ChatTurn[]) => Promise<void>)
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
