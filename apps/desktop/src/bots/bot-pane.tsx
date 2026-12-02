import { useContext, useMemo, useState, type ReactNode } from "react";
import {
  AtSign,
  Bot as BotIcon,
  Brain,
  Clock,
  FileText,
  MessageCircle,
  Trash2,
  User,
  Webhook,
} from "lucide-react";
import type { AgentInfo, Bot, BotNoise, BotRun } from "@concors/protocol";
import { cn } from "cn";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useAgents } from "@/agents/context";
import { FileTab } from "@/files/file-tab";
import { FileDocument } from "@/files/document";
import type { OpenFile } from "@/files/context";
import { Button } from "@/components/ui/button";
import { useDirectMessages } from "@/direct-messages/use-direct-messages";
import { ScheduleSelect } from "@/schedules/schedule-select";
import { useSchedules } from "@/schedules/use-schedules";
import { cadenceLabel, runLabel } from "@/schedules/schedule-labels";
import { shortAge } from "@/lib/format-date";
import { SupervisorClosedReferences, SupervisorReferences } from "@/supervisor/reference-context";
import { supervisorReferences } from "@/supervisor/reference-context";
import { closedChatIds } from "@/agents/closed-chats";
import { namesList } from "./bot-labels";

type BotTab = "chat" | "job" | "memory" | "runs";
const TABS: readonly { id: BotTab; label: string; icon: typeof FileText }[] = [
  { id: "chat", label: "Chat", icon: MessageCircle },
  { id: "job", label: "Job", icon: FileText },
  { id: "memory", label: "Memory", icon: Brain },
  { id: "runs", label: "Runs", icon: Clock },
];
/** Each bot chat's tab, kept while its pane comes and goes. */
const shownTabs = new Map<string, BotTab>();

const NOISE_LABELS: Record<BotNoise, string> = {
  mentions: "Only when @'d",
  low: "Low",
  medium: "Medium",
  high: "High",
};

/**
 * A bot's chat with its three files-and-history views beside it: Job (its instructions file),
 * Memory (its memory file) and Runs (its schedules, and who started each of its recent runs).
 * The chat is the ordinary one; @ mentions work in it as in Supervisor's.
 */
