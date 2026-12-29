export interface Channel {
  name: string;
  visibility?: "public" | "private" | undefined;
}

/** The native text equivalent, for titles, search fields and screen readers. */
export function channelLabel(channel: Channel) {
  return channel.visibility === "private" ? "private channel " + channel.name : "#" + channel.name;
}
