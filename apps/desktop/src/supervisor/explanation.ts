import { useContext, useEffect, useState } from "react";
import {
  SUPERVISOR_EXPLAIN_CAPABILITY,
  supervisorExplainKey,
  type AgentInfo,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";

/** How long the review waits for an explanation before showing what it shows without one. */
export const EXPLANATION_WAIT_MS = 20_000;

/**
 * The Supervisor's pick for the item ("allow", "decline" or a question's choice), never "allow"
 * for a risky request, and whether it is safe or risky; from daemons that judge items.
 */
export interface Judged {
  pick?: string;
  risk?: "safe" | "risky";
  why?: string;
}

export type Explanation =
  | { status: "pending" }
  | ({ status: "ready"; text: string } & Judged)
  /** None to show: the daemon has none, the call failed or took too long. */
  | ({ status: "failed" } & Judged)
  /** None on purpose: a question's would only have restated the question, its title. */
  | ({ status: "skipped" } & Judged);

/** Answers already had, by item, kept while the app is open, so stepping back shows them at once. */
const answered = new Map<string, Explanation>();
const asking = new Map<string, Promise<Explanation>>();

/**
 * The daemon's written explanation of what an item waiting on the person is (see "explain"):
 * pending while it is written, then its text, or failed when there is none to show. Asked for once
 * per item; the daemon never asks its model twice either.
 */
export function useExplanation(agent: AgentInfo): Explanation {
  const connection = useContext(TerminalConnectionContext);
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SUPERVISOR_EXPLAIN_CAPABILITY);
  const key = supervisorExplainKey(agent);
  const [shown, setShown] = useState<{ key: string | null; value: Explanation } | null>(null);
  useEffect(() => {
    if (!connection || !supported || !key || answered.has(key)) return;
    let current = true;
    let request = asking.get(key);
    if (!request) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      request = Promise.race([
        connection
          .requestSupervisor({ kind: "explain", sessionId: agent.id, key }, crypto.randomUUID())
          .then((result): Explanation => {
            const explanation =
              result.outcome.status === "ok" ? result.outcome.explanation : undefined;
            const judged: Judged = {
              ...(explanation?.pick ? { pick: explanation.pick } : {}),
              ...(explanation?.risk ? { risk: explanation.risk } : {}),
              ...(explanation?.why ? { why: explanation.why } : {}),
            };
            if (explanation?.status === "skipped") return { status: "skipped", ...judged };
            return explanation?.status === "ready" && explanation.text
              ? { status: "ready", text: explanation.text, ...judged }
              : { status: "failed", ...judged };
          }),
        new Promise<Explanation>((resolve) => {
          timer = setTimeout(() => resolve({ status: "failed" }), EXPLANATION_WAIT_MS);
        }),
      ])
        .catch((): Explanation => ({ status: "failed" }))
        .then((value) => {
          clearTimeout(timer);
          answered.set(key, value);
          asking.delete(key);
          return value;
        });
      asking.set(key, request);
    }
    void request.then((value) => {
      if (current) setShown({ key, value });
    });
    return () => {
      current = false;
    };
  }, [connection, supported, key, agent.id]);
  if (!key || !supported) return { status: "failed" };
  if (shown?.key === key) return shown.value;
  return answered.get(key) ?? { status: "pending" };
}

/** The Supervisor's pick for a chat's waiting request, when it has one ("allow", "Blue"). */
export function pickOf(explanation: Explanation): string | undefined {
  return explanation.status === "pending" ? undefined : explanation.pick;
}
