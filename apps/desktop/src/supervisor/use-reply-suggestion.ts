import { useContext, useEffect, useMemo, useState } from "react";
import {
  SUPERVISOR_QUICK_CAPABILITY,
  SUPERVISOR_STATUS_CAPABILITY,
  type AgentItem,
} from "@concors/protocol";
import { useAgents } from "@/agents/context";
import type { ComposerSuggestion } from "@/agents/composer-extras";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { latestStatus, replySuggestion, suggestKey } from "./reply-suggestion";

/** How long the conversation stays still before the model's next message is asked for again. */
const SETTLE_MS = 400;

/**
 * The Supervisor's one reply-box suggestion, from its conversation's loaded items (see
 * `replySuggestion`). The model's next message comes from the daemon ("suggest"), asked for again
 * whenever the status, a waiting item or the conversation changes; without it, the box's own prompt.
 * An "Allow…" or "Decline…" suggestion sent unchanged does its action: the daemon records the words
 * as the person's message and answers exactly what it names, by the fixed rules.
 */
export function useReplySuggestion(
  items: readonly AgentItem[],
  /** The open workspaces, whose chats Overview lists. */
  open?: ReadonlySet<string>,
): ComposerSuggestion | null {
  const connection = useContext(TerminalConnectionContext);
  const agents = useAgents();
  const capabilities =
    connection?.state.status === "ready" ? (connection.state.daemon.capabilities ?? []) : [];
  const statusReady = capabilities.includes(SUPERVISOR_STATUS_CAPABILITY);
  const quickReady = capabilities.includes(SUPERVISOR_QUICK_CAPABILITY);
  const key = useMemo(() => suggestKey(items, agents), [items, agents]);
  const [suggested, setSuggested] = useState<{ key: string; next?: string } | null>(null);
  // The suggestion the person dismissed with Escape, until the suggestion itself changes.
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    if (!connection || !quickReady) return;
    let live = true;
    const timer = setTimeout(() => {
      void connection
        .requestSupervisor({ kind: "suggest" }, crypto.randomUUID())
        .then((result) => {
          const read = result.outcome.status === "ok" ? result.outcome.suggestions : undefined;
          if (live)
            setSuggested(
              read?.status === "ready" && read.next ? { key, next: read.next } : { key },
            );
        })
        .catch(() => {
          if (live) setSuggested({ key });
        });
    }, SETTLE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [connection, quickReady, key]);
  // Only what was written for this state: an older answer may be about what was answered since.
  const next = suggested?.key === key ? suggested.next : undefined;
  const suggestion = useMemo(
    () =>
      statusReady && quickReady ? replySuggestion(latestStatus(items), agents, next, open) : null,
    [items, agents, next, statusReady, quickReady, open],
  );
  if (!suggestion || !connection || dismissed === suggestion.text) return null;
  const action = suggestion.action;
  return {
    text: suggestion.text,
    dismiss: () => setDismissed(suggestion.text),
    ...(action
      ? {
          act: async (said: string) => {
            const result = await connection.requestSupervisor(
              action.kind === "allow"
                ? { kind: "allow-all", itemId: action.statusId, said }
                : {
                    kind: "decline-item",
                    itemId: action.statusId,
                    entryId: action.entryId,
                    said,
                  },
              crypto.randomUUID(),
            );
            if (result.outcome.status === "error") throw new Error(result.outcome.message);
          },
        }
      : {}),
  };
}
