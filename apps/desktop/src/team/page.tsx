import { useState } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { Box, GitPullRequest, ExternalLink } from "lucide-react";
import { openExternal } from "@/tauri";
import { Button } from "@/components/ui/button";
import { describeAuthError } from "@/auth/auth-state";
import { TeamSettings, ConversationForm } from "./forms";
import { useTeam } from "./state";
import { TeamConversation } from "./conversation";
import type { TeamView } from "@concors/api-client";

const stages = [
  ["backlog", "Backlog", "bg-muted-foreground"],
  ["todo", "To do", "bg-slate-400"],
  ["working", "In progress", "bg-amber-500"],
  ["review", "In review", "bg-violet-400"],
  ["done", "Done", "bg-emerald-500"],
] as const;
function TeamBoard({ view }: { view: TeamView }) {
  const [layout, setLayout] = useState<"Board" | "List">("Board");
  return (
    <div className="space-y-4">
      <div className="inline-flex gap-1 rounded-md bg-muted p-1" aria-label="Task view">
        {(["Board", "List"] as const).map((v) => (
          <button
            type="button"
            key={v}
            className={
              "rounded px-2 py-1 text-xs " +
              (layout === v ? "bg-background shadow-xs" : "text-muted-foreground")
            }
            aria-pressed={layout === v}
            onClick={() => setLayout(v)}
          >
            {v}
          </button>
        ))}
      </div>
      <div
        className={layout === "Board" ? "flex items-start gap-3 overflow-x-auto pb-3" : "space-y-3"}
      >
        {stages.map(([stage, name, color]) => {
          const rows = view.tasks.filter((t) => t.stage === stage);
          return (
            <section
              key={stage}
              aria-label={name}
              className={
                layout === "Board" ? "min-w-44 flex-1 rounded-lg bg-muted/40 p-2" : "border-t py-2"
              }
            >
              <h3 className="flex items-center gap-2 px-1 py-2 text-sm font-medium">
                <span className={"size-2 rounded-full " + color} />
                {name}
                <span className="text-xs text-muted-foreground">{rows.length}</span>
              </h3>
              <ul className="space-y-1.5">
                {rows.map((t) => {
                  const bot = view.bots.find((b) => b.id === t.botId);
                  return (
                    <li key={t.id} className="rounded-md border bg-card p-2.5">
                      <strong className="text-sm font-medium break-words">{t.title}</strong>
                      {t.description && (
                        <p className="mt-1 text-xs whitespace-pre-wrap text-muted-foreground">
                          {t.description}
                        </p>
                      )}
                      {bot && (
                        <span className="mt-1 block text-xs text-muted-foreground">
                          @{bot.name}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
export function TeamPage({
  machine,
  workspace,
  allowCheckout = true,
}: {
  allowCheckout?: boolean;
  machine: string;
  workspace: WorkspaceSnapshot | null;
}) {
  const { home, team, data, place, go } = useTeam();
  const [error, setError] = useState("");
  if (home.error || data.error)
    return (
      <p role="alert" className="p-5">
        {describeAuthError(home.error ?? data.error)}
      </p>
    );
  const section = team ? place.section : "settings";
  if (section === "room" && team && data.data && place.room)
    return (
      <TeamConversation
        teamId={team.id}
        view={data.data}
        key={team.id + place.room + machine}
        id={place.room}
        machine={machine}
        workspace={workspace}
      />
    );
  const title = {
    settings: "Team settings",
    tasks: "Tasks",
    artifacts: "Artifacts",
    prs: "Pull requests",
    dm: "New direct message",
    channel: "New channel",
    bot: "New bot",
    room: "Conversation",
  }[section];
  const links = data.data?.artifacts ?? [];
  return (
    <section className="mx-auto max-w-6xl space-y-5 p-6" key={team?.id}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{title}</h2>
        {section === "dm" && (
          <Button variant="outline" onClick={() => go("bot")}>
            New bot
          </Button>
        )}
      </header>
      {section === "settings" ? (
        <TeamSettings allowCheckout={allowCheckout} />
      ) : !data.data ? (
        <p>Loading team…</p>
      ) : section === "tasks" ? (
        <>
          <TeamBoard view={data.data} />
          {!data.data.tasks.length && (
            <p className="text-sm text-muted-foreground">
              Ask a bot in a DM or channel to create the first task.
            </p>
          )}
        </>
      ) : section === "prs" ? (
        <ul className="divide-y rounded-lg border">
          {data.data.pulls.map((pr) => (
            <li key={pr.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 p-3 text-left hover:bg-muted"
                onClick={() =>
                  void openExternal(
                    "https://github.com/" + pr.repository + "/pull/" + pr.number,
                  ).catch((e) => setError(describeAuthError(e)))
                }
              >
                <GitPullRequest className="size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  <strong className="block text-sm">{pr.title}</strong>
                  <span className="text-xs text-muted-foreground">
                    {pr.repository} #{pr.number}
                  </span>
                </span>
                {pr.mergedAt && <span className="text-xs">Merged</span>}
                <ExternalLink className="size-3.5" />
              </button>
            </li>
          ))}
          {!data.data.pulls.length && (
            <li className="p-3 text-sm text-muted-foreground">
              Ask a bot to share a pull request with the team.
            </li>
          )}
        </ul>
      ) : section === "artifacts" ? (
        <div className="grid gap-3">
          {links.map((a) => (
            <article key={a.id} className="rounded-lg border bg-card p-3">
              <h3 className="flex items-center gap-2 text-sm font-medium">
                <Box className="size-4" />
                {a.title}
              </h3>
              {a.url && (
                <button
                  className="mt-2 inline-flex items-center gap-1 text-left text-xs break-all underline"
                  onClick={() =>
                    a.url && void openExternal(a.url).catch((e) => setError(describeAuthError(e)))
                  }
                >
                  {a.url}
                  <ExternalLink className="size-3 shrink-0" />
                </button>
              )}
              {a.body && <p className="mt-2 text-sm break-words whitespace-pre-wrap">{a.body}</p>}
            </article>
          ))}
          {!links.length && (
            <p className="text-sm text-muted-foreground">
              Ask a bot to publish a note or share a preview link.
            </p>
          )}
        </div>
      ) : section === "dm" || section === "channel" || section === "bot" ? (
        <ConversationForm key={section} mode={section} />
      ) : null}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
