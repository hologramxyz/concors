import { useState, type ReactNode } from "react";
import type { TeamView } from "@concors/api-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { Box, Check, Copy, ExternalLink, FileText, Users } from "lucide-react";
import { cn } from "cn";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import { openExternal } from "@/tauri";
import { TeamConversation } from "./conversation";
import { RunningPreviews } from "@/host/running-previews";
import { ConversationDialog, JoinWithCode } from "./forms";
import { TeamHeader } from "./parts";
import { TeamHeaderLeadingContext, useTeam } from "./state";

import { TasksPage } from "./board";

/** The team's part of the app: its board, artifacts and conversations. */
export function TeamPage({
  machine,
  workspace,
  sidebarToggle,
}: {
  machine: string;
  workspace: WorkspaceSnapshot | null;
  sidebarToggle?: ReactNode;
}) {
  return (
    <TeamHeaderLeadingContext.Provider value={sidebarToggle ?? null}>
      <div data-team-page className="h-full">
        <TeamPageBody machine={machine} workspace={workspace} />
      </div>
    </TeamHeaderLeadingContext.Provider>
  );
}

function TeamPageBody({
  machine,
  workspace,
}: {
  machine: string;
  workspace: WorkspaceSnapshot | null;
}) {
  const { user, home, team, data, place, go, openSettings } = useTeam();
  // Without an account there is no team, but this machine's previews still have a place.
  if (!user || (place.section === "artifacts" && !team))
    return <ArtifactsPage view={null} open={undefined} />;
  if (home.error || data.error)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <TeamHeader title="Teams" />
        <p role="alert" className="p-6">
          {describeAuthError(home.error ?? data.error)}
        </p>
      </div>
    );
  if (!home.data)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <TeamHeader title="Teams" />
        <p className="p-6 text-muted-foreground">Loading your team…</p>
      </div>
    );
  if (!team)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <TeamHeader title="Teams" />
        <div className="mx-auto flex min-h-0 max-w-md flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <Users className="size-6 text-muted-foreground" />
          <h2 className="text-lg font-semibold">
            {home.data.invitations.length ? "You’re invited to a team" : "Start a team"}
          </h2>
          <p className="text-ui text-muted-foreground">
            A team shares a task board, artifacts, channels and bots. Everyone keeps their own
            machines and chats.
          </p>
          <Button onClick={openSettings}>
            {home.data.invitations.length ? "See invitation" : "Create a team"}
          </Button>
          <div className="mt-4 w-full border-t pt-4">
            <p className="mb-2 text-left text-ui text-muted-foreground">
              Someone sent you an invite code?
            </p>
            <JoinWithCode />
          </div>
        </div>
      </div>
    );
  const section = place.section;
  const view = data.data;
  if (!view)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <TeamHeader title={team.name} />
        <p className="p-6 text-muted-foreground">Loading {team.name}…</p>
      </div>
    );
  if (section === "room" && place.room)
    return (
      <TeamConversation
        teamId={team.id}
        view={view}
        key={team.id + place.room + machine}
        id={place.room}
        machine={machine}
        workspace={workspace}
      />
    );
  // A new conversation or bot opens over the board, and the board stays behind it.
  const dialog =
    section === "dm" || section === "channel" || section === "bot" ? (
      <ConversationDialog key={section} mode={section} onClose={() => go("tasks")} />
    ) : null;
  return (
    <>
      {section === "artifacts" ? (
        <ArtifactsPage view={view} open={place.item} />
      ) : (
        <TasksPage key={team.id} view={view} teamId={team.id} />
      )}
      {dialog}
    </>
  );
}

function ArtifactsPage({ view, open }: { view: TeamView | null; open: string | undefined }) {
  // A note opened from a conversation is already open here.
  const [reading, setReading] = useState<string | null>(open ?? null);
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader icon={<Box className="size-4 text-muted-foreground" />} title="Artifacts" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-3 py-4 sm:px-6 sm:py-6">
          <p className="mb-5 text-ui text-muted-foreground">
            What chats make: previews running on this machine, and the links and notes your team’s
            bots share. A link opens with the access its own host requires.
          </p>
          <h2 className="mb-2 text-ui font-semibold">Yours</h2>
          <RunningPreviews />
          {view && <h2 className="mt-7 mb-2 text-ui font-semibold">From the team</h2>}
          {view && (
            <div className="divide-y overflow-hidden rounded-xl border">
              {view.artifacts.map((a) => {
                const url = a.url;
                return (
                  <article key={a.id} className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {a.url ? (
                        <Box className="size-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <FileText className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <div className="min-w-0 flex-1">
                        <h3 className="font-medium">{a.title}</h3>
                        <p
                          className={cn(
                            "truncate text-xs text-muted-foreground",
                            a.url && "font-mono",
                          )}
                        >
                          {a.url ?? a.body?.split("\n")[0]}
                        </p>
                      </div>
                      {url ? (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              await navigator.clipboard.writeText(url);
                              setCopied(a.id);
                              setTimeout(() => setCopied(null), 1500);
                            }}
                          >
                            {copied === a.id ? <Check /> : <Copy />}
                            {copied === a.id ? "Copied" : "Copy link"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void openExternal(url)}
                          >
                            <ExternalLink />
                            Open
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setReading(reading === a.id ? null : a.id)}
                        >
                          {reading === a.id ? "Close" : "Read"}
                        </Button>
                      )}
                    </div>
                    {reading === a.id && a.body && (
                      <p className="mt-3 rounded-lg bg-muted/50 px-3 py-2 text-ui whitespace-pre-wrap">
                        {a.body}
                      </p>
                    )}
                  </article>
                );
              })}
              {!view.artifacts.length && (
                <p className="px-4 py-3 text-ui text-muted-foreground">
                  Nothing shared yet. Ask a bot to share a preview link or publish a note.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
