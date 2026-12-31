import { useContext, useState } from "react";
import { ArrowUpRight, KeyRound, Pencil, Plus, Trash2, Webhook } from "lucide-react";
import {
  WEBHOOK_TRIGGERS_CAPABILITY,
  type AgentTrigger,
  type TriggerDefinition,
  type TriggerRequest,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { useAgents } from "@/agents/context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { dateLabel } from "@/schedules/schedule-labels";
import { TeamHeader } from "@/team/parts";
import { useTriggers } from "./use-triggers";
import { createdTriggerId, triggerTargetLabel } from "./helpers";
import { TriggerForm } from "./trigger-form";
import { SecretDialog } from "./secret-dialog";
import { Details } from "@/components/ui/details";
import { cn } from "cn";
import { settingsInset } from "@/views/settings-classes";
import { SettingsCard } from "@/views/settings-primitives";

export function WebhooksPage({
  workspace,
  connected,
  hostname,
  onOpenAgent,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  hostname: string | null;
  onOpenAgent: (id: string) => void;
}) {
  const { connection, triggers } = useTriggers();
  const agents = useAgents();
  const compact = useContext(CompactLayoutContext);
  const [editing, setEditing] = useState<AgentTrigger | "new" | null>(null);
  const [confirming, setConfirming] = useState<{
    trigger: AgentTrigger;
    kind: "delete" | "rotate";
  } | null>(null);
  const [credentials, setCredentials] = useState<{ id: string; secret: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supported =
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes(WEBHOOK_TRIGGERS_CAPABILITY);
  const available = !!(supported && connected && workspace && triggers);
  const act = async (operation: TriggerRequest["operation"]) => {
    if (!connection || pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await connection.requestTrigger(operation, crypto.randomUUID());
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      if (result.outcome.secret) {
        const id =
          "id" in operation
            ? operation.id
            : createdTriggerId(triggers ?? [], result.outcome.triggers, result.outcome.secret);
        if (!id)
          throw new Error("Could not identify the new webhook. Rotate its secret to try again.");
        setCredentials({ id, secret: result.outcome.secret });
      }
      setEditing(null);
      setConfirming(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update webhook");
      throw cause;
    } finally {
      setPending(false);
    }
  };
  const run = (operation: TriggerRequest["operation"]) => {
    void act(operation).catch(() => undefined);
  };
  const save = (definition: TriggerDefinition) =>
    act(
      editing && editing !== "new"
        ? {
            kind: "update",
            id: editing.id,
            expectedRevision: editing.revision,
            trigger: definition,
          }
        : { kind: "create", trigger: definition },
    );
  const form =
    editing && workspace && available ? (
      <TriggerForm
        key={editing === "new" ? "new" : editing.id}
        workspace={workspace}
        {...(editing === "new" ? {} : { trigger: editing })}
        onClose={() => setEditing(null)}
        onSave={save}
      />
    ) : null;
  if (compact && form) return form;
  const create = (
    <Button
      size={triggers?.length ? "lg" : "xl"}
      disabled={!available || pending || (triggers?.length ?? 0) >= 64}
      onClick={() => {
        setError(null);
        setEditing("new");
      }}
    >
      <Plus />
      New webhook
    </Button>
  );
  return (
    // A Settings page: the narrow width, centred inside the page gutters.
    <div className="mx-auto flex min-h-full w-full max-w-ds-narrow-page flex-col px-ds-gutter py-ds-gutter">
      {compact ? (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h2 data-page-title className="ds-page-title">
            Webhooks
          </h2>
          {!!triggers?.length && create}
        </div>
      ) : (
        <TeamHeader title="Webhooks">{!!triggers?.length && create}</TeamHeader>
      )}
      {!hostname && !!triggers?.length && (
        <Notice>
          Webhooks need a cloud machine to receive external events. You can still create and manage
          triggers on this machine.
        </Notice>
      )}
      {error && (
        <p role="alert" className="mt-4 text-ui text-status-danger">
          {error}
        </p>
      )}
      {!available ? (
        connected && supported ? (
          <p role="status" className="my-16 text-center text-ui text-muted-foreground">
            Loading webhooks…
          </p>
        ) : (
          <EmptyState
            icon={<Webhook />}
            title={connected ? "Update this machine" : "No machine connected"}
            description={
              connected
                ? "Update its Concors service to use webhooks."
                : "Connect a machine to manage its webhooks."
            }
          />
        )
      ) : !triggers?.length ? (
        <EmptyState
          icon={<Webhook />}
          title="No webhooks yet"
          description={
            hostname
              ? "Connect CI, alerts or bots to a chat."
              : "Create a trigger here. To receive external events, run it on a cloud machine."
          }
          action={create}
        />
      ) : (
        <div className="not-first:mt-ds-3">
          <SettingsCard>
            {triggers.map((trigger) => (
              <article key={trigger.id} className="text-ui">
                <div className={cn("space-y-3", settingsInset)}>
                  <div className="flex flex-wrap items-center justify-between gap-ds-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium break-words">{trigger.name}</h3>
                        <Badge variant="secondary">
                          {trigger.enabled ? "Enabled" : "Disabled"}
                        </Badge>
                      </div>
                      <p className="mt-1 flex flex-wrap gap-x-ds-2 text-fg-secondary">
                        <span>{triggerTargetLabel(trigger, agents)}</span>
                        <span>{trigger.mode === "same" ? "Same chat" : "New chat each time"}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        variant="ghost"
                        size="md"
                        disabled={pending || !available}
                        aria-label={`${trigger.enabled ? "Disable" : "Enable"} ${trigger.name}`}
                        onClick={() =>
                          run({
                            kind: "update",
                            id: trigger.id,
                            expectedRevision: trigger.revision,
                            trigger: { ...trigger, enabled: !trigger.enabled },
                          })
                        }
                      >
                        {trigger.enabled ? "Disable" : "Enable"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={pending || !available}
                        aria-label={`Edit ${trigger.name}`}
                        onClick={() => setEditing(trigger)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={pending || !available}
                        aria-label={`Rotate secret for ${trigger.name}`}
                        onClick={() => setConfirming({ trigger, kind: "rotate" })}
                      >
                        <KeyRound />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={pending || !available}
                        aria-label={`Delete ${trigger.name}`}
                        onClick={() => setConfirming({ trigger, kind: "delete" })}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                  {trigger.prompt && (
                    <p className="line-clamp-2 break-words whitespace-pre-wrap text-foreground/80">
                      {trigger.prompt}
                    </p>
                  )}
                  {trigger.secretPending ? (
                    // Made by an agent, which never sees the secret: no one has it yet, so taking it
                    // stops nothing that already works.
                    <div className="flex flex-wrap items-center gap-ds-2 rounded-ds-md bg-fill-control p-ds-3">
                      <p className="min-w-0 flex-1 text-muted-foreground">
                        An agent made this webhook. Get its secret to connect a service to it; it is
                        shown once.
                      </p>
                      <Button
                        size="md"
                        disabled={pending || !available}
                        aria-label={`Get secret for ${trigger.name}`}
                        onClick={() =>
                          run({
                            kind: "rotate",
                            id: trigger.id,
                            expectedRevision: trigger.revision,
                          })
                        }
                      >
                        <KeyRound />
                        Get secret
                      </Button>
                    </div>
                  ) : (
                    <p className="font-mono text-xs text-muted-foreground">
                      Secret ending in ••••{trigger.secretHint}
                    </p>
                  )}
                </div>
                <Details>
                  <summary className="flex min-h-[36px] cursor-pointer items-center gap-ds-2 px-ds-4 text-fg-secondary transition-colors duration-(--ds-motion-duration-fast) outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus focus-visible:ring-inset">
                    <span>Recent events</span>
                    <span>{trigger.events.length}</span>
                  </summary>
                  {!trigger.events.length ? (
                    <EmptyState compact title="No events yet" inset="card" />
                  ) : (
                    <ol className="space-y-px px-ds-2 pb-ds-3">
                      {trigger.events.map((event) => (
                        <li
                          key={event.id}
                          className="flex min-h-[36px] flex-wrap items-center justify-between gap-ds-2 rounded-ds-md px-ds-2 py-ds-1"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <time dateTime={event.receivedAt} className="text-muted-foreground">
                                {dateLabel(event.receivedAt)}
                              </time>
                              <span className="break-words">{event.source}</span>
                              <Badge
                                variant={event.status === "failed" ? "destructive" : "secondary"}
                              >
                                {event.status}
                              </Badge>
                            </div>
                            {event.message && (
                              <p className="mt-1 text-xs break-words text-muted-foreground">
                                {event.message}
                              </p>
                            )}
                          </div>
                          {event.sessionId && (
                            <Button
                              size="md"
                              variant="ghost"
                              onClick={() => {
                                if (event.sessionId) onOpenAgent(event.sessionId);
                              }}
                            >
                              Open chat
                              <ArrowUpRight />
                            </Button>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </Details>
              </article>
            ))}
          </SettingsCard>
        </div>
      )}
      {form}
      {confirming && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !pending) setConfirming(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {confirming.kind === "delete" ? "Delete webhook" : "Rotate secret"} “
                {confirming.trigger.name}”?
              </DialogTitle>
              <DialogDescription>
                {confirming.kind === "delete"
                  ? "This cannot be undone. Queued events must be removed or delivered first."
                  : "The old secret stops working immediately. Update your external tools with the new secret."}
              </DialogDescription>
            </DialogHeader>
            {error && (
              <p role="alert" className="text-status-danger">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button variant="outline" disabled={pending} onClick={() => setConfirming(null)}>
                Cancel
              </Button>
              <Button
                variant={confirming.kind === "delete" ? "destructive" : "default"}
                disabled={pending}
                onClick={() =>
                  run({
                    kind: confirming.kind,
                    id: confirming.trigger.id,
                    expectedRevision: confirming.trigger.revision,
                  })
                }
              >
                {confirming.kind === "delete" ? "Delete webhook" : "Rotate secret"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {credentials && (
        <SecretDialog {...credentials} hostname={hostname} onClose={() => setCredentials(null)} />
      )}
    </div>
  );
}
