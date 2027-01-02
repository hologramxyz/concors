import { useCallback, useContext, useEffect, useRef, useState } from "react";
import type { BotJob, TeamView, UpdateBotJob } from "@concors/api-client";
import { BOT_JOB_CAPABILITY, QUEUED_COMPLETION_CAPABILITY } from "@concors/protocol";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Field, fieldColumns, fieldStack } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectOption } from "@/components/ui/select";
import { useFleet } from "@/machines/fleet-context";
import { apiCache } from "@/data/api-resource";
import { useTeam } from "./state";
import { jobLabels, terminalJob } from "./job-control";
import { heldByQueue } from "./ended-bot-work";
import { HostJobsContext } from "./host-jobs";
import { useProviders } from "./use-share-providers";
import { useShareAction } from "./use-share-action";
import { money } from "./credits";
import { BotAvatar } from "./avatars";
import { NeedsYouPill } from "@/personal/needs-you-pill";
import { JobRequests, ReadOnlyRequest } from "./job-request";

interface Scope {
  teamId: string;
  roomId: string;
  threadId: string;
}
type Bot = TeamView["bots"][number];
interface SessionTarget {
  sessionId: string;
  machineId: string;
  projectId: string;
  provider: string;
  providerName: string;
  title: string;
  teams: Map<string, string>;
  audience: string;
}

