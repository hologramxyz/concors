import { EmptyState } from "@/components/ui/empty-state";
import { MachineIcon } from "@/machines/machine-icon";
import { MachineScope } from "@/machines/fleet";
import { useFleet } from "@/machines/fleet-context";
import { PersonalChannelPage } from "@/personal/channel-page";
import { useContext, useState } from "react";
import type { TeamView } from "@concors/api-client";
import { PersonalTasks, type PersonalWorkspace } from "@/personal/tasks";
import {
  Box,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  MessageSquare,
  Users,
} from "lucide-react";
import { cn } from "cn";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import { openExternal } from "@/tauri";
import { TeamConversation } from "./conversation";
import { RunningPreviews, type PreviewsFound } from "@/host/running-previews";
import { ConversationDialog } from "./forms";
import { TeamHeader } from "./parts";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { manualBoardsEnabled, TeamBindingContext, useTeam } from "./state";

import { AgentBotPage } from "./agent-bot-page";
import { PersonalSpace } from "./provider";
import { TasksPage } from "./board";
import { ArtifactActions, ShareArtifactDialog, type ShareSource } from "./artifact-actions";
import { Notice } from "@/components/ui/notice";

export function TeamPage(props: PersonalWorkspace & { machine: string }) {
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
      <div data-team-page className="h-full">
        {place.section === "personal" ? (
          <PersonalTasks {...props} />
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
        <p className="p-ds-6 text-fg-secondary">Loading…</p>
      </div>
    );
  if (!team && place.solo)
    return (
      <div className="flex h-full flex-col">
        <EmptyState role="alert" icon={<MessageSquare />} title="Personal chats are unavailable" />
      </div>
    );
  if (!team)
    return (
      <div className="flex h-full min-h-0 flex-col">
        {header}
        <EmptyState
          titleAs="h2"
          icon={<Users />}
          title={home.data.invitations.length ? "You’re invited to a team" : "Start a team"}
          description="A team shares artifacts, channels and bots."
          action={
            <Button size="xl" onClick={openSettings}>
              {home.data.invitations.length ? "See invitation" : "Create a team"}
            </Button>
          }
        />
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
  const { activeTeam, data } = useTeam();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader icon={<Box className="size-ds-icon-sm text-fg-secondary" />} title="Artifacts" />
      <div
        key={activeTeam?.id ?? "personal"}
        className="min-h-0 flex-1 overflow-y-auto px-ds-gutter"
      >
        <div className="mx-auto flex min-h-full max-w-ds-reading flex-col py-ds-gutter">
          {activeTeam ? (
            <section aria-label="From the team" className="flex flex-1 flex-col">
              <h2 className="mb-ds-related px-ds-2 text-ui font-medium">From the team</h2>
              {data.data ? (
                <ArtifactList artifacts={data.data.artifacts} open={open} />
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
  const { solo, soloData, team, switchWorkspace } = useTeam();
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
            <Button size="md" variant="ghost" onClick={() => switchWorkspace(shared.id)}>
              View
            </Button>
          }
        >
          <span className="wrap-anywhere">Shared with {shared.name}</span>
        </Notice>
      )}
      <Previews alone={!mine?.length} onShare={team ? (title) => share({ title }) : undefined} />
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

/** Each machine's previews under its name, or one empty page when no machine has any. */
function Previews({
  alone,
  onShare,
}: {
  /** The page has nothing else, so with no previews it is an empty page. */
  alone: boolean;
  onShare: ((name: string) => void) | undefined;
}) {
  const { goSolo } = useTeam();
  const fleet = useFleet();
  const [found, setFound] = useState<Record<string, PreviewsFound | null>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const live = fleet?.sources.filter((source) => !source.indexed) ?? [undefined];
  const indexed = fleet?.sources.filter((source) => source.index?.previews?.length) ?? [];
  const several = (fleet?.sources.length ?? 0) > 1;
  const machines = live.map((source) => {
    const key = source?.host.machineId ?? "current";
    const at = found[key];
    return { key, source, at, none: !!at && !at.loading && !at.shown };
  });
  const empty = alone && !indexed.length && machines.every((machine) => machine.none);
  const heading = (label: string, icon?: string | null, local = false) => (
    <h2 className="mb-ds-related flex min-w-0 items-center gap-ds-2 px-ds-2 text-ui font-medium">
      <MachineIcon local={local} icon={icon} className="size-ds-icon-sm text-fg-secondary" />
      <span className="truncate">{label}</span>
    </h2>
  );
  return (
    <>
      {!several && (
        <p className="mb-ds-6 text-ui text-fg-secondary">Previews running on this machine.</p>
      )}
      <div className={cn("space-y-ds-section", empty && "hidden")}>
        {machines.map(({ key, source }) => (
          <MachineScope key={key} source={source}>
            <div>
              {several &&
                source &&
                heading(source.host.label, source.icon, source.host.machineId === "local")}
              <RunningPreviews
                alone={empty}
                showAll={!!expanded[key]}
                onShowAll={(all) => setExpanded((current) => ({ ...current, [key]: all }))}
                onFound={(at) => setFound((current) => ({ ...current, [key]: at }))}
                onShare={onShare}
              />
            </div>
          </MachineScope>
        ))}
        {indexed.map(({ host, icon, index }) => (
          <section key={host.machineId} aria-label={`Previews on ${host.label}`}>
            {heading(host.label, icon)}
            <button
              type="button"
              className="w-full rounded-ds-lg bg-surface-raised px-ds-4 py-ds-3 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
              onClick={() => fleet?.visit(host, { kind: "teams", then: () => goSolo("artifacts") })}
            >
              {index?.previews?.map((preview) => (
                <span className="flex min-w-0 gap-ds-2" key={preview.port}>
                  <span className="truncate font-medium">{preview.name}</span>
                  <span className="text-fg-secondary tabular-nums">{preview.port}</span>
                </span>
              ))}
              <span className="text-xs text-fg-secondary">Manage on {host.label}</span>
            </button>
          </section>
        ))}
      </div>
      {empty && (
        <EmptyState
          icon={<Globe />}
          title="No previews running"
          description="Pages your projects serve show up here."
          secondary={machines.map(
            ({ key, source, at }) =>
              !!at?.more && (
                <Button
                  key={key}
                  size="xl"
                  variant="ghost"
                  // Whose previews they are, when there is more than one machine.
                  title={several ? source?.host.label : undefined}
                  aria-expanded={false}
                  onClick={() => setExpanded((current) => ({ ...current, [key]: true }))}
                >
                  {`Show ${at.more} more`}
                </Button>
              ),
          )}
        />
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
  if (!artifacts.length)
    return (
      <EmptyState
        icon={<Box />}
        title="Nothing shared yet"
        description="Ask a bot to share a preview link or publish a note."
      />
    );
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
    </div>
  );
}
