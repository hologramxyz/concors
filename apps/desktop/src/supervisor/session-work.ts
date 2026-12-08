import type { AgentItem, SupervisorDelivery } from "@concors/protocol";
import { finishedNotice } from "./finished-notice";
import type { ChatBlock } from "./reply-groups";
import type { SessionOutcome } from "./session-state";

/** A piece of work a bot sent a chat, as one row in the reply group it was sent from. */
export interface WorkRow {
  delivery: SupervisorDelivery;
  /** How an earlier piece ended; null for the session's latest, which shows it as it is now. */
  outcome: SessionOutcome | null;
  /** Its reply's gist, from the chat's finished notice; "" until it has one. */
  reply: string;
}

type Timed = Pick<AgentItem, "id" | "kind" | "createdAt">;

/**
 * Places each delivery in the reply group it was sent from: the group after the person's last
 * message before it. A session sent more than once in one group shows once, as its latest; only a
 * session's latest delivery in the whole chat is live, and an earlier one keeps how it ended (its
 * finished notice's reply, before the next delivery to that session).
 */
export function workRows(
  blocks: readonly ChatBlock<Timed>[],
  deliveries: readonly SupervisorDelivery[],
  items: readonly Pick<AgentItem, "kind" | "title" | "id" | "text" | "origin" | "createdAt">[],
): Map<string, WorkRow[]> {
  const groups: { key: string; from: string }[] = [];
  let from = "";
  for (const block of blocks)
    if (block.kind === "user") from = block.item.createdAt;
    else groups.push({ key: block.key, from });
  const sorted = [...deliveries].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  // Per group, each session's latest delivery, in the order they were first sent there.
  const placed = new Map<string, Map<string, SupervisorDelivery>>();
  for (const delivery of sorted) {
    const group = groups.findLast((value) => value.from <= delivery.createdAt) ?? groups[0];
    if (!group) continue;
    const sessions = placed.get(group.key) ?? new Map<string, SupervisorDelivery>();
    sessions.set(delivery.sessionId, delivery);
    placed.set(group.key, sessions);
  }
  const shown = [...placed.values()].flatMap((sessions) => [...sessions.values()]);
  const latest = new Map<string, string>();
  for (const delivery of shown) latest.set(delivery.sessionId, delivery.id);
  const rows = new Map<string, WorkRow[]>();
  for (const [key, sessions] of placed)
    rows.set(
      key,
      [...sessions.values()].map((delivery) => {
        const notice = noticeOf(delivery, nextAfter(shown, delivery), items);
        return {
          delivery,
          outcome:
            latest.get(delivery.sessionId) === delivery.id ? null : outcomeOf(delivery, notice),
          reply: notice && !notice.error && notice.state === "done" ? (notice.quote ?? "") : "",
        };
      }),
    );
  return rows;
}

function nextAfter(shown: readonly SupervisorDelivery[], delivery: SupervisorDelivery) {
  return shown.find(
    (value) => value.sessionId === delivery.sessionId && value.createdAt > delivery.createdAt,
  );
}

/** The chat's finished notice between this piece of work and the next. */
function noticeOf(
  delivery: SupervisorDelivery,
  next: SupervisorDelivery | undefined,
  items: readonly Pick<AgentItem, "kind" | "title" | "id" | "text" | "origin" | "createdAt">[],
) {
  return (
    items
      .filter(
        (item) =>
          item.createdAt >= delivery.createdAt && (!next || item.createdAt < next.createdAt),
      )
      .map((item) => finishedNotice(item))
      .findLast((value) => value?.sessionId === delivery.sessionId) ?? null
  );
}

function outcomeOf(
  delivery: SupervisorDelivery,
  notice: ReturnType<typeof finishedNotice>,
): SessionOutcome {
  if (delivery.status === "failed") return { kind: "failed", text: delivery.error ?? "" };
  if (delivery.status === "interrupted" || delivery.status === "cancelled")
    return { kind: "stopped", text: "" };
  if (notice?.state === "failed") return { kind: "failed", text: notice.quote ?? "" };
  if (notice?.state === "interrupted") return { kind: "stopped", text: "" };
  return { kind: "done", text: notice && !notice.error ? (notice.quote ?? "") : "" };
}
