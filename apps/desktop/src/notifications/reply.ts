import type { DaemonConnection } from "@concors/daemon-client";
import type { AgentItem } from "@concors/protocol";
import { briefLine } from "@/personal/brief";
import type { Notice } from "./engine";

/** A banner shows about two lines, and one that arrives late is worse than one without the reply. */
const LIMIT = 160;
const WAIT_MS = 2000;

/** What the agent last answered, in one plain line; empty when its turn ended without a reply. */
export function lastReply(items: readonly AgentItem[]): string {
  const last = items.findLast((item) => item.kind === "user" || item.kind === "assistant");
  return last?.kind === "assistant" ? briefLine(last.text, LIMIT) : "";
}

/** A notice's text: which chat it is and, once that has finished, what it answered. */
export async function noticeBody(
  connection: Pick<DaemonConnection, "requestAgent">,
  notice: Pick<Notice, "sessionId" | "kind" | "body">,
): Promise<string> {
  if (notice.kind !== "done") return notice.body;
  const read = connection
    .requestAgent(
      // Paging back from the end reads what is saved, without starting the agent up again.
      { kind: "read", sessionId: notice.sessionId, before: Number.MAX_SAFE_INTEGER },
      crypto.randomUUID(),
    )
    .then(({ outcome }) => (outcome.status === "ok" ? lastReply(outcome.conversation.items) : ""))
    .catch(() => "");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve(""), WAIT_MS);
  });
  const reply = await Promise.race([read, late]);
  clearTimeout(timer);
  return reply ? `${notice.body}: ${reply}` : notice.body;
}
