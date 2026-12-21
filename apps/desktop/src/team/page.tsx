import { EmptyState } from "@/components/ui/empty-state";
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
import { RunningPreviews } from "@/host/running-previews";
import { ConversationDialog } from "./forms";
import { TeamHeader } from "./parts";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { manualBoardsEnabled, TeamBindingContext, useTeam } from "./state";

import { BotDock } from "./bot-dock";
import { AgentBotPage } from "./agent-bot-page";
import { PersonalSpace } from "./provider";
import { TasksPage } from "./board";
import { ArtifactActions, ShareArtifactDialog, type ShareSource } from "./artifact-actions";
import { Notice } from "@/components/ui/notice";
import { Select, SelectOption } from "@/components/ui/select";

type PageProps = PersonalWorkspace & { machine: string };

function useBinding(props: PageProps) {
  const connection = useContext(TerminalConnectionContext);
  return props.machine &&
    props.workspace &&
    connection?.state.status === "ready" &&
    connection.workspace?.machineId === props.workspace.machineId
    ? { machine: props.machine, daemonId: props.workspace.machineId }
    : null;
}

// The dock shares the active machine binding even outside the Teams route.
export function WorkspaceBotDock({ teamPage, ...props }: PageProps & { teamPage: boolean }) {
  const { place } = useTeam();
  const binding = useBinding(props);
  return (
    <TeamBindingContext value={binding}>
      <BotDock {...props} tasks={teamPage && place.section === "personal"} />
    </TeamBindingContext>
  );
}

export function TeamPage(props: PageProps) {
  const { place, activeTeam } = useTeam();
  const binding = useBinding(props);
  return (
    <TeamBindingContext value={binding}>
      <div data-team-page className="relative h-full">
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
          <ArtifactsPage key={JSON.stringify([activeTeam?.id, place.item])} open={place.item} />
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
  const { activeTeam, data, solo, soloData, team, switchWorkspace, goSolo } = useTeam();
  const [filter, setFilter] = useState("all");
  const sharedVisible = !!activeTeam && (filter === "all" || filter === "team");
  const mineVisible = !!solo && (filter === "all" || filter === "mine");
  const previewsVisible = filter !== "team";
  const artifacts = [
    ...(mineVisible ? (soloData.data?.artifacts ?? []) : []).map((item) => ({
      item,
      personal: true,
    })),
    ...(sharedVisible ? (data.data?.artifacts ?? []) : []).map((item) => ({
      item,
      personal: false,
    })),
  ];
  const loading =
    (mineVisible && !soloData.data && !soloData.error) ||
    (sharedVisible && !data.data && !data.error);
  const failed = (sharedVisible && data.error != null) || (mineVisible && soloData.error != null);
  const fleet = useFleet();
  const [sharing, setSharing] = useState<ShareSource | null>(null);
  const [shared, setShared] = useState<{ id: string; name: string } | null>(null);
  const share = (source: ShareSource) => {
    setShared(null);
    setSharing(source);
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader icon={<Box className="size-ds-icon-sm text-fg-secondary" />} title="Artifacts">
        <Select aria-label="Filter artifacts" value={filter} onValueChange={setFilter}>
          <SelectOption value="all">All</SelectOption>
          {activeTeam && <SelectOption value="mine">Mine</SelectOption>}
          {activeTeam && <SelectOption value="team">Team</SelectOption>}
          <SelectOption value="previews">Previews</SelectOption>
        </Select>
      </TeamHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-ds-gutter">
        <div className="group/artifacts mx-auto flex min-h-full max-w-ds-reading flex-col py-ds-gutter">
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
          {/* One card for all of them. Each part draws nothing until it has a row, so the card and
              the empty page follow the rows themselves. */}
          <div className="space-y-px rounded-ds-lg bg-surface-raised group-has-[[data-artifact]]/artifacts:p-ds-1">
            {previewsVisible &&
              (fleet?.sources.filter((source) => !source.indexed) ?? [undefined]).map((source) => (
                <MachineScope key={source?.host.machineId ?? "current"} source={source}>
                  <RunningPreviews
                    machine={
                      source && fleet && fleet.sources.length > 1 ? source.host.label : undefined
                    }
                    onShare={team ? (title) => share({ title }) : undefined}
                  />
                </MachineScope>
              ))}
            {previewsVisible &&
              fleet?.sources.map(({ host, index }) =>
                index?.previews?.length ? (
                  <section data-artifact="" key={host.machineId}>
                    <button
                      type="button"
                      className="w-full rounded-ds-sm px-ds-3 py-ds-2 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
                      onClick={() =>
                        fleet.visit(host, { kind: "teams", then: () => goSolo("artifacts") })
                      }
                    >
                      {index.previews.map((preview) => (
                        <span className="flex min-w-0 gap-ds-2" key={preview.port}>
                          <span className="truncate font-medium">{preview.name}</span>
                          <span className="text-fg-secondary tabular-nums">{preview.port}</span>
                        </span>
                      ))}
                      <span className="text-xs text-fg-secondary">Manage on {host.label}</span>
                    </button>
                  </section>
                ) : null,
              )}
            {artifacts.length > 0 && (
              <ArtifactList artifacts={artifacts} open={open} onShare={team ? share : undefined} />
            )}
          </div>
          {sharedVisible && data.error != null && <ArtifactError retry={data.refresh} />}
          {mineVisible && soloData.error != null && (
            <ArtifactError retry={soloData.refresh} personal />
          )}
          {!artifacts.length &&
            !failed &&
            (loading ? (
              <p
                role="status"
                className="text-ui text-fg-secondary group-has-[[data-artifact]]/artifacts:hidden"
              >
                Loading artifacts…
              </p>
            ) : (
              <EmptyState
                role="status"
                className="group-has-[[data-artifact]]/artifacts:hidden"
                icon={filter === "previews" ? <Globe /> : <Box />}
                title={filter === "previews" ? "No previews running" : "No artifacts yet"}
                description={
                  filter === "previews"
                    ? "Pages your projects serve show up here."
                    : "Ask a bot to share a preview link or publish a note."
                }
              />
            ))}
          {sharing && (
            <ShareArtifactDialog
              source={sharing}
              close={() => setSharing(null)}
              onShared={setShared}
            />
          )}
        </div>
      </div>
    </div>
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
  onShare,
  artifacts,
  open,
}: {
  onShare?: ((source: ShareSource) => void) | undefined;
  artifacts: { item: TeamView["artifacts"][number]; personal: boolean }[];
  open: string | undefined;
}) {
  // A note opened from a conversation is already open here.
  const [reading, setReading] = useState<string | null>(open ?? null);
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="@container space-y-px">
      {artifacts.map(({ item: a, personal }) => {
        const url = a.url;
        return (
          <article
            data-artifact=""
            key={(personal ? "mine:" : "team:") + a.id}
            className="rounded-ds-sm px-ds-3 py-ds-2"
          >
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
              <span className="text-xs text-fg-secondary">{personal ? "Private" : "Team"}</span>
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
              <ArtifactActions
                artifact={a}
                personal={personal}
                onShare={personal ? onShare : undefined}
              />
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
