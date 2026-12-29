import { Lock } from "lucide-react";

import type { Channel } from "./channel-label";

export function ChannelName({ channel }: { channel: Channel }) {
  if (channel.visibility !== "private") return <>#{channel.name}</>;
  return (
    <>
      <Lock aria-hidden="true" className="mr-ds-1 inline-block size-ds-icon-sm align-text-bottom" />
      <span className="sr-only">Private channel </span>
      {channel.name}
    </>
  );
}
