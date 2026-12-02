import { useContext, useEffect, useState, type FormEvent } from "react";
import {
  TriggerDefinitionSchema,
  type AgentTrigger,
  type ProviderStatus,
  type TriggerDefinition,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { chatName } from "@/agents/chat-actions";
import { useProviderModels } from "@/agents/use-provider-models";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { ScheduleSelect } from "@/schedules/schedule-select";
import { useTriggers } from "./use-triggers";

/** The Model choice for the provider's own default; no model is named in the trigger. */
const DEFAULT_MODEL = "default";

export function TriggerForm({
  workspace,
  trigger,
  onClose,
  onSave,
}: {
  workspace: WorkspaceSnapshot;
  trigger?: AgentTrigger;
  onClose: () => void;
  onSave: (definition: TriggerDefinition) => Promise<void>;
}) {
  const { connection } = useTriggers();
  const compact = useContext(CompactLayoutContext);
  const agents = useAgents();
  const [name, setName] = useState(trigger?.name ?? "");
  const [prompt, setPrompt] = useState(trigger?.prompt ?? "");
  const [projectId, setProjectId] = useState(trigger?.projectId ?? workspace.projects[0]?.id ?? "");
  const [target, setTarget] = useState(
    trigger?.target.kind === "supervisor"
      ? "supervisor"
      : trigger?.target.kind === "session"
        ? trigger.target.sessionId
        : "agent",
  );
  const [provider, setProvider] = useState(
    trigger?.target.kind === "agent" ? trigger.target.provider : "",
  );
  const [model, setModel] = useState(
    trigger?.target.kind === "agent" ? (trigger.target.model ?? "") : "",
  );
  const [mode, setMode] = useState<"same" | "new">(trigger?.mode ?? "same");
  const [enabled, setEnabled] = useState(trigger?.enabled ?? true);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const { models, loading: loadingModels } = useProviderModels(provider, projectId);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    if (!connection) return;
    void connection
      .requestProvider({ kind: "list" }, crypto.randomUUID())
      .then((r) => {
        if (!current) return;
        if (r.outcome.status === "error") throw new Error(r.outcome.message);
        const installed = r.outcome.providers.filter((p) => p.enabled && p.installed);
        setProviders(installed);
        setProvider((value) => value || installed[0]?.id || "");
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "Could not load providers");
      });
    return () => {
      current = false;
    };
  }, [connection]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const parsed = TriggerDefinitionSchema.safeParse({
      name,
      prompt,
      projectId: target === "supervisor" ? null : projectId,
      target:
        target === "agent"
          ? { kind: "agent", provider, model: model.trim() || null }
          : target === "supervisor"
            ? { kind: "supervisor" }
            : { kind: "session", sessionId: target },
      mode: target === "supervisor" ? "same" : mode,
      enabled,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the webhook fields");
      return;
    }
    setPending(true);
    try {
      await onSave(parsed.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save webhook");
    } finally {
      setPending(false);
    }
  };
  const title = trigger ? "Edit webhook" : "New webhook";
  const fields = (
    <fieldset disabled={pending} className="space-y-4 text-ui">
      <label className="block space-y-1.5">
        <span>Name</span>
        <Input
          required
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="CI build notifications"
        />
      </label>
      <ScheduleSelect
        label="Target chat"
        value={target}
        placeholder="Choose a chat"
        options={[
          { value: "agent", label: "Start an agent chat" },
          { value: "supervisor", label: "Supervisor" },
          // Every workspace's chats, by the names the sidebar shows them by (a tab or pane renamed
          // "Router V2" rather than the chat's first prompt), the most recently active first.
          ...agents
            .filter((a) => !a.supervisor)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .map((a) => {
              const place = workspace.projects.find((p) => p.id === a.projectId)?.name;
              return {
                value: a.id,
                textValue: chatName(a),
                label: (
                  <>
                    <span className="truncate">{chatName(a)}</span>
                    {place && <span className="shrink-0 text-muted-foreground">{place}</span>}
                  </>
                ),
              };
            }),
        ]}
        onChange={(next) => {
          setTarget(next);
          // A chat belongs to its workspace; only a new chat asks which one.
          const chat = agents.find((a) => a.id === next);
          if (chat) setProjectId(chat.projectId);
        }}
      />
      {target === "supervisor" && (
        // It can direct other chats, so outside text that steers it reaches further than one chat.
        <p
          role="note"
          className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs"
        >
          The Supervisor can start and direct other chats. Only point a webhook at it from sources
          you trust: event bodies are marked as untrusted, but a cleverly written one can still try
          to steer it.
        </p>
      )}
      {target === "agent" && (
        <ScheduleSelect
          label="Workspace"
          value={projectId}
          placeholder="Choose a workspace folder"
          options={workspace.projects
            .filter((p) => p.directory)
            .map((p) => ({ value: p.id, label: p.name }))}
          onChange={setProjectId}
        />
      )}
      {target === "agent" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <ScheduleSelect
            label="Provider"
            value={provider}
            placeholder="Choose a provider"
            options={providers.map((p) => ({ value: p.id, label: p.label }))}
            onChange={(next) => {
              setProvider(next);
              // Another provider's model would not run.
              setModel("");
            }}
          />
          {/* Chosen from what the provider offers, as a chat's model picker lists it: a typed
              name could be one no provider runs. */}
          <ScheduleSelect
            label="Model"
            value={model || DEFAULT_MODEL}
            placeholder={loadingModels ? "Loading models…" : "Provider default"}
            options={[
              { value: DEFAULT_MODEL, label: "Provider default" },
              ...models.map((m) => ({ value: m.id, label: m.label })),
              // One saved before, which the provider no longer lists, still shows as chosen.
              ...(model && !models.some((m) => m.id === model)
                ? [{ value: model, label: model }]
                : []),
            ]}
            onChange={(next) => setModel(next === DEFAULT_MODEL ? "" : next)}
          />
        </div>
      )}
      <ScheduleSelect
        label="Delivery mode"
        value={target === "supervisor" ? "same" : mode}
        disabled={target === "supervisor"}
        placeholder="Choose a mode"
        options={[
          { value: "same", label: "Same chat (keep context)" },
          { value: "new", label: "New chat each time" },
        ]}
        onChange={setMode}
      />
      <label className="block space-y-1.5">
        <span>Prompt (optional)</span>
        <Textarea
          value={prompt}
          maxLength={16000}
          rows={4}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Review the event and summarize what needs attention."
        />
        <span className="text-xs text-muted-foreground">
          Your instructions go here. Event bodies are framed as untrusted data. Normal chat
          permissions and human approvals still apply, and chats that run without approvals (Bypass
          permissions or Full access) don&rsquo;t receive webhook events.
        </span>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Enabled
      </label>
    </fieldset>
  );
  const content = (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-col gap-5">
      {compact ? (
        <h2 className="text-lg font-semibold">{title}</h2>
      ) : (
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
      )}
      <div className="min-h-0 overflow-y-auto p-1">{fields}</div>
      {error && (
        <p role="alert" className="text-ui text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : trigger ? "Save webhook" : "Create webhook"}
        </Button>
      </DialogFooter>
    </form>
  );
  if (compact)
    return <div className="mobile-form-page mx-auto w-full max-w-xl px-4 py-6">{content}</div>;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent aria-describedby={undefined} className="overflow-hidden">
        {content}
      </DialogContent>
    </Dialog>
  );
}