export function NewRequest({
  scope,
  bots,
  initial,
  close,
  refresh,
}: {
  scope: Scope | SessionTarget;
  bots: Bot[];
  /** The bot already chosen on the way here, so the form opens on it. */
  initial?: string | undefined;
  close: () => void;
  refresh: () => void;
}) {
  const { home, activeTeam } = useTeam();
  const target = "sessionId" in scope ? scope : null;
  const fleet = useFleet();
  const providers = useProviders(target ? null : fleet);
  const { run, busy, error } = useShareAction();
  const [botId, pick] = useState(initial ?? bots[0]?.id);
  const [machineId, selectMachine] = useState<string>();
  const [projectId, selectProject] = useState<string>();
  const [provider, selectProvider] = useState<string>();
  const [goal, setGoal] = useState(target?.title.slice(0, 1200) ?? "");
  const [doneWhen, setDone] = useState("");
  const [limit, changeLimit] = useState(target && home.data?.botJobContinuation ? 3 : 1);
  const retry = useRef({ key: "", id: "" });
  const machines =
    fleet?.sources.filter(
      (s) =>
        !s.indexed &&
        s.canEdit &&
        s.connection.state.status === "ready" &&
        s.connection.state.daemon.capabilities?.includes(QUEUED_COMPLETION_CAPABILITY) &&
        s.connection.state.daemon.capabilities.includes(BOT_JOB_CAPABILITY) &&
        s.connection.workspace?.projects.length,
    ) ?? [];
  const machine = target
    ? machines.find(
        (s) =>
          s.host.machineId === target.machineId &&
          s.agents.some(
            (a) =>
              a.id === target.sessionId &&
              a.projectId === target.projectId &&
              a.provider === target.provider,
          ),
      )
    : (machines.find((s) => s.host.machineId === (machineId ?? fleet?.focused)) ??
      (!machineId ? machines[0] : undefined));
  const c = machine?.connection.transport;
  const agents = c
    ? (providers.get(c)?.agents.filter((id) => id === "codex" || id === "claude") ?? [])
    : [];
  const agent = target?.provider ?? agents.find((id) => id === (provider ?? agents[0]));
  const projects = machine?.connection.workspace?.projects ?? [];
  const project = projects.find(
    (p) => p.id === (target?.projectId ?? projectId ?? projects[0]?.id),
  );
  const bot = bots.find((b) => b.id === botId);
  const maxSteps = home.data?.botJobContinuation ? limit : 1;
  const followUps = home.data?.botJobContinuation && (
    <Field label="Automatic follow-ups">
      <Select size="lg" value={String(maxSteps)} onValueChange={(v) => changeLimit(Number(v))}>
        {[1, 2, 3, 4].map((n) => (
          <SelectOption key={n} value={String(n)}>
            {n === 1 ? "Off" : "Up to " + (n - 1)}
          </SelectOption>
        ))}
      </Select>
    </Field>
  );
  const submit = async () => {
    if (!bot || !machine || !project || !agent || !goal.trim() || !doneWhen.trim()) return;
    const body = {
      botId: bot.id,
      machineId: machine.host.machineId,
      projectId: project.id,
      provider: agent,
      goal: goal.trim(),
      doneWhen: doneWhen.trim(),
      maxSteps,
      autoContinue: maxSteps > 1,
    };
    const key = JSON.stringify([body, target?.sessionId]);
    if (key !== retry.current.key) retry.current = { key, id: crypto.randomUUID() };
    const request = { ...body, id: retry.current.id };
    if ("sessionId" in scope) {
      const team = scope.teams.get(bot.id);
      if (!team) return;
      await api.assignSession(team, { ...request, sessionId: scope.sessionId });
    } else if (agent === "codex" || agent === "claude")
      await api.startBotJob(scope.teamId, {
        ...request,
        provider: agent,
        roomId: scope.roomId,
        threadId: scope.threadId,
      });
    else return;
    await refresh();
    close();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{target ? "Assign to bot" : "Ask a bot"}</DialogTitle>
          <DialogDescription>
            {target ? (
              <>
                <span className="block truncate">
                  {project?.name} · {target.providerName} · {machine?.host.label}
                </span>
                <span className="mt-ds-1 block text-xs">{target.audience}</span>
              </>
            ) : (
              "The channel can see your request and progress. The coding chat stays private until you share it."
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className={fieldStack}>
          <div className={target && followUps ? fieldColumns : undefined}>
            <Field label={target ? "Assign to" : "Bot"}>
              <Select size="lg" value={bot?.id ?? ""} onValueChange={pick}>
                {bots.map((b) => {
                  const suffix =
                    target && bots.some((other) => b.id !== other.id && b.name === other.name)
                      ? target.teams.get(b.id) === activeTeam?.id
                        ? activeTeam?.name
                        : "Personal"
                      : null;
                  return (
                    <SelectOption key={b.id} value={b.id} textValue={b.name}>
                      <span className="flex min-w-0 items-center gap-ds-2">
                        <BotAvatar name={b.name} appearance={b.appearance} size={20} />
                        <span className="truncate">{b.name}</span>
                        {/* Plain text, not a badge: the chosen row is copied into the select's field,
                            where a badge's text falls under 4.5:1. A team's name can be long, so it
                            takes at most half the row and the bot's name keeps the rest. */}
                        {suffix && (
                          <span className="max-w-1/2 truncate text-xs text-fg-secondary">
                            {suffix}
                          </span>
                        )}
                      </span>
                    </SelectOption>
                  );
                })}
              </Select>
            </Field>
            {target && followUps}
          </div>
          <Field label="Goal">
            <Textarea
              autoFocus
              className="max-h-32 min-h-12 resize-none"
              value={goal}
              maxLength={1200}
              placeholder="Fix the failing checkout test"
              onChange={(e) => setGoal(e.currentTarget.value)}
            />
          </Field>
          <Field label="Done when">
            <Textarea
              className="max-h-32 min-h-12 resize-none"
              value={doneWhen}
              maxLength={600}
              placeholder="The checkout tests pass on both browsers."
              onChange={(e) => setDone(e.currentTarget.value)}
            />
          </Field>
          {!target && (
            <div className={fieldColumns}>
              <Field label="Machine">
                <Select
                  value={machine?.host.machineId ?? ""}
                  onValueChange={(id) => {
                    selectMachine(id);
                    selectProject(undefined);
                    selectProvider(undefined);
                  }}
                  disabled={!machines.length}
                >
                  {machines.map((m) => (
                    <SelectOption key={m.host.machineId} value={m.host.machineId}>
                      {m.host.label}
                    </SelectOption>
                  ))}
                </Select>
              </Field>
              <Field label="Project">
                <Select
                  value={project?.id ?? ""}
                  onValueChange={selectProject}
                  disabled={!projects.length}
                >
                  {projects.map((p) => (
                    <SelectOption key={p.id} value={p.id}>
                      {p.name}
                    </SelectOption>
                  ))}
                </Select>
              </Field>
              <Field label="Coding agent">
                <Select
                  value={agent ?? ""}
                  onValueChange={selectProvider}
                  disabled={!agents.length}
                >
                  {agents.map((id) => (
                    <SelectOption key={id} value={id}>
                      {id === "codex" ? "Codex" : "Claude Code"}
                    </SelectOption>
                  ))}
                </Select>
              </Field>
              {followUps}
            </div>
          )}
          {!machine ? (
            <p role="status">Connect an updated machine with a project.</p>
          ) : (
            !agent && <p role="status">Enable Codex or Claude Code on this machine.</p>
          )}
          {error}
        </DialogBody>
        {target ? (
          <div className="grid gap-ds-1 text-xs text-fg-secondary">
            <p className="font-medium text-fg-primary">
              Up to {money(250000 * maxSteps)} in bot credits · {maxSteps}{" "}
              {maxSteps === 1 ? "step" : "steps"} · 30 min limit
            </p>
            <p>
              The bot continues this chat and reports back by DM.{" "}
              {maxSteps > 1 && "It uses private results to plan follow-ups. "}Coding agent usage is
              separate.
            </p>
          </div>
        ) : (
          <p className="shrink-0 text-xs text-fg-secondary">
            Up to $0.25 per bot step ({money(250000 * maxSteps)} total) from your account, plus
            coding agent usage.{" "}
            {maxSteps > 1 &&
              "Your bot receives private results to plan follow-ups. Follow-ups stop after 30 minutes."}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={busy || !agent || !project || !bot || !goal.trim() || !doneWhen.trim()}
            onClick={() => void run(submit)}
          >
            {target ? "Assign" : "Start request"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function JobProgress({
  job,
  bot,
  refresh,
  inSession = false,
  repliedAt,
}: {
  inSession?: boolean;
  job: BotJob;
  bot: Bot | undefined;
  refresh: () => void;
  /** When the person last wrote in the chat this card is in (see JobRequests). */
  repliedAt?: string | undefined;
}) {
  const { user, data } = useTeam();
  const fleet = useFleet();
  const { run, busy, error } = useShareAction();
  const [editing, edit] = useState(false);
  const [condition, setCondition] = useState(job.doneWhen);
  const update = (body: UpdateBotJob) =>
    void run(async () => {
      await api.updateBotJob(job.teamId, job.id, body);
      edit(false);
      refresh();
    });
  const mine = user === job.hostId;
  const machine = mine
    ? fleet?.sources.find((s) => s.host.machineId === job.machineId && !s.indexed)
    : null;
  const chats = machine?.agents.filter(
    (a) => a.projectId === job.projectId && job.sessions?.includes(a.id) && job.hostId === user,
  );
  const resume = job.status !== "working";
  const needsInput = !resume && chats?.some((a) => a.status === "needs_input" || a.pending?.length);
  // The chat's queue is paused with the bot's instruction still in it: nothing is running yet.
  const held = !needsInput && chats?.some((a) => heldByQueue(job, a));
  // The chat's own request, answered here: only by its host, on a machine that is connected. In
  // the coding chat the request is already above the composer, so the card does not repeat it.
  const requests = !inSession && machine && chats?.length ? { machine, chats } : null;
  const asks = !!requests && !resume && chats?.some((a) => a.pending.length);
  // Someone who reads the task sees who it waits on. The request itself stays private to its host.
  const waitsOn =
    !mine && job.status === "needs_input"
      ? (data.data?.members.find((m) => m.id === job.hostId)?.name ?? "its host")
      : "";

  return (
    <article
      data-bot-job={job.id}
      className="@container my-ds-3 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-ds-2 rounded-ds-lg border border-border p-ds-3 text-ui wrap-anywhere"
    >
      <div className="flex items-center justify-between gap-ds-2 text-xs text-fg-secondary">
        <span className="flex min-w-0 items-center gap-ds-1">
          {bot && <BotAvatar name={bot.name} appearance={bot.appearance} size={18} />}
          <span className="truncate">
            {bot?.name ?? "Bot"} Step {job.steps} of {job.maxSteps}
          </span>
        </span>
        {waitsOn ? (
          <span className="shrink-0">Waiting for {waitsOn}</span>
        ) : needsInput || job.status === "needs_input" ? (
          <NeedsYouPill />
        ) : (
          <strong className="shrink-0 text-fg-primary">
            {held ? jobLabels.waiting : jobLabels[job.status]}
          </strong>
        )}
      </div>
      {!(job.shared && editing && !terminalJob(job)) && (
        <div className="font-medium">{job.goal}</div>
      )}
      {editing && !terminalJob(job) ? (
        // A chat is shared with a note and nothing else, so that note is what Edit changes.
        <Field label={job.shared ? "Note" : "Done when"}>
          <Textarea
            value={condition}
            maxLength={job.shared ? 1200 : 600}
            onChange={(e) => setCondition(e.currentTarget.value)}
          />
        </Field>
      ) : (
        // One nobody typed is the server's to plan with, not the host's to read as theirs, and a
        // shared chat shows none: an older one still goes to the bot.
        !job.shared &&
        !job.doneWhenUnset && (
          <p className="text-fg-secondary">
            <span className="font-medium text-fg-primary">Done when</span> {job.doneWhen}
          </p>
        )
      )}
      {needsInput && !requests ? (
        // In the chat itself there is nowhere to send the person: what it waits for is below.
        <p>
          {inSession
            ? "It is waiting for your answer in this chat."
            : "Review the decision in Tasks or open the coding chat."}
        </p>
      ) : (
        !asks &&
        (held || job.progress) && (
          <p>{held ? "Waiting for the chat’s queue to resume." : job.progress}</p>
        )
      )}
      {waitsOn && <ReadOnlyRequest host={waitsOn} />}
      {/* One instance through a stop, so it remembers a request that went unanswered. */}
      {requests && (!resume || job.status === "stopped") && (
        <JobRequests job={job} fleet={fleet} repliedAt={repliedAt} {...requests} />
      )}
      {!inSession &&
        machine &&
        chats
          ?.filter((a) => !requests || resume || !(a.status === "needs_input" || a.pending.length))
          .map((a) => (
            <Button
              key={a.id}
              size="sm"
              variant="secondary"
              className="max-w-full justify-self-start"
              onClick={() => fleet?.visit(machine.host, { kind: "agent", id: a.id })}
            >
              <span className="truncate">
                {/* What a stopped task's chat asks now is for later work, not this task. */}
                {job.status !== "stopped" && (a.status === "needs_input" || a.pending?.length)
                  ? "Review decision"
                  : "Open " + (a.name || "chat")}
              </span>
            </Button>
          ))}
      {mine && !terminalJob(job) && (
        <div className="flex flex-wrap gap-ds-1">
          {editing ? (
            <>
              <Button
                size="sm"
                disabled={busy || !condition.trim()}
                onClick={() =>
                  update(
                    job.shared
                      ? { kind: "edit", goal: condition.trim() }
                      : { kind: "edit", doneWhen: condition.trim() },
                  )
                }
              >
                Save
              </Button>
              <Button size="sm" disabled={busy} variant="ghost" onClick={() => edit(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              {(!resume || job.steps < job.maxSteps || job.status === "paused") && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => update({ kind: resume ? "resume" : "pause" })}
                >
                  {resume ? "Hand back" : "Pause"}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setCondition(job.shared ? job.goal : job.doneWhenUnset ? "" : job.doneWhen);
                  edit(true);
                }}
              >
                Edit
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => update({ kind: "done" })}
              >
                Done
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => update({ kind: "stop" })}
              >
                Stop
              </Button>
            </>
          )}
        </div>
      )}
      {error}
    </article>
  );
}

/**
 * A bot's tasks under the message that asked for them, in the person's own chat with the bot. The
 * chat is private to them, so these are their own tasks, read from the index of what their
 * machines host.
 */
export function MessageJobs({
  teamId,
  roomId,
  messageId,
  bots,
  repliedAt,
}: {
  teamId: string;
  roomId: string;
  messageId: string;
  bots: Bot[];
  repliedAt?: string | undefined;
}) {
  const index = useContext(HostJobsContext);
  const jobs = index?.data?.filter(
    (j) => j.teamId === teamId && j.roomId === roomId && j.threadId === messageId,
  );
  if (!index || !jobs?.length) return null;
  return jobs.map((job) => (
    <JobProgress
      key={job.id}
      job={job}
      bot={bots.find((b) => b.id === job.botId)}
      refresh={() => void index.refresh()}
      repliedAt={repliedAt}
    />
  ));
}

export function ThreadJobs({
  askOnly = false,
  ...scope
}: Scope & {
  /** The conversation already shows the thread's tasks (bot-task.tsx). */
  askOnly?: boolean;
}) {
  const { data, activeTeam, home } = useTeam();
  const { teamId, roomId, threadId } = scope;
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<BotJob[]>();
  const generation = useRef({ value: 0 });
  const enabled = home.data?.botJobs && teamId === activeTeam?.id;
  const load = useCallback(async () => {
    if (!enabled) return;
    const index = ++generation.current.value;
    try {
      const { jobs } = await api.botJobs(teamId);
      if (index === generation.current.value)
        setRows(
          jobs.filter((j) => j.teamId === teamId && j.roomId === roomId && j.threadId === threadId),
        );
    } catch {
      if (index === generation.current.value) setRows(undefined);
    }
  }, [teamId, roomId, threadId, enabled]);
  useEffect(() => {
    if (!enabled || askOnly) return;
    const control = generation.current;
    let active = true;
    let timer: number;
    const check = async () => {
      await load();
      if (active) timer = window.setTimeout(() => void check(), 5000);
    };
    timer = window.setTimeout(() => void check(), 0);
    return () => {
      active = false;
      control.value++;
      clearTimeout(timer);
    };
  }, [load, enabled, askOnly]);
  const refresh = () => {
    void load();
    void data.refresh();
    apiCache().invalidate("team-room:" + teamId + ":" + roomId);
  };
  const room = data.data?.rooms.find((r) => r.id === roomId && r.kind === "channel");
  if (!enabled || !room || (!rows && !askOnly)) return null;
  const bots = data.data?.bots.filter((b) => room.bots.includes(b.id) && !b.externalProvider) ?? [];
  return (
    <>
      {rows?.map((job) => (
        <JobProgress
          key={job.id}
          job={job}
          bot={bots.find((b) => b.id === job.botId)}
          refresh={refresh}
        />
      ))}
      {bots.length > 0 && (
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
          Ask a bot
        </Button>
      )}
      {bots.length > 0 && open && (
        <NewRequest scope={scope} bots={bots} close={() => setOpen(false)} refresh={refresh} />
      )}
    </>
  );
}

/** Under the message a chat was shared with: its bot waiting for the host, who hands it back here.
 * Changing that message changes the bot's note, which pauses it. */
export function SharePaused({ messageId }: { messageId: string }) {
  const { user, data, soloData } = useTeam();
  const index = useContext(HostJobsContext);
  const { run, busy, error } = useShareAction();
  const job = index?.data?.find(
    (j) => j.shared && j.threadId === messageId && j.hostId === user && j.status === "paused",
  );
  if (!index || !job) return null;
  const bot = [data.data, soloData.data]
    .flatMap((view) => view?.bots ?? [])
    .find((b) => b.id === job.botId);
  return (
    <div data-share-paused className="mt-ds-1 flex flex-wrap items-center gap-ds-2 text-xs">
      <span className="text-fg-secondary">
        <span className="font-medium text-fg-primary">
          {bot?.name ?? "Bot"} {jobLabels.paused}
        </span>{" "}
        {job.progress.replace(/^Paused\.\s*/, "")}
      </span>
      <Button
        size="sm"
        variant="secondary"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await api.updateBotJob(job.teamId, job.id, { kind: "resume" });
            await index.refresh();
          })
        }
      >
        Hand back
      </Button>
      {error}
    </div>
  );
}
