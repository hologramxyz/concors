import { z } from "zod";
import { useEffect, useState } from "react";

const channelSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  sessions: z.array(z.string().min(1)),
});
export type PersonalChannel = z.infer<typeof channelSchema>;

/** Keep only references here. Conversation content stays with the agent on its machine. */
export function channelKey(account: string | null, machine: string) {
  return "concors:personal-channels:" + JSON.stringify([account, machine]);
}

export function parseChannels(raw: string | null) {
  if (!raw) return [];
  try {
    return z.array(channelSchema).parse(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function readChannels(key: string) {
  try {
    return parseChannels(localStorage.getItem(key));
  } catch {
    return [];
  }
}

export function usePersonalChannels(key: string | null) {
  const [state, setState] = useState(() => ({ key, channels: key ? readChannels(key) : [] }));
  if (state.key !== key) setState({ key, channels: key ? readChannels(key) : [] });
  useEffect(() => {
    if (!key) return;
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setState({ key, channels: readChannels(key) });
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);

  function save(channel: PersonalChannel, remove = false) {
    if (!key) throw new Error("Connect a machine to save a channel.");
    const channels = readChannels(key).filter((c) => c.id !== channel.id);
    if (!remove) {
      if (channels.some((c) => c.name.toLowerCase() === channel.name.toLowerCase()))
        throw new Error("You already have a personal channel with that name.");
      channels.push(channelSchema.parse(channel));
    }
    channels.sort((a, b) => a.name.localeCompare(b.name));
    try {
      localStorage.setItem(key, JSON.stringify(channels));
    } catch {
      throw new Error("Couldn’t save channels on this device. Check your storage settings.");
    }
    setState({ key, channels });
  }
  return { channels: state.key === key ? state.channels : [], save, available: !!key };
}
