import type { Channel } from "@concors/api-client";
import { DM_QUIET_MS, type DmAlert } from "@/direct-messages/alerts";

/*
 * Alerts for channels on this computer, as direct messages have them (direct-messages/alerts.ts)
 * and as the phone gets a push (concors-server `push/direct-messages.ts`). Which message alerts
 * whom is the server's call: each channel says the newest unread one that alerts the reader under
 * their Alerts setting (an @mention, a reply in a thread they are in, or every message), so this
 * only decides when it is news. Quiet for what was there when the app opened, and for a burst: once
 * told of a channel, not again for two minutes while it stays unread.
 */

export function channelAlerts(
  previous: readonly Channel[],
  next: readonly Channel[],
  alerted: ReadonlyMap<string, number>,
  now: number,
): DmAlert[] {
  const alerts: DmAlert[] = [];
  for (const channel of next) {
    const alert = channel.alert;
    if (!alert || alert.seq <= channel.lastReadSeq) continue;
    const before = previous.find((c) => c.id === channel.id);
    if (before?.alert && before.alert.seq >= alert.seq) continue;
    const told = alerted.get(channel.id);
    if (before?.alert && told !== undefined && now - told < DM_QUIET_MS) continue;
    alerts.push({
      key: `${channel.id}:${alert.seq}`,
      conversationId: channel.id,
      kind: alert.bot ? "reply" : "message",
      title: `#${channel.name}`,
      body:
        alert.reason === "mention"
          ? `${alert.authorName} mentioned you.`
          : alert.bot
            ? `${alert.authorName} replied.`
            : alert.reason === "thread"
              ? `New reply from ${alert.authorName}.`
              : `New message from ${alert.authorName}.`,
    });
  }
  return alerts;
}
