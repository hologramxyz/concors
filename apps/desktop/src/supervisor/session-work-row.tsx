import { useContext } from "react";
import { useAgents } from "@/agents/context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useMinuteClock } from "@/workspace/sidebar-rows";
import { BotWorkContext } from "./bot-rows";
import { SessionLinkContext } from "./session-link";
import { SessionRow } from "./session-row";
import { sessionKind } from "./session-state";
import type { WorkRow } from "./session-work";

/**
 * The work a bot sent from one reply group, a row per chat, stacked tight: each the shared session
 * row, live for a chat's latest piece of work and how it ended for an earlier one.
 */
export function SessionWorkRows({ rows }: { rows: readonly WorkRow[] }) {
  if (!rows.length) return null;
  return (
    <div data-session-work="" className="-mx-2 flex flex-col">
      {rows.map((row) => (
        <SessionWorkRow key={row.delivery.id} row={row} />
      ))}
    </div>
  );
}

function SessionWorkRow({ row }: { row: WorkRow }) {
  const { delivery, outcome } = row;
  const agent = useAgents().find((value) => value.id === delivery.sessionId);
  const work = useContext(BotWorkContext);
  const openSession = useContext(SessionLinkContext);
  const workspace = useContext(TerminalConnectionContext)?.workspace ?? null;
  const now = useMinuteClock();
  if (!agent) return null;
  const place =
    [...(workspace?.projects ?? []), ...(workspace?.closedProjects ?? [])].find(
      (project) => project.id === agent.projectId,
    )?.name ?? "";
  const review = work?.review ? () => work.review?.(agent.id) : undefined;
  return (
    <SessionRow
      as="div"
      rowData={{ "data-delivery-id": delivery.id }}
      agent={agent}
      // A reply belongs to a finished turn: while it works again, what it was asked stands in.
      update={sessionKind(agent) === "working" ? "" : row.reply}
      task={delivery.text}
      updatedAt={outcome ? delivery.updatedAt : agent.updatedAt}
      workspace={place}
      looks={workspace}
      now={now}
      onOpen={() => openSession?.(agent.id)}
      onReview={review}
      onAnswer={review}
      outcome={outcome}
      ask={
        work && {
          label: work.askHere.label,
          onAsk: () => work.askHere.onAsk(agent),
          canAsk: work.askHere.canAsk,
        }
      }
    />
  );
}
