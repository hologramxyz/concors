import { MachineScope } from "@/machines/fleet";
import { useFleet } from "@/machines/fleet-context";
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
import {
  manualBoardsEnabled,
  TeamBindingContext,
  TeamHeaderLeadingContext,
  useTeam,
} from "./state";

import { BotDock } from "./bot-dock";
import { AgentBotPage } from "./agent-bot-page";
import { PersonalSpace } from "./provider";
import { TasksPage } from "./board";
import { ArtifactActions, ShareArtifactDialog, type ShareSource } from "./artifact-actions";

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
        <div data-team-page className="relative h-full">
          {place.section === "personal" ? (
            <>
              <PersonalTasks {...props} />
              <BotDock {...props} />
            </>
          ) : place.section === "bot" && place.solo ? (
            <>
              <PersonalTasks {...props} />
              <PersonalSpace>
                <PersonalCreation key={props.machine} {...props} />
              </PersonalSpace>
            </>
          ) : place.section === "agent-bot" ? (
            <AgentBotPage key={JSON.stringify([props.machine, place.room])} {...props} />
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

function PersonalCreation(props: PersonalWorkspace) {
  const { go } = useTeam();
  return <ConversationDialog mode="bot" personalBot={props} onClose={() => go("personal")} />;
}

function TeamPageBody(props: PersonalWorkspace & { machine: string }) {
  const { machine, workspace } = props;
  const { user, home, team, data, place, go, openSettings } = useTeam();
  if (!user) return null;
  const header =
    manualBoardsEnabled && place.section === "tasks" ? (
      <TeamHeader title="Tasks" />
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
            A team shares artifacts, channels and bots. Everyone keeps their own machines and chats.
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
  if (manualBoardsEnabled && section === "tasks")
    return <TasksPage key={team.id} view={view} teamId={team.id} />;
  return <PersonalTasks key={machine} {...props} />;
}

function ArtifactsPage({ open }: { open: string | undefined }) {
  const { activeTeam, data } = useTeam();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader icon={<Box className="size-4 text-muted-foreground" />} title="Artifacts" />
      <div key={activeTeam?.id ?? "personal"} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-3 py-4 sm:px-6 sm:py-6">
          {activeTeam && (
            <section className="mb-6 border-b pb-6" aria-label="From the team">
              <h2 className="mb-2 text-ui font-semibold">From the team</h2>
              {data.data ? (
                <ArtifactList artifacts={data.data.artifacts} open={open} />
              ) : (
                !data.error && (
                  <p role="status" className="text-ui text-muted-foreground">
                    Loading shared artifacts…
                  </p>
                )
              )}
              {data.error != null && <ArtifactError retry={data.refresh} />}
            </section>
          )}
          {activeTeam && (
            <h2 className="mb-3 text-ui font-semibold">
              My artifacts{" "}
              <span className="ml-1 text-xs font-normal text-muted-foreground">Private</span>
            </h2>
          )}
          <PersonalArtifacts open={open} />
        </div>
      </div>
    </div>
  );
}

function PersonalArtifacts({ open }: { open: string | undefined }) {
  const { solo, soloData, team, switchWorkspace, goSolo } = useTeam();
  const fleet = useFleet();
  const mine = solo && soloData.data?.artifacts;
  const [sharing, setSharing] = useState<ShareSource | null>(null);
  const [shared, setShared] = useState<{ id: string; name: string } | null>(null);
  const share = (source: ShareSource) => {
    setShared(null);
    setSharing(source);
  };
  return (
    <>
      {shared && (
        <div
          role="status"
          className="mb-4 flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-ui"
        >
          <Check className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 wrap-anywhere">Shared with {shared.name}</span>
          <Button size="sm" variant="ghost" onClick={() => switchWorkspace(shared.id)}>
            View
          </Button>
        </div>
      )}
      {(fleet?.sources.filter((source) => !source.indexed) ?? [undefined]).map((source) => (
        <MachineScope key={source?.host.machineId ?? "current"} source={source}>
          <div className="mb-5">
            <p className="mb-3 text-ui text-muted-foreground">
              {source && fleet && fleet.sources.length > 1
                ? "Previews · " + source.host.label
                : "Previews running on this machine."}
            </p>
            <RunningPreviews onShare={team ? (title) => share({ title }) : undefined} />
          </div>
        </MachineScope>
      ))}
      {fleet?.sources.map(({ host, index }) =>
        index?.previews?.length ? (
          <section key={host.machineId} className="mt-5">
            <h3 className="mb-2 text-ui text-muted-foreground">Previews · {host.label}</h3>
            <button
              type="button"
              className="w-full rounded-lg border p-3 text-left text-ui hover:bg-muted"
              onClick={() => fleet.visit(host, { kind: "teams", then: () => goSolo("artifacts") })}
            >
              {index.previews.map((preview) => (
                <span className="block truncate" key={preview.port}>
                  {preview.name} · {preview.port}
                </span>
              ))}
              <span className="text-xs text-muted-foreground">Manage on {host.label}</span>
            </button>
          </section>
        ) : null,
      )}
      {mine && mine.length > 0 && (
        <>
          <h2 className="mt-7 mb-2 text-ui font-semibold">From your bots</h2>
          <ArtifactList personal artifacts={mine} open={open} onShare={team ? share : undefined} />
        </>
      )}
      {solo && soloData.error != null && <ArtifactError retry={soloData.refresh} personal />}
      {sharing && (
        <ShareArtifactDialog source={sharing} close={() => setSharing(null)} onShared={setShared} />
      )}
    </>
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
  personal = false,
  onShare,
  artifacts,
  open,
}: {
  personal?: boolean;
  onShare?: ((source: ShareSource) => void) | undefined;
  artifacts: TeamView["artifacts"];
  open: string | undefined;
}) {
  // A note opened from a conversation is already open here.
  const [reading, setReading] = useState<string | null>(open ?? null);
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="@container divide-y overflow-hidden rounded-xl border">
      {artifacts.map((a) => {
        const url = a.url;
        return (
          <article key={a.id} className="px-2 py-3 @min-[240px]:px-4">
            <div className="flex flex-wrap items-center gap-1 @min-[420px]:gap-3">
              {a.url ? (
                <Box className="hidden size-4 shrink-0 text-muted-foreground @min-[240px]:block" />
              ) : (
                <FileText className="hidden size-4 shrink-0 text-muted-foreground @min-[240px]:block" />
              )}
              <div className="min-w-0 basis-full @min-[240px]:flex-1">
                <h3 className="font-medium wrap-anywhere">{a.title}</h3>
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
                    <span className="sr-only @min-[420px]:not-sr-only">
                      {copied === a.id ? "Copied" : "Copy link"}
                    </span>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void openExternal(url)}>
                    <ExternalLink />
                    <span className="sr-only @min-[420px]:not-sr-only">Open</span>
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
              <ArtifactActions artifact={a} personal={personal} onShare={onShare} />
            </div>
            {reading === a.id && a.body && (
              <p className="mt-3 rounded-lg bg-muted/50 px-3 py-2 text-ui wrap-anywhere whitespace-pre-wrap">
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
