import { useContext, useState } from "react";
import { Check, Folder, Shield } from "lucide-react";
import type { AgentItem } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useBots } from "./use-bots";
import { accessCardIds, namesList } from "./bot-labels";

/**
 * A bot asking for the workspaces it needs, as a card in its chat. Allow grants what it asked
 * for; Change lets the person pick fewer first. The daemon posted the card; only this answer,
 * from the person's client, changes what the bot can reach. Once answered, the card is a line.
 */
export function BotAccessCard({ item }: { item: Pick<AgentItem, "id" | "title" | "text"> }) {
  const connection = useContext(TerminalConnectionContext);
  const ids = accessCardIds(item.id);
  const bot = useBots().find((b) => b.id === ids?.botId);
  const open = bot?.access && bot.access.id === ids?.accessId ? bot.access : null;
  const projects = connection?.workspace?.projects ?? [];
  const [changing, setChanging] = useState(false);
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open || !ids)
    return (
      <article
        aria-label={item.title}
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        {item.title === "Access allowed" ? (
          <Check className="size-4 shrink-0" aria-hidden="true" />
        ) : (
          <Shield className="size-4 shrink-0" aria-hidden="true" />
        )}
        <span className="min-w-0 break-words">{item.text}</span>
      </article>
    );
  const picked = chosen ?? open.projectIds;
  const names = open.projectIds.flatMap((id) => projects.find((p) => p.id === id)?.name ?? []);
  const answer = async (decision: "allow" | "decline", projectIds?: string[]) => {
    if (!connection) return;
    setBusy(true);
    setError(null);
    try {
      const result = await connection.requestBot(
        {
          kind: "access",
          botId: ids.botId,
          accessId: ids.accessId,
          decision,
          ...(projectIds ? { projectIds } : {}),
        },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not answer");
    } finally {
      setBusy(false);
    }
  };
  const ready = connection?.state.status === "ready" && !busy;
  return (
    <article
      aria-label="Access request"
      className="min-w-0 overflow-hidden rounded-xl border bg-card text-sm shadow-sm"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-3 px-3 py-2.5">
        <Shield className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium break-words">Access: see and steer {namesList(names)}</p>
          {open.reason && <p className="break-words text-muted-foreground">{open.reason}</p>}
        </div>
        {!changing && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button size="sm" disabled={!ready} onClick={() => void answer("allow")}>
              Allow
            </Button>
            <Button size="sm" variant="outline" disabled={!ready} onClick={() => setChanging(true)}>
              Change
            </Button>
          </div>
        )}
      </div>
      {changing && (
        <div className="flex flex-wrap items-center gap-1.5 border-t px-3 py-2.5">
          {projects.map((project) => {
            const on = picked.includes(project.id);
            return (
              <Button
                key={project.id}
                size="sm"
                type="button"
                variant={on ? "default" : "outline"}
                aria-pressed={on}
                onClick={() =>
                  setChosen(on ? picked.filter((id) => id !== project.id) : [...picked, project.id])
                }
              >
                <Folder aria-hidden="true" />
                {project.name}
              </Button>
            );
          })}
          <span className="ml-auto flex gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={!ready}
              onClick={() => void answer("decline")}
            >
              Decline
            </Button>
            <Button
              size="sm"
              disabled={!ready || !picked.length}
              onClick={() => void answer("allow", picked)}
            >
              Save
            </Button>
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className="border-t px-3 py-2 text-destructive">
          {error}
        </p>
      )}
    </article>
  );
}
