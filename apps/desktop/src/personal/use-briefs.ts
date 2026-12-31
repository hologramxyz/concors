import { useContext, useEffect, useEffectEvent, useState } from "react";
import { SUPERVISOR_BRIEFS_CAPABILITY, type SupervisorBrief } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import type { PersonalTask } from "./work";

/** Read saved replies in bounded batches. Never start a model or upload a chat to Teams. */
export function useBriefs(rows: readonly PersonalTask[]) {
  const connection = useContext(TerminalConnectionContext);
  const supported =
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes(SUPERVISOR_BRIEFS_CAPABILITY);
  const [loaded, setLoaded] = useState<{
    connection: typeof connection;
    byId: Map<string, SupervisorBrief>;
  }>();
  // Streaming tokens update the session revision constantly. Only changes to the turn or
  // its state should restart the read, otherwise long replies would keep delaying it.
  const key = rows
    .map(({ agent, stage }) =>
      [agent.id, agent.turnId, agent.status, stage === "Working"].join(" "),
    )
    .sort()
    .join("\n");
  const currentRows = useEffectEvent(() => rows);
  useEffect(() => {
    if (!connection || !supported || !key) return;
    let disposed = false;
    const entries = currentRows();
    const all = entries.map((row) => row.agent.id);
    const working = entries.filter((row) => row.stage === "Working").map((row) => row.agent.id);
    const daemon = connection;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh(ids: string[]) {
      for (let i = 0; i < ids.length && !disposed; i += 64) {
        try {
          const result = await daemon.requestSupervisor(
            { kind: "briefs", sessionIds: ids.slice(i, i + 64) },
            crypto.randomUUID(),
          );
          if (disposed || result.outcome.status !== "ok") return;
          const briefs = result.outcome.briefs ?? [];
          setLoaded((previous) => {
            const byId = new Map(previous?.connection === connection ? previous.byId : []);
            for (const brief of briefs) byId.set(brief.sessionId, brief);
            return { connection, byId };
          });
        } catch {
          // A disconnected daemon leaves the session titles and statuses usable.
          return;
        }
      }
      if (!disposed && working.length) timer = setTimeout(() => void refresh(working), 4000);
    }
    timer = setTimeout(() => void refresh(all), 150);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [connection, supported, key]);
  return supported && loaded?.connection === connection ? loaded.byId : undefined;
}