export function BotPane({
  bot,
  agent,
  children,
}: {
  bot: Bot;
  agent: AgentInfo;
  children: ReactNode;
}) {
  const [tab, setTabState] = useState<BotTab>(() => shownTabs.get(agent.id) ?? "chat");
  const setTab = (next: BotTab) => {
    shownTabs.set(agent.id, next);
    setTabState(next);
  };
  const connection = useContext(TerminalConnectionContext);
  const agents = useAgents();
  const workspace = connection?.workspace ?? null;
  const projectList = workspace?.projects,
    closedList = workspace?.closedProjects;
  const references = useMemo(
    () =>
      supervisorReferences(
        { projects: projectList ?? [], closedProjects: closedList },
        agents,
      ).filter((ref) => ref.id !== agent.id),
    [projectList, closedList, agents, agent.id],
  );
  const closedReferences = useMemo(
    () => closedChatIds({ projects: projectList ?? [] }, agents),
    [projectList, agents],
  );
  const { schedules } = useSchedules();
  const sessions = new Set(agents.filter((a) => a.botId === bot.id).map((a) => a.id));
  const own = (schedules ?? []).filter((s) => s.sessionId && sessions.has(s.sessionId));
  const waiting = bot.access ? 1 : 0;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-bot-pane={bot.id}>
      <div className="flex shrink-0 items-center px-3 pt-2">
        <div
          role="tablist"
          aria-label={`${bot.name} views`}
          className="inline-flex rounded-[calc(var(--radius-md)+(0.125rem+1px)*var(--concentric))] border bg-muted/50 p-0.5"
        >
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "mobile-hit-area flex h-7 items-center gap-1.5 rounded-md px-2.5 text-ui",
                tab === id
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {label}
              {id === "chat" && waiting > 0 && tab !== "chat" && (
                <span className="text-xs tabular-nums opacity-70">{waiting}</span>
              )}
            </button>
          ))}
        </div>
      </div>
      <SupervisorReferences value={references}>
        <SupervisorClosedReferences value={closedReferences}>
          <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", tab !== "chat" && "hidden")}>
            {children}
          </div>
        </SupervisorClosedReferences>
      </SupervisorReferences>
      {tab === "job" && (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <BotSettings bot={bot} />
          <BotFile bot={bot} path={bot.instructionsPath} />
        </div>
      )}
      {tab === "memory" && <BotFile bot={bot} path={bot.memoryPath} />}
      {tab === "runs" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="mx-auto max-w-chat space-y-6 text-ui">
            <section className="space-y-2">
              <h2 className="font-medium">Schedules</h2>
              {own.length ? (
                <ul className="divide-y rounded-lg border">
                  {own.map((schedule) => (
                    <li key={schedule.id} className="flex items-center gap-3 px-3 py-2">
                      <Clock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{schedule.name}</p>
                        <p className="flex flex-wrap gap-x-3 text-muted-foreground">
                          <span>{cadenceLabel(schedule.cadence)}</span>
                          {schedule.source === "agent" && <span>Created by agent</span>}
                          {!schedule.enabled && <span>Paused</span>}
                        </p>
                      </div>
                      {schedule.runs[0] && (
                        <span className="shrink-0 text-muted-foreground">
                          {runLabel[schedule.runs[0].status]}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">
                  No schedules yet. Ask {bot.name} to set one up.
                </p>
              )}
            </section>
            <section className="space-y-2">
              <h2 className="font-medium">Recent runs</h2>
              {bot.runs.length ? (
                <ul className="divide-y rounded-lg border">
                  {bot.runs.map((run) => (
                    <RunRow key={run.id} run={run} />
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">No runs yet.</p>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

const RUN_ICONS: Record<BotRun["source"], typeof User> = {
  you: User,
  mention: AtSign,
  schedule: Clock,
  webhook: Webhook,
  bot: BotIcon,
};
/** One run: who started it, and when. A wake-up the loop limit stopped says so. */
function RunRow({ run }: { run: BotRun }) {
  const Icon = RUN_ICONS[run.source];
  const who = run.source === "bot" ? `From ${run.label}` : run.source === "you" ? "You" : run.label;
  return (
    <li className="flex items-center gap-3 px-3 py-2" data-bot-run={run.source}>
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="truncate">{who}</p>
        {run.blocked && (
          <p className="text-muted-foreground">Stopped: bots woke it too often in the last hour</p>
        )}
      </div>
      <span className="shrink-0 text-muted-foreground tabular-nums">{shortAge(run.at)}</span>
    </li>
  );
}

/** A bot file, in the app's file view: Markdown shown as a page, editable as text. */
function BotFile({ bot, path }: { bot: Bot; path: string }) {
  const connection = useContext(TerminalConnectionContext);
  const workspace = connection?.workspace;
  const project = workspace?.projects.find((p) => p.id === bot.projectId);
  const file = useMemo<OpenFile | null>(
    () =>
      project && workspace
        ? {
            id: `bot:${bot.id}:${path}`,
            scope: `bot:${bot.id}`,
            projectId: project.id,
            directory: project.directory,
            path,
            location: { path },
            navigation: 0,
            document: new FileDocument({
              projectId: project.id,
              epoch: workspace.epoch,
              directory: project.directory,
              path,
            }),
          }
        : null,
    // A new document only when the file itself changes; edits live in the one made here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bot.id, path, project?.id, project?.directory, workspace?.epoch],
  );
  if (!file)
    return (
      <p className="p-6 text-ui text-muted-foreground">
        Open its home workspace to read this file.
      </p>
    );
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col pt-2">
      <FileTab file={file} />
    </div>
  );
}

/**
 * What the person sets on a bot, above its job: how often it speaks up, the workspaces it can
 * reach, whether only they may tag it in direct messages, and deleting it. Its name, home and harness were chosen when it was made.
 */
function BotSettings({ bot }: { bot: Bot }) {
  const connection = useContext(TerminalConnectionContext);
  const projects = connection?.workspace?.projects ?? [];
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const teamed = !!useDirectMessages();
  const update = async (operation: Parameters<NonNullable<typeof connection>["requestBot"]>[0]) => {
    if (!connection) return;
    setError(null);
    try {
      const result = await connection.requestBot(operation, crypto.randomUUID());
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change the bot");
    }
  };
  const reach =
    bot.scope === "all"
      ? "Every workspace"
      : namesList(bot.scope.flatMap((id) => projects.find((p) => p.id === id)?.name ?? []));
  return (
    <div className="flex shrink-0 flex-wrap items-end gap-4 px-4 pt-3 pb-1 text-ui">
      <div className="w-44">
        <ScheduleSelect
          label="Speaks up"
          value={bot.noise}
          placeholder="Choose"
          options={(Object.keys(NOISE_LABELS) as BotNoise[]).map((noise) => ({
            value: noise,
            label: NOISE_LABELS[noise],
          }))}
          onChange={(noise) =>
            void update({ kind: "update", botId: bot.id, expectedRevision: bot.revision, noise })
          }
        />
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <span>Can see and steer</span>
        <p className="flex h-8 items-center truncate">
          {bot.scope !== "all" && !bot.scope.length ? "Nothing yet" : reach}
        </p>
      </div>
      {/* In direct messages, so only for someone in a team; the machine refuses anyone else's
          tag, whatever an app shows. */}
      {teamed && (
        <label className="flex h-8 items-center gap-2">
          <input
            type="checkbox"
            role="switch"
            aria-label="Only I can tag this bot"
            checked={!!bot.onlyOwnerTags}
            onChange={(event) =>
              void update({
                kind: "update",
                botId: bot.id,
                expectedRevision: bot.revision,
                onlyOwnerTags: event.target.checked,
              })
            }
            className="mobile-setting-toggle size-4 shrink-0 accent-primary"
          />
          <span>Only I can tag this bot</span>
        </label>
      )}
      {confirming ? (
        <span className="flex items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            Keep it
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() =>
              void update({ kind: "delete", botId: bot.id, expectedRevision: bot.revision })
            }
          >
            Delete bot
          </Button>
        </span>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>
          <Trash2 aria-hidden="true" />
          Delete bot
        </Button>
      )}
      {error && (
        <p role="alert" className="w-full text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
