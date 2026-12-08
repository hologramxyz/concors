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

function TeamBoard({ tasks }: { tasks: TeamView["tasks"] }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {(["todo", "working", "done"] as const).map((stage, i) => {
        const list = tasks.filter((t) => t.stage === stage);
        return (
          <section key={stage} className="min-w-0 rounded-xl bg-muted/40 p-3">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-medium">
              <span
                className={
                  "size-2 rounded-full " +
                  ["bg-muted-foreground", "bg-amber-500", "bg-emerald-500"][i]
                }
              />
              {["To do", "In progress", "Done"][i]}{" "}
              <span className="text-xs text-muted-foreground">{list.length}</span>
            </h3>
            <ul className="space-y-2">
              {list.map((t) => (
                <li
                  key={t.id}
                  className="rounded-lg border bg-card p-3 text-sm break-words shadow-xs"
                >
                  {t.title}
                </li>
              ))}
            </ul>
            {!list.length && <p className="text-xs text-muted-foreground">No tasks</p>}
          </section>
        );
      })}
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
    prs: "Team pull requests",
    dm: "New direct message",
    channel: "New channel",
    bot: "New bot",
    room: "Conversation",
  }[section];
  const pr = (url: string | null) =>
    !!url && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+\/?$/i.test(url);
  const links = data.data?.artifacts.filter((a) => pr(a.url) === (section === "prs")) ?? [];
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
          <TeamBoard tasks={data.data.tasks} />
          {!data.data.tasks.length && (
            <p className="text-sm text-muted-foreground">
              Ask a bot in a DM or channel to create the first task.
            </p>
          )}
        </>
      ) : section === "prs" || section === "artifacts" ? (
        <div className="grid gap-3">
          {links.map((a) => (
            <article key={a.id} className="rounded-lg border bg-card p-3">
              <h3 className="flex items-center gap-2 text-sm font-medium">
                {section === "prs" ? (
                  <GitPullRequest className="size-4" />
                ) : (
                  <Box className="size-4" />
                )}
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
              {section === "prs"
                ? "Ask a bot to share a GitHub pull request with the team."
                : "Ask a bot to publish a note or share a preview link."}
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
