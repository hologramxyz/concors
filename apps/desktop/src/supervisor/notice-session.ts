import type { AgentItem } from "@concors/protocol";
import { answeredNotice } from "./answered-notice";
import { finishedNotice } from "./finished-notice";
import { pausedNotice } from "./paused-notice";
import { pendingNotice } from "./pending-notice";

type Notice = Pick<AgentItem, "kind" | "title" | "id" | "text" | "origin">;

/** The chat a Supervisor's notice is about: a request, its answer, a turn's end or a paused queue. */
export function noticeSessionId(item: Notice): string | null {
  return (
    answeredNotice(item)?.sessionId ??
    finishedNotice(item)?.sessionId ??
    pendingNotice(item)?.sessionId ??
    pausedNotice(item)?.sessionId ??
    null
  );
}

/** Each chat's latest notice in a Supervisor's chat, by session ID (see `LatestNoticeContext`). */
export function latestNotices(items: readonly Notice[]): Map<string, string> {
  const latest = new Map<string, string>();
  for (const item of items) {
    const sessionId = noticeSessionId(item);
    if (sessionId) latest.set(sessionId, item.id);
  }
  return latest;
}
