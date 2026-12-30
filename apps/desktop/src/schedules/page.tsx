import {
  ArrowUpRight,
  ChevronDown,
  Clock,
  FolderOpen,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  Zap,
} from "lucide-react";
import { useContext, useEffect, useState } from "react";
import {
  SCHEDULES_CAPABILITY,
  agentProviderName,
  type AgentSchedule,
  type ScheduleOperation,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { EmptyState } from "@/components/ui/empty-state";
import { TeamHeader } from "@/team/parts";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useAgents } from "@/agents/context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { useSchedules } from "./use-schedules";
import { ScheduleForm } from "./schedule-form";
import { cadenceLabel, dateLabel, runLabel } from "./schedule-labels";
import { Details } from "@/components/ui/details";
import { SettingsCard } from "@/views/settings-primitives";

/** A run that needs input needs you: the yellow pill with its label, in place of a dot. */
const NEEDS_INPUT_PILL =
  "inline-flex h-[18px] items-center rounded-ds-pill bg-attention px-ds-2 text-xs font-medium text-on-attention";

const runStatusColor = {
  running: "bg-foreground",
  needs_input: "bg-attention",
  done: "bg-status-success-mark",
  failed: "bg-status-danger-mark",
  skipped: "bg-muted-foreground/60",
  interrupted: "bg-muted-foreground/60",
} as const;

