import { useContext, useEffect, useState } from "react";
import {
  SUPERVISOR_EXPLAIN_CAPABILITY,
  supervisorExplainKey,
  type AgentInfo,
  type SupervisorExplainItem,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { stripMarkdown } from "./brief";

/**
 * How long the review waits for an explanation before showing what it shows without one. A little
 * past the daemon's own limit, so the daemon's answer, even a late failure, normally decides.
 */
export const EXPLANATION_WAIT_MS = 25_000;

/**
 * The Supervisor's pick for the item ("allow", "decline" or a question's choice), never "allow"
 * for a risky request, and whether it is safe or risky; from daemons that judge items.
 */
export interface Judged {
  pick?: string;
  risk?: "safe" | "risky";
  why?: string;
  /** For a question with no choices, the answer the Supervisor suggests; from newer daemons. */
  answer?: string;
}

export type Explanation =
  | { status: "pending" }
  | ({ status: "ready"; text: string } & Judged)
  /** None to show: the daemon has none, the call failed or took too long. */
  | ({ status: "failed" } & Judged)
  /** None on purpose: a question's would only have restated the question, its title. */
  | ({ status: "skipped" } & Judged);

/** Answers already had, by item, kept while the app is open, so stepping back shows them at once. */
const cache = new WeakMap<
  object,
  {
    answered: Map<string, Explanation>;
    asking: Map<string, Promise<Explanation>>;
  }
>();

/**
 * The daemon's written explanation of what an item waiting on the person is (see "explain"):
 * pending while it is written, then its text, or failed when there is none to show. Asked for once
 * per item; the daemon never asks its model twice either.
 */
export function useExplanation(agent: AgentInfo, item: SupervisorExplainItem): Explanation {
  const connection = useContext(TerminalConnectionContext);
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SUPERVISOR_EXPLAIN_CAPABILITY);
  const key = supervisorExplainKey(agent, item);
  // Session IDs can be restored on a second machine. Keep reviews tied to their connection.
  const [, refresh] = useState(0);
  const saved = connection && cache.get(connection);
  useEffect(() => {
    if (!connection || !supported || !key) return;
    const entries = cache.get(connection) ?? {
      answered: new Map<string, Explanation>(),
      asking: new Map<string, Promise<Explanation>>(),
    };
    cache.set(connection, entries);
    const { answered, asking } = entries;
    if (answered.has(key)) return;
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
            if (!explanation || explanation.key !== key) return { status: "failed" };
            const judged: Judged = {
              ...(explanation.pick && (explanation.pick !== "allow" || explanation.risk === "safe")
                ? { pick: explanation.pick }
                : {}),
              ...(explanation.risk ? { risk: explanation.risk } : {}),
              ...(explanation.why ? { why: explanation.why } : {}),
              ...(explanation.answer ? { answer: explanation.answer } : {}),
            };
            if (explanation.status === "skipped") return { status: "skipped", ...judged };
            return explanation.status === "ready" && explanation.text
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
          if (answered.size > 256) {
            const oldest = answered.keys().next().value;
            if (oldest !== undefined) answered.delete(oldest);
          }
          asking.delete(key);
          return value;
        });
      asking.set(key, request);
    }
    void request.then(() => {
      if (current) refresh((n) => n + 1);
    });
    return () => {
      current = false;
    };
  }, [connection, supported, key, agent.id]);
  if (!key || !supported) return { status: "failed" };
  return saved?.answered.get(key) ?? { status: "pending" };
}

/** The Supervisor's pick for a chat's waiting request, when it has one ("allow", "Blue"). */
export function pickOf(explanation: Explanation): string | undefined {
  return explanation.status === "pending" ? undefined : explanation.pick;
}

/**
 * The pick as the app says it: "My pick: allow", "My pick: decline", in lower case and with no full
 * stop, the same in the popup and under a Supervisor update. A question's choice keeps the agent's
 * own wording ("My pick: Blue"), only without a trailing stop.
 */
export function pickLine(pick: string): string {
  const said = pick.trim().replace(/\.+$/, "");
  return `My pick: ${/^(?:allow|decline)$/i.test(said) ? said.toLowerCase() : said}`;
}

/**
 * The generic sentences an explanation can say about any item: that it asks, or wants an OK, and
 * that it carries on once answered. They say nothing of the item itself.
 */
const FILLER = [
  /^it has a question for you\.?$/i,
  // The daemon's own line for a question asked before any work.
  /^it has a question for you before it starts\.?$/i,
  /^it wants your ok before it goes on\.?$/i,
  /^once you answer,? it carries on\.?$/i,
];

/** An explanation without its generic sentences: empty when it says nothing else. */
export function withoutFiller(text: string): string {
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !FILLER.some((filler) => filler.test(sentence.trim())))
    .join(" ")
    .trim();
}

/**
 * Text as plain paragraphs: Markdown's headings, list markers, quotes, emphasis, links and code
 * marks dropped, each paragraph's lines run together. A line that ends without a stop, such as a
 * list item, gets one where the next joins it, so items still read apart. What a card shows is a
 * few lines to read, never formatting.
 */
export function plainParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((block) =>
      block
        .split("\n")
        .filter((line) => !/^\s*(```|~~~|\|?\s*:?-{3,})/.test(line))
        .map((line) => stripMarkdown(line.trim()))
        .filter(Boolean)
        .map((line, index, lines) =>
          index < lines.length - 1 && !/[.!?:;,…]["'”’)]*$/.test(line) ? `${line}.` : line,
        )
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
}
