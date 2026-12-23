import { ApiError, type TeamAction } from "@concors/api-client";
import { z } from "zod";
import { api } from "@/auth/api";

// A claim can run work. Only its idempotent final report may survive a restart.
const report = z.object({
  id: z.string().min(1),
  machine: z.string().min(1),
  project: z.string().min(1),
  state: z.enum(["done", "failed"]),
  sessionId: z.string().optional(),
  result: z.string().max(8000).optional(),
});
type Report = z.infer<typeof report>;
interface Pending {
  user: string;
  report: Report;
  sending: boolean;
}
const pending = new Map<string, Pending>();
const prefix = (user: string) => "concors:team-report:" + encodeURIComponent(user) + ":";
let activeUser: string | null = null;

function store({ user, report }: Pending, remove: boolean) {
  const key = prefix(user) + report.id;
  const read = report.result !== undefined;
  // Keep private excerpts only for this window. If it closes before delivery, the bot
  // still needs a final report to finish its turn, even without the contents of the read.
  if (read) {
    try {
      if (remove) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify(report));
    } catch {
      // The in-memory report still has the excerpt.
    }
  }
  try {
    if (remove) localStorage.removeItem(key);
    else {
      const saved = read
        ? { ...report, result: "The app closed before it could send the read result." }
        : report;
      localStorage.setItem(key, JSON.stringify(saved));
    }
  } catch {
    // A restricted WebView can still deliver from memory.
  }
}

function restore(user: string, storageName: "localStorage" | "sessionStorage") {
  try {
    const storage = window[storageName];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(prefix(user))) continue;
      try {
        const saved = report.parse(JSON.parse(storage.getItem(key) ?? "null"));
        if (key === prefix(user) + saved.id && !pending.has(saved.id))
          pending.set(saved.id, { user, report: saved, sending: false });
      } catch {
        // One corrupt entry must not block the other actions.
      }
    }
  } catch {
    // Storage is optional.
  }
}

export type Delivery = "waiting" | "rejected" | "sent";
type Update = (id: string, state: Report["state"], delivery: Delivery) => void;
let update: Update | undefined;

async function send(entry: Pending) {
  if (entry.sending) return;
  const { user, report } = entry;
  const { id, machine, project, state, result, sessionId } = report;
  entry.sending = true;
  let delivery: Delivery = "sent";
  try {
    await api.teamAction(id, machine, project, state, result, ...(sessionId ? [sessionId] : []));
  } catch (error) {
    // A missing action or a conflicting terminal state cannot be fixed by resending.
    delivery =
      error instanceof ApiError && [400, 403, 404, 409, 422].includes(error.status)
        ? "rejected"
        : "waiting";
  } finally {
    entry.sending = false;
  }
  if (delivery !== "waiting") {
    pending.delete(id);
    store(entry, true);
  }
  if (user === activeUser) update?.(id, state, delivery);
}

/** Preserve the machine outcome even when the server cannot acknowledge it yet. */
export async function reportAction(
  action: TeamAction,
  userId: string | undefined,
  state: Report["state"],
  result?: string,
  sessionId?: string,
) {
  const { id, machine, project } = action;
  const user = userId ?? activeUser;
  if (!user) {
    await api.teamAction(id, machine, project, state, result, ...(sessionId ? [sessionId] : []));
    return;
  }
  const entry = {
    user,
    report: { id, machine, project, state, result, sessionId },
    sending: false,
  };
  pending.set(id, entry);
  store(entry, false);
  if (user === activeUser) {
    update?.(id, state, "waiting");
    await send(entry);
  }
}

/** The Teams runner stays mounted across room, team and machine changes. */
export function resumeReports(user: string, onUpdate: Update) {
  activeUser = user;
  update = onUpdate;
  restore(user, "sessionStorage");
  restore(user, "localStorage");
  function retry() {
    for (const entry of pending.values()) if (entry.user === user) void send(entry);
  }
  for (const { user: owner, report } of pending.values())
    if (owner === user) onUpdate(report.id, report.state, "waiting");
  retry();
  const timer = setInterval(retry, 10_000);
  window.addEventListener("online", retry);
  return () => {
    activeUser = null;
    update = undefined;
    clearInterval(timer);
    window.removeEventListener("online", retry);
  };
}
