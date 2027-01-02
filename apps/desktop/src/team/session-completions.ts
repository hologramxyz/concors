import { ApiError, type TeamAction } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import { QUEUED_COMPLETION_CAPABILITY, type AgentItem } from "@concors/protocol";
import { z } from "zod";
import { api } from "@/auth/api";
import { mergeTurnStatus } from "@/agents/turn-status";
import { taskProgress } from "./task-progress";

const watchSchema = z.object({
  id: z.string().uuid(),
  machine: z.string(),
  project: z.string().uuid(),
  daemonId: z.string().uuid(),
  sessionId: z.string().uuid(),
});
type Watch = z.infer<typeof watchSchema>;

const watches = new Map<string, Watch>();
const sending = new Set<string>();
/** How often a chat that says nothing new still says its machine is there. */
const HEARTBEAT = 30_000;
const prefix = (user: string) => "concors:team-completion:" + encodeURIComponent(user) + ":";

function forget(key: string) {
  watches.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // Restricted WebViews can still deliver in memory.
  }
}

export function trackSessionCompletion(
  user: string,
  { id, machine, project }: TeamAction,
  daemonId: string,
  sessionId: string,
) {
  const watch = { id, machine, project, daemonId, sessionId };
  const key = prefix(user) + id;
  watches.set(key, watch);
  try {
    localStorage.setItem(key, JSON.stringify(watch));
  } catch {
    // Restricted WebViews can still deliver in memory.
  }
  return () => forget(key);
}

/** What another window of this app saved, which this one only loaded when it started. */
function saved(owner: string) {
  const found = new Map<string, Watch>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(owner)) continue;
      const watch = watchSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? "null"));
      if (watch.success && key === owner + watch.data.id) found.set(key, watch.data);
    }
  } catch {
    // Storage is optional.
  }
  return found;
}

/**
 * The instructions handed to chats on this machine whose turns are not yet reported. It includes
 * those another window handed over: the window where a note is changed is the one that ends the
 * old note's approval, whichever window delivered it.
 */
export function deliveredTo(user: string, machine: string) {
  const owner = prefix(user);
  return [...new Map([...saved(owner), ...watches])]
    .filter(([key, watch]) => key.startsWith(owner) && watch.machine === machine)
    .map(([, { id, sessionId }]) => ({ id, sessionId }));
}

export function resumeSessionCompletions(user: string, machine: string, c: DaemonConnection) {
  const owner = prefix(user);
  for (const [key, watch] of saved(owner)) watches.set(key, watch);
  let active = true;
  // The channel hears what each chat is doing, in fixed words and counts (task-progress.ts).
  const items = new Map<string, AgentItem[]>();
  const said = new Map<string, { key: string; at: number }>();
  const reporting = new Set<string>();
  const offItems = c.onAgent((event) => {
    if (event.type !== "agent.item") return;
    const { sessionId } = event.item;
    if ([...watches.values()].some((watch) => watch.sessionId === sessionId))
      items.set(sessionId, mergeTurnStatus(items.get(sessionId) ?? [], [event.item]));
  });
  async function report(key: string, { id, project, sessionId }: Watch) {
    const agent = c.agents.find((a) => a.id === sessionId);
    const progress = agent && taskProgress(agent, items.get(sessionId) ?? []);
    if (!progress || reporting.has(key)) return;
    const last = said.get(key);
    const next = JSON.stringify(progress);
    if (last && (last.at === Infinity || (last.key === next && Date.now() - last.at < HEARTBEAT)))
      return;
    reporting.add(key);
    try {
      await api.teamActionProgress(id, { machine, project, sessionId, ...progress });
      said.set(key, { key: next, at: Date.now() });
    } catch (error) {
      // An older server, or a task that has ended, wants no more of it. The result still goes.
      if (error instanceof ApiError && [400, 403, 404].includes(error.status))
        said.set(key, { key: next, at: Infinity });
    } finally {
      reporting.delete(key);
    }
  }
  async function deliver(key: string, watch: Watch) {
    if (sending.has(key)) return;
    sending.add(key);
    try {
      const { id, project, sessionId } = watch;
      const { outcome } = await c.requestAgent(
        { kind: "queue-completion", sessionId, id },
        crypto.randomUUID(),
      );
      if (!active || outcome.status !== "ok" || !outcome.queuedCompletion) return;
      const { status, result } = outcome.queuedCompletion;
      await api.teamSessionCompletion(id, {
        machine,
        project,
        sessionId,
        status,
        ...(result !== undefined ? { result } : {}),
      });
      forget(key);
    } catch (error) {
      if (error instanceof ApiError && [400, 403, 404, 409, 422].includes(error.status))
        forget(key);
    } finally {
      sending.delete(key);
    }
  }
  const check = () => {
    if (
      c.state.status !== "ready" ||
      !c.state.daemon.capabilities?.includes(QUEUED_COMPLETION_CAPABILITY)
    )
      return;
    for (const [key, watch] of watches)
      if (
        key.startsWith(owner) &&
        watch.machine === machine &&
        watch.daemonId === c.workspace?.machineId
      ) {
        void report(key, watch);
        void deliver(key, watch);
      }
  };
  check();
  const timer = setInterval(check, 2500);
  window.addEventListener("online", check);
  return () => {
    active = false;
    offItems();
    clearInterval(timer);
    window.removeEventListener("online", check);
  };
}