export function SchedulesPage({
  workspace,
  connected,
  connectionFailed,
  onOpenAgent,
  onOpenFolder,
}: {
  onOpenFolder?: () => void;
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  connectionFailed: boolean;
  onOpenAgent: (id: string) => void;
}) {
  const { connection, schedules } = useSchedules(),
    agents = useAgents(),
    compact = useContext(CompactLayoutContext);
  const [editing, setEditing] = useState<AgentSchedule | "new" | null>(null);
  const [deleting, setDeleting] = useState<AgentSchedule | null>(null);
  const [pending, setPending] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null);
  const supported =
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes(SCHEDULES_CAPABILITY);
  // A schedule that has not run has no agent to name its provider, and an added subscription's id
  // is not a name. Until this answers, or if it fails, the built-in names stand in.
  const [providerLabels, setProviderLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!connection || !supported) return;
    let current = true;
    void connection
      .requestProvider({ kind: "list" }, crypto.randomUUID())
      .then((result) => {
        if (!current || result.outcome.status === "error") return;
        setProviderLabels(Object.fromEntries(result.outcome.providers.map((p) => [p.id, p.label])));
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [connection, supported]);
  const available = !!(connected && supported && workspace && schedules);
  const canCreate = available && workspace.projects.some((p) => p.directory);
  const act = async (op: ScheduleOperation, id: string) => {
    if (!connection || pending) return;
    setPending(id);
    setError(null);
    try {
      const result = await connection.requestSchedule(op, crypto.randomUUID());
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      setDeleting(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update schedule");
    } finally {
      setPending(null);
    }
  };
  const form = editing && workspace && available && (
    <ScheduleForm
      workspace={workspace}
      {...(editing === "new" ? {} : { schedule: editing })}
      onClose={() => setEditing(null)}
    />
  );
  const create = !!schedules?.length && (
    <Button size="lg" disabled={!canCreate} onClick={() => setEditing("new")}>
      <Plus className="size-ds-icon-sm" />
      New schedule
    </Button>
  );
  // On a phone the form is a page of its own, shown instead of the list.
  if (compact && form) return form;
  return (
    // A Settings page: the narrow width, centred inside the page gutters.
    <div className="mx-auto flex min-h-full w-full max-w-ds-narrow-page flex-col px-ds-gutter py-ds-gutter">
      {compact ? (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h2 data-page-title className="ds-page-title">
            Schedules
          </h2>
          {create}
        </div>
      ) : (
        <TeamHeader title="Schedules">{create}</TeamHeader>
      )}
      {error && (
        <p role="alert" className="mt-4 text-ui text-status-danger">
          {error}
        </p>
      )}
      {!available ? (
        // Still connecting says nothing: the machine is usually here a moment later.
        (connected || connectionFailed) &&
        (connected && supported ? (
          <p role="status" className="my-16 text-center text-ui text-muted-foreground">
            Loading schedules…
          </p>
        ) : (
          <EmptyState
            role="status"
            icon={<Clock />}
            title={connected ? "Update this machine" : "No machine connected"}
            description={
              connected
                ? "Update its Concors service to use schedules."
                : "Connect a machine to manage its schedules."
            }
          />
        ))
      ) : !schedules.length ? (
        <EmptyState
          icon={<Clock />}
          title="No schedules yet"
          description={
            !canCreate ? "Open a project folder to create your first schedule." : undefined
          }
          action={
            canCreate ? (
              <Button size="xl" onClick={() => setEditing("new")}>
                <Plus />
                New schedule
              </Button>
            ) : (
              onOpenFolder && (
                <Button size="xl" onClick={onOpenFolder}>
                  <FolderOpen />
                  Open folder
                </Button>
              )
            )
          }
        />
      ) : (
        <div className="not-first:mt-ds-3">
          <SettingsCard>
            {schedules.map((schedule) => {
              const project = workspace?.projects.find((p) => p.id === schedule.projectId);
              const last =
                schedule.runs.find((r) => r.status === "running" || r.status === "needs_input") ??
                schedule.runs[0];
              const active = schedule.runs.some(
                (r) => r.status === "running" || r.status === "needs_input",
              );
              const agent = agents.find((a) => a.id === schedule.sessionId);
              return (
                <article data-schedule-card key={schedule.id} className="text-ui">
                  <div className="flex flex-wrap items-center justify-between gap-ds-3 px-ds-4 py-ds-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium break-words">{schedule.name}</h3>
                        <Badge variant="secondary">
                          <span
                            className={`size-[5px] rounded-full ${schedule.enabled ? "bg-foreground" : "bg-muted-foreground/50"}`}
                            aria-hidden="true"
                          />
                          {schedule.enabled ? "Active" : "Paused"}
                        </Badge>
                        {last && (
                          <span
                            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
                            role="status"
                          >
                            {last.status === "needs_input" ? (
                              <span className={NEEDS_INPUT_PILL}>{runLabel[last.status]}</span>
                            ) : (
                              <>
                                <span
                                  className={`size-[5px] rounded-full ${runStatusColor[last.status]}`}
                                  aria-hidden="true"
                                />
                                {runLabel[last.status]}
                              </>
                            )}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 flex flex-wrap gap-x-3 break-words text-muted-foreground">
                        <span className="min-w-0">{project?.name ?? "Project unavailable"}</span>
                        <span>
                          {agent?.providerLabel ??
                            (schedule.target.kind === "agent"
                              ? (providerLabels[schedule.target.provider] ??
                                agentProviderName(schedule.target.provider))
                              : "Existing agent")}
                        </span>
                        {schedule.source === "agent" && <span>Created by agent</span>}
                      </p>
                    </div>
                    <div
                      data-schedule-actions
                      className="flex w-full items-center justify-end gap-0.5 sm:w-auto"
                    >
                      <SidebarTooltip place="title-bar" content="Run now">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Run ${schedule.name} now`}
                          disabled={!available || !!pending || active}
                          onClick={() => void act({ kind: "run", id: schedule.id }, schedule.id)}
                        >
                          <Zap className="size-ds-icon-sm" />
                        </Button>
                      </SidebarTooltip>
                      <SidebarTooltip
                        place="title-bar"
                        content={schedule.enabled ? "Pause" : "Resume"}
                      >
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`${schedule.enabled ? "Pause" : "Resume"} ${schedule.name}`}
                          disabled={!available || !!pending}
                          onClick={() =>
                            void act(
                              {
                                kind: "update",
                                id: schedule.id,
                                expectedRevision: schedule.revision,
                                schedule: { ...schedule, enabled: !schedule.enabled },
                              },
                              schedule.id,
                            )
                          }
                        >
                          {schedule.enabled ? (
                            <Pause className="size-ds-icon-sm" />
                          ) : (
                            <Play className="size-ds-icon-sm" />
                          )}
                        </Button>
                      </SidebarTooltip>
                      <SidebarTooltip place="title-bar" content="Edit">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Edit ${schedule.name}`}
                          disabled={!available || !!pending}
                          onClick={() => setEditing(schedule)}
                        >
                          <Pencil className="size-ds-icon-sm" />
                        </Button>
                      </SidebarTooltip>
                      <SidebarTooltip place="title-bar" content="Delete">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete ${schedule.name}`}
                          disabled={!available || !!pending || active}
                          onClick={() => setDeleting(schedule)}
                        >
                          <Trash2 className="size-ds-icon-sm" />
                        </Button>
                      </SidebarTooltip>
                    </div>
                    <p className="line-clamp-2 w-full break-words whitespace-pre-wrap text-foreground/80">
                      {schedule.prompt}
                    </p>
                    <div className="flex w-full flex-wrap items-center justify-between gap-x-ds-4 gap-y-ds-2 text-fg-secondary">
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-2">
                          <Clock className="size-ds-icon-xs shrink-0" aria-hidden="true" />
                          {cadenceLabel(schedule.cadence)}
                        </span>
                        {schedule.cadence.kind !== "interval" && (
                          <span>{schedule.cadence.timezone}</span>
                        )}
                      </span>
                      {schedule.enabled && (
                        <span>
                          {schedule.nextRunAt
                            ? `Next ${dateLabel(schedule.nextRunAt)}`
                            : "No upcoming runs"}
                        </span>
                      )}
                    </div>
                  </div>
                  {!!schedule.runs.length && (
                    <Details className="group">
                      <summary className="flex min-h-[36px] cursor-pointer list-none items-center justify-between gap-ds-3 px-ds-4 text-fg-secondary transition-colors duration-(--ds-motion-duration-fast) select-none hover:bg-fill-hover hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus focus-visible:outline-none focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
                        <span className="inline-flex gap-2">
                          <span>Recent runs</span>
                          <span>{schedule.runs.length}</span>
                        </span>
                        <ChevronDown
                          className="size-ds-icon-sm shrink-0 transition-transform duration-(--ds-motion-duration-quick) ease-ds-move group-data-expanded:rotate-180 motion-reduce:transition-none"
                          aria-hidden="true"
                        />
                      </summary>
                      <ol className="space-y-px px-ds-2 pb-ds-3">
                        {schedule.runs.map((run) => (
                          <li
                            key={run.id}
                            className="flex min-h-[36px] flex-wrap items-center justify-between gap-ds-2 rounded-ds-md px-ds-2 py-ds-1"
                          >
                            <div className="min-w-0">
                              <span className="inline-flex items-center gap-2">
                                {run.status === "needs_input" ? (
                                  <span className={NEEDS_INPUT_PILL}>{runLabel[run.status]}</span>
                                ) : (
                                  <>
                                    <span
                                      className={`size-[5px] shrink-0 rounded-full ${runStatusColor[run.status]}`}
                                      aria-hidden="true"
                                    />
                                    <span>{runLabel[run.status]}</span>
                                  </>
                                )}
                                <span className="text-muted-foreground">
                                  {dateLabel(run.startedAt)}
                                </span>
                              </span>
                              {run.message && (
                                <p className="mt-1 max-w-xl break-words text-muted-foreground">
                                  {run.message}
                                </p>
                              )}
                            </div>
                            {run.sessionId && agents.some((a) => a.id === run.sessionId) && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="md"
                                onClick={() => {
                                  if (run.sessionId) onOpenAgent(run.sessionId);
                                }}
                              >
                                Open agent
                                <ArrowUpRight className="size-ds-icon-xs" />
                              </Button>
                            )}
                          </li>
                        ))}
                      </ol>
                    </Details>
                  )}
                </article>
              );
            })}
          </SettingsCard>
        </div>
      )}
      {form}
      {deleting && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !pending) setDeleting(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete “{deleting.name}”?</DialogTitle>
              <DialogDescription>This can’t be undone.</DialogDescription>
            </DialogHeader>
            {error && (
              <p role="alert" className="text-ui text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={!!pending}
                onClick={() => setDeleting(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={!!pending}
                onClick={() =>
                  void act(
                    { kind: "delete", id: deleting.id, expectedRevision: deleting.revision },
                    deleting.id,
                  )
                }
              >
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
