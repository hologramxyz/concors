import { PersonalChannelPage } from "@/personal/channel-page";
import { useContext, useState, type ReactNode } from "react";
import type { TeamView } from "@concors/api-client";
import { PersonalTasks, type PersonalWorkspace } from "@/personal/tasks";
import { Box, Check, Copy, ExternalLink, FileText, Users } from "lucide-react";
import { cn } from "cn";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import { openExternal } from "@/tauri";
import { TeamConversation } from "./conversation";
import { RunningPreviews } from "@/host/running-previews";
import { ConversationDialog } from "./forms";
import { TeamHeader } from "./parts";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { TeamBindingContext, TeamHeaderLeadingContext, useTeam } from "./state";

import { PersonalSpace } from "./provider";
import { TasksPage } from "./board";
import { WorkScope } from "./work-scope";

export function TeamPage({
  sidebarToggle,
  ...props
}: PersonalWorkspace & { machine: string; sidebarToggle?: ReactNode }) {
  const { place } = useTeam();
  const connection = useContext(TerminalConnectionContext);
  const binding =
    props.machine &&
    props.workspace &&
    connection?.state.status === "ready" &&
    connection.workspace?.machineId === props.workspace.machineId
      ? { machine: props.machine, daemonId: props.workspace.machineId }
      : null;
  return (
    <TeamBindingContext value={binding}>
      <TeamHeaderLeadingContext.Provider value={sidebarToggle ?? null}>
        <div data-team-page className="h-full">
          {place.section === "personal" ? (
            <PersonalTasks key={props.machine} {...props} />
          ) : place.section === "personal-channel" ? (
            <PersonalChannelPage key={JSON.stringify([props.machine, place.room])} {...props} />
          ) : place.section === "artifacts" ? (
            <ArtifactsPage key={place.item} open={place.item} />
          ) : place.solo ? (
            <PersonalSpace>
              <TeamPageBody {...props} />
            </PersonalSpace>
          ) : (
            <TeamPageBody {...props} />
          )}
        </div>
      </TeamHeaderLeadingContext.Provider>
    </TeamBindingContext>
  );
}

function TeamPageBody(props: PersonalWorkspace & { machine: string }) {
  const { machine, workspace } = props;
  const { user, home, team, data, place, go, openSettings } = useTeam();
  if (!user) return null;
  const header =
    place.section === "tasks" ? (
      <TeamHeader title="Tasks" selector={<WorkScope page="tasks" />} />
    ) : (
      <TeamHeader title={place.solo ? "Personal" : (team?.name ?? "Teams")} />
    );
  if (home.error || data.error)
    return (
      <div className="flex h-full min-h-0 flex-col">
        {header}
        <p role="alert" className="p-6">
          {describeAuthError(home.error ?? data.error)}
        </p>
      </div>
    );
  if (!home.data)
    return (
      <div className="flex h-full min-h-0 flex-col">
        {header}
        <p className="p-6 text-muted-foreground">Loading…</p>
      </div>
    );
  if (!team && place.solo)
    return (
      <p role="alert" className="p-6">
        Personal conversations are unavailable.
      </p>
    );
  if (!team)
    return (
      <div className="flex h-full min-h-0 flex-col">
        {header}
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
        </div>
      </div>
    );
  const section = place.section;
  const view = data.data;
  if (!view)
    return (
      <div className="flex h-full min-h-0 flex-col">
        {header}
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
  if (section === "channel" || section === "bot") {
    return (
      <>
        <PersonalTasks key={machine} {...props} />
        <ConversationDialog key={section} mode={section} onClose={() => go("personal")} />
      </>
    );
  }
  return <TasksPage key={team.id} view={view} teamId={team.id} />;
}

function ArtifactsPage({ open }: { open: string | undefined }) {
  const { team, data, soloData, solo, place } = useTeam();
  const shared = team && !place.solo;
  const mine = solo && soloData.data?.artifacts;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        icon={<Box className="size-4 text-muted-foreground" />}
        title="Artifacts"
        selector={team && <WorkScope page="artifacts" />}
      />
      <div key={shared ? team.id : "personal"} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-3 py-4 sm:px-6 sm:py-6">
          {shared ? (
            <section aria-label="From the team">
              <h2 className="mb-2 text-ui font-semibold">From the team</h2>
              {data.data ? (
                <ArtifactList key={team.id} artifacts={data.data.artifacts} open={open} />
              ) : (
                !data.error && (
                  <p role="status" className="text-ui text-muted-foreground">
                    Loading shared artifacts…
                  </p>
                )
              )}
              {data.error != null && <ArtifactError retry={data.refresh} />}
            </section>
          ) : (
            <>
              <p className="mb-4 text-ui text-muted-foreground">
                Previews running on this machine.
              </p>
              <RunningPreviews />
              {mine && mine.length > 0 && (
                <>
                  <h2 className="mt-7 mb-2 text-ui font-semibold">From your bots</h2>
                  <ArtifactList artifacts={mine} open={open} />
                </>
              )}
              {solo && soloData.error != null && (
                <ArtifactError retry={soloData.refresh} personal />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ArtifactError({ personal, retry }: { personal?: boolean; retry: () => Promise<void> }) {
  return (
    <p role="alert" className="mt-3 text-ui text-muted-foreground">
      {personal ? "Couldn’t load your bot artifacts." : "Couldn’t load shared artifacts."}
      <Button size="sm" variant="ghost" onClick={() => void retry()}>
        Try again
      </Button>
    </p>
  );
}

function ArtifactList({
  artifacts,
  open,
}: {
  artifacts: TeamView["artifacts"];
  open: string | undefined;
}) {
  // A note opened from a conversation is already open here.
  const [reading, setReading] = useState<string | null>(open ?? null);
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="divide-y overflow-hidden rounded-xl border">
      {artifacts.map((a) => {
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
                <p className={cn("truncate text-xs text-muted-foreground", a.url && "font-mono")}>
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
                  <Button size="sm" variant="outline" onClick={() => void openExternal(url)}>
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
      {!artifacts.length && (
        <p className="px-4 py-3 text-ui text-muted-foreground">
          Nothing shared yet. Ask a bot to share a preview link or publish a note.
        </p>
      )}
    </div>
  );
}
