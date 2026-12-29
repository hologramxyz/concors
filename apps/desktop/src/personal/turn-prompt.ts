import { useContext, useEffect, useState } from "react";
import type { AgentInfo, AgentItem } from "@concors/protocol";
import type { DaemonConnection } from "@concors/daemon-client";
import { useConversation } from "@/agents/conversation";
import { TerminalConnectionContext } from "@/terminal/connection-context";

/**
 * Asks the machine for the message that started a turn, however far back it is. The message index
 * jumps from one sent message to the one before, so a long turn's steps are never paged through.
 * Messages sent while the turn ran belong to it too, so this goes back until another turn's shows.
 */
export async function findTurnPrompt(
  request: Pick<DaemonConnection, "requestAgent">["requestAgent"],
  sessionId: string,
  turnId: string,
): Promise<AgentItem | undefined> {
  const listed = await request({ kind: "list-messages", sessionId }, crypto.randomUUID());
  if (listed.outcome.status === "error") throw new Error(listed.outcome.message);
  const index = listed.outcome.messageIndex;
  let first: AgentItem | undefined;
  let next = index?.messages.at(-1);
  while (next) {
    const page = await request(
      { kind: "read", sessionId, before: next.position + 1 },
      crypto.randomUUID(),
    );
    if (page.outcome.status === "error") throw new Error(page.outcome.message);
    const { items } = page.outcome.conversation;
    const sent = items.filter((item) => item.kind === "user");
    first = sent.find((item) => item.turnId === turnId) ?? first;
    if (sent.some((item) => item.turnId !== turnId)) return first;
    const start = items[0]?.position ?? 0;
    next = index?.messages.findLast((message) => message.position < start);
  }
  return index?.hasMore ? undefined : first;
}

/**
 * The turn's first loaded message. Rows that start inside the turn may only hold one sent later in
 * it, so when the machine can be asked for the first one, that is left to `findTurnPrompt`.
 */
export function loadedTurnPrompt(
  items: AgentItem[],
  turnId: string | null | undefined,
  { hasEarlier, canAsk }: { hasEarlier: boolean; canAsk: boolean },
): AgentItem | undefined {
  if (canAsk && hasEarlier && items[0]?.turnId === turnId) return undefined;
  return items.find((item) => item.turnId === turnId && item.kind === "user");
}

/**
 * The message that started the agent's latest turn, from the loaded chat when it is there. `looking`
 * is true until the chat or the machine answers. When neither could, `failed` is true and `find`
 * asks again.
 */
export function useTurnPrompt(agent: AgentInfo) {
  const connection = useContext(TerminalConnectionContext);
  const { items, ready, hasEarlier, error } = useConversation(agent.id);
  const { id, turnId, historyRevision = 0 } = agent;
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes("agent-message-navigation");
  const loaded = loadedTurnPrompt(items, turnId, { hasEarlier, canAsk: supported });
  const missing = ready && !loaded && supported;
  const key = `${id} ${turnId} ${historyRevision}`;
  const [found, setFound] = useState<{
    key: string;
    item?: AgentItem | undefined;
    failed?: boolean;
  }>();
  useEffect(() => {
    if (!connection || !missing || !turnId) return;
    let disposed = false;
    // `ready` precedes the workspace snapshot, and requests are refused until it arrives.
    let requested = false;
    const off = connection.subscribeWorkspace(() => {
      if (requested) return;
      requested = true;
      findTurnPrompt((...args) => connection.requestAgent(...args), id, turnId).then(
        (item) => {
          if (!disposed) setFound({ key, item });
        },
        () => {
          if (!disposed) setFound({ key, failed: true });
        },
      );
    });
    return () => {
      disposed = true;
      off();
    };
  }, [connection, missing, id, turnId, key]);
  const current = found?.key === key ? found : undefined;
  const prompt = loaded ?? current?.item;
  const find = async () => {
    if (prompt || !connection || !turnId) return prompt;
    const item = await findTurnPrompt((...args) => connection.requestAgent(...args), id, turnId);
    setFound({ key, item });
    return item;
  };
  const failed = !prompt && (!!current?.failed || (supported && !!turnId && !ready && !!error));
  const looking = supported && !!turnId && !prompt && !failed && !current;
  return { prompt, looking, failed, find };
}
