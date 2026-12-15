import { Check, Cloud, Laptop } from "lucide-react";
import { subscriptionEngine } from "@concors/protocol";
import { cn } from "cn";
import { ProviderIcon } from "@/agents/provider-icon";
import { useProviderModels } from "@/agents/use-provider-models";
import { ScheduleSelect } from "@/schedules/schedule-select";
import type { useBotRuntime } from "./use-bot-runtime";

type Runtime = ReturnType<typeof useBotRuntime>;

export function BotRuntimeChoice({ runtime }: { runtime: Runtime }) {
  return (
    <fieldset className="grid min-w-0 grid-cols-2 gap-2">
      <legend className="mb-2 text-ui font-medium">How should it run?</legend>
      {(
        [
          [true, Laptop, "Your agent", "Subscription or API key"],
          [false, Cloud, "Concors Managed", "Bot credits"],
        ] as const
      ).map(([own, Icon, label, cost]) => (
        <label
          key={label}
          className={cn(
            "relative flex min-w-0 cursor-pointer flex-col gap-1 rounded-lg border px-3 py-2.5 text-ui has-focus-visible:ring-2 has-focus-visible:ring-ring",
            runtime.own === own
              ? "border-foreground bg-muted/60"
              : "border-border hover:bg-muted/40",
            !own && !runtime.managed && "cursor-default opacity-55",
          )}
        >
          <input
            type="radio"
            name="runner"
            aria-label={label}
            checked={runtime.own === own}
            disabled={!own && !runtime.managed}
            onChange={() => runtime.setOwn(own)}
            className="sr-only"
          />
          <span className="mb-1 flex items-center justify-between">
            <Icon size={16} />
            <span
              className={cn(
                "grid size-4 place-items-center rounded-full border",
                runtime.own === own && "border-foreground bg-foreground text-background",
              )}
            >
              {runtime.own === own && <Check size={11} strokeWidth={3} />}
            </span>
          </span>
          <span className="leading-tight font-medium">{label}</span>
          <span className="text-xs text-muted-foreground">
            {!own && !runtime.managed ? "Unavailable" : cost}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function AgentBotSetup({ runtime: r }: { runtime: Runtime }) {
  const { models, loading } = useProviderModels(r.status ? "" : r.provider, r.projectId);
  if (r.status)
    return (
      <p role="status" className="text-ui text-muted-foreground">
        {r.status}
      </p>
    );
  const engine = r.selected && subscriptionEngine(r.selected);
  const account =
    engine &&
    r.catalog?.find((p) => p.active && p.subscription && subscriptionEngine(p) === engine);
  return (
    <div className="grid min-w-0 grid-cols-2 gap-3 text-ui">
      <ScheduleSelect
        label="Agent"
        value={r.provider}
        placeholder="Choose agent"
        options={r.installed.map((p) => ({
          value: p.id,
          textValue: p.label,
          label: (
            <span className="flex min-w-0 items-center gap-2">
              <ProviderIcon provider={p.id} />
              <span className="truncate">{p.label}</span>
            </span>
          ),
        }))}
        onChange={r.selectProvider}
      />
      <ScheduleSelect
        label="Model"
        value={r.model || "__default"}
        placeholder="Chat default"
        options={[
          { value: "__default", label: loading ? "Loading…" : "Chat default" },
          ...models.map((m) => ({ value: m.id, label: m.label })),
        ]}
        onChange={(model) => r.setModel(model === "__default" ? "" : model)}
      />
      <div className="col-span-2 min-w-0">
        <ScheduleSelect
          label="Workspace"
          value={r.projectId}
          placeholder="Choose workspace"
          options={r.projects.map((p) => ({ value: p.id, label: p.name, tooltip: p.directory }))}
          onChange={r.setProject}
        />
      </div>
      <p className="col-span-2 text-xs leading-relaxed text-muted-foreground">
        Uses{" "}
        {account?.subscription?.nickname
          ? "the active account (" + account.subscription.nickname + ")"
          : "the same account as your agent chats"}{" "}
        on this machine. Keep it online. Provider limits and charges apply. No Concors credits.
      </p>
    </div>
  );
}
