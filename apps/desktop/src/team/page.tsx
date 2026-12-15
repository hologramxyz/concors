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

import { AgentBotPage } from "./agent-bot-page";
import { PersonalSpace } from "./provider";
import { TasksPage } from "./board";
import { ArtifactActions, ShareArtifactDialog, type ShareSource } from "./artifact-actions";
import { WorkScope } from "./work-scope";
import { Notice } from "@/components/ui/notice";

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
          ) : place.section === "bot" && place.solo ? (
            <>
              <PersonalTasks key={props.machine} {...props} />
              <PersonalSpace>
                <PersonalCreation key={props.machine} {...props} />
              </PersonalSpace>
            </>
          ) : place.section === "agent-bot" ? (
            <AgentBotPage key={place.room} {...props} />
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
        <p className="p-ds-6 text-fg-secondary">Loading…</p>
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
          <Users className="size-ds-icon-lg text-fg-secondary" />
          <h2 className="text-xl font-medium">
            {home.data.invitations.length ? "You’re invited to a team" : "Start a team"}
          </h2>
          <p className="text-ui text-fg-secondary">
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
        <p className="p-ds-6 text-fg-secondary">Loading {team.name}…</p>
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
  const { team, data, place } = useTeam();
  const shared = team && !place.solo;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        icon={<Box className="size-ds-icon-sm text-fg-secondary" />}
        title="Artifacts"
        selector={team && <WorkScope page="artifacts" />}
      />
      <div
        key={shared ? team.id : "personal"}
        className="min-h-0 flex-1 overflow-y-auto px-ds-gutter"
      >
        <div className="mx-auto max-w-ds-reading py-ds-gutter">
          {shared ? (
            <section aria-label="From the team">
              <h2 className="mb-ds-related px-ds-2 text-ui font-medium">From the team</h2>
              {data.data ? (
                <ArtifactList key={team.id} artifacts={data.data.artifacts} open={open} />
              ) : (
                !data.error && (
                  <p role="status" className="text-ui text-fg-secondary">
                    Loading shared artifacts…
                  </p>
                )
              )}
              {data.error != null && <ArtifactError retry={data.refresh} />}
            </section>
          ) : (
            <PersonalArtifacts open={open} />
          )}
        </div>
      </div>
    </div>
  );
}

function PersonalArtifacts({ open }: { open: string | undefined }) {
  const { solo, soloData, team, switchTeam } = useTeam();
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
        <Notice
          role="status"
          className="mb-ds-4 items-center"
          icon={<Check className="text-status-success-mark" aria-hidden="true" />}
          action={
            <Button size="md" variant="ghost" onClick={() => switchTeam(shared.id, "artifacts")}>
              View
            </Button>
          }
        >
          <span className="wrap-anywhere">Shared with {shared.name}</span>
        </Notice>
      )}
      <p className="mb-ds-6 text-ui text-fg-secondary">Previews running on this machine.</p>
      <RunningPreviews onShare={team ? (title) => share({ title }) : undefined} />
      {mine && mine.length > 0 && (
        <>
          <h2 className="mt-ds-section mb-ds-related px-ds-2 text-ui font-medium">
            From your bots
          </h2>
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
    <p role="alert" className="mt-ds-3 text-ui text-fg-secondary">
      {personal ? "Couldn’t load your bot artifacts." : "Couldn’t load shared artifacts."}
      <Button size="md" variant="ghost" onClick={() => void retry()}>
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
    <div className="@container space-y-px rounded-ds-lg bg-surface-raised p-ds-1">
      {artifacts.map((a) => {
        const url = a.url;
        return (
          <article key={a.id} className="rounded-ds-sm px-ds-3 py-ds-2">
            <div className="flex min-h-[36px] flex-wrap items-center gap-ds-1 @min-[420px]:gap-ds-3">
              {a.url ? (
                <Box className="hidden size-ds-icon-sm shrink-0 text-fg-secondary @min-[240px]:block" />
              ) : (
                <FileText className="hidden size-ds-icon-sm shrink-0 text-fg-secondary @min-[240px]:block" />
              )}
              <div className="min-w-0 basis-full @min-[240px]:flex-1">
                <h3 className="font-medium wrap-anywhere">{a.title}</h3>
                <p className={cn("truncate text-xs text-fg-secondary", a.url && "font-mono")}>
                  {a.url ?? a.body?.split("\n")[0]}
                </p>
              </div>
              {url ? (
                <>
                  <Button
                    size="md"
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
                  <Button size="md" variant="outline" onClick={() => void openExternal(url)}>
                    <ExternalLink />
                    <span className="sr-only @min-[420px]:not-sr-only">Open</span>
                  </Button>
                </>
              ) : (
                <Button
                  size="md"
                  variant="outline"
                  onClick={() => setReading(reading === a.id ? null : a.id)}
                >
                  {reading === a.id ? "Close" : "Read"}
                </Button>
              )}
              <ArtifactActions artifact={a} personal={personal} onShare={onShare} />
            </div>
            {reading === a.id && a.body && (
              <p className="mt-ds-2 text-ui wrap-anywhere whitespace-pre-wrap @min-[240px]:pl-7">
                {a.body}
              </p>
            )}
          </article>
        );
      })}
      {!artifacts.length && (
        <p className="px-ds-3 py-ds-2 text-ui text-fg-secondary">
          Nothing shared yet. Ask a bot to share a preview link or publish a note.
        </p>
      )}
    </div>
  );
}
