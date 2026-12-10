import { useContext, useState } from "react";
import type { AgentInfo, AgentPending } from "@concors/protocol";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { supervisorExplainKey } from "@concors/protocol";
import { pickOf, useExplanation } from "./explanation";
import { quickAnswers } from "./quick-answers";

/** A question's choices as answer buttons; nothing for a question with no quick answer. */
export function QuickAnswer({
  agent,
  pending,
  className,
  emphasis = false,
  nowrap = false,
}: {
  agent: AgentInfo;
  pending: AgentPending;
  className?: string;
  /** Whether the Supervisor's pick is emphasised: only where "My pick" is said beside it. */
  emphasis?: boolean;
  /** Each choice on one line, where the choices show only when all of them fit on one. */
  nowrap?: boolean;
}) {
  const connection = useContext(TerminalConnectionContext);
  // The pick, only when it is this request's.
  const explanation = useExplanation(agent, "request");
  const pick =
    supervisorExplainKey(agent, "request") === `${agent.id}:${pending.id}`
      ? pickOf(explanation)
      : undefined;
  const [busy, setBusy] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const quick = quickAnswers(pending);
  if (!quick || !connection) return null;
  const ready = connection.state.status === "ready";
  const answer = async (label: string) => {
    setBusy(true);
    setError(null);
    try {
      const result = await connection.requestAgent(
        {
          kind: "respond",
          sessionId: agent.id,
          pendingId: pending.id,
          answers: { [quick.question.id]: [label] },
        },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      setAnswered(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not answer");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {quick.options.map((option) => (
        <Button
          key={option.label}
          size="xs"
          variant={emphasis && pick === option.label ? "secondary" : "outline"}
          // A full tap on a phone.
          className={cn("mobile-hit-area", nowrap && "whitespace-nowrap")}
          data-picked={(emphasis && pick === option.label) || undefined}
          disabled={busy || answered || !ready}
          onClick={() => void answer(option.label)}
        >
          {option.label}
        </Button>
      ))}
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
