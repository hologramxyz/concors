import { createContext, useContext, useSyncExternalStore } from "react";
import type { Channel, Organization } from "@concors/api-client";
import type { ChannelSnapshot, ChannelStore } from "./store";

/*
 * Channels for the signed-in person in their team, beside their direct messages and in the same
 * team (docs/channels.md). Someone with no team gets null, and the app shows nothing of channels.
 */

export interface ChannelsContextValue {
  store: ChannelStore;
  team: Organization;
  me: { id: string; name: string };
  /** The cloud machine this window is connected to: where chats start and cards come from. */
  machineId: string | null;
  /** The channel on screen, if any. */
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Browse channels is on screen. */
  browsing: boolean;
  onBrowse: () => void;
}

export const ChannelsContext = createContext<ChannelsContextValue | null>(null);

export function useChannels(): ChannelsContextValue | null {
  return useContext(ChannelsContext);
}

const EMPTY: ChannelSnapshot = {
  loaded: false,
  channels: [],
  reading: new Map(),
  logs: new Map(),
  threads: new Map(),
  error: null,
};
const noop = () => () => undefined;

export function useChannelSnapshot(): ChannelSnapshot {
  const context = useChannels();
  return useSyncExternalStore(
    context?.store.subscribe ?? noop,
    context?.store.getSnapshot ?? (() => EMPTY),
  );
}

/** One channel as the reader sees it: theirs, or the public one they are reading. */
export function useChannel(id: string | null): Channel | undefined {
  const snapshot = useChannelSnapshot();
  if (!id) return undefined;
  return snapshot.channels.find((c) => c.id === id) ?? snapshot.reading.get(id);
}
