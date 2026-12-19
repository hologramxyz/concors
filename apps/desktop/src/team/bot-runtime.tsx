import { fieldLabel } from "@/components/ui/form-field";
import type { ExternalProvider } from "./external-provider";
import { Check, Cloud, Laptop, Code, Zap } from "lucide-react";
import { subscriptionEngine } from "@concors/protocol";
import { cn } from "cn";
import { ProviderIcon } from "@/agents/provider-icon";
import { useProviderModels } from "@/agents/use-provider-models";
import { ScheduleSelect } from "@/schedules/schedule-select";
import type { useBotRuntime } from "./use-bot-runtime";

type Runtime = ReturnType<typeof useBotRuntime>;

export function BotRuntimeChoice({
  runtime,
  external,
  onExternal,
}: {
  runtime: Runtime;
  external: ExternalProvider | null;
  onExternal?: ((p: ExternalProvider | null) => void) | undefined;
}) {
  const selected = external ?? runtime.own;
  return (
    <fieldset className="grid min-w-0 grid-cols-2 gap-ds-2">
      <legend className={cn("mb-ds-2", fieldLabel)}>How should it run?</legend>
      {(
        [
          [true, Laptop, "Your agent", "Subscription or API key"],
          [false, Cloud, "Concors Managed", "Bot credits"],
          ["devin", Code, "Devin", "Your Devin account"],
          ["grok-bot", Zap, "Grok Bot", "Routine webhook"],
        ] as const
      ).map(([own, Icon, label, cost]) =>
        typeof own === "string" && !onExternal ? null : (
          <label
            key={label}
            className={cn(
              "relative flex min-w-0 cursor-pointer flex-col gap-ds-1 rounded-ds-md border px-ds-3 py-ds-3 text-ui transition-colors has-focus-visible:ring-1 has-focus-visible:ring-focus",
              selected === own ? "border-primary bg-muted" : "border-border hover:bg-muted/70",
              !own && !runtime.managed && "cursor-default opacity-(--ds-opacity-40)",
            )}
          >
            <input
              type="radio"
              name="runner"
              aria-label={label}
              checked={selected === own}
              disabled={!own && !runtime.managed}
              onChange={() => {
                if (typeof own === "string") onExternal?.(own);
                else {
                  onExternal?.(null);
                  runtime.setOwn(own);
                }
              }}
              className="sr-only"
            />
            <span className="mb-ds-1 flex items-center justify-between">
              <Icon className="size-ds-icon-md" />
              <span
                className={cn(
                  "grid size-ds-icon-md place-items-center rounded-full border border-border-field",
                  selected === own && "border-action bg-action text-on-action",
                )}
              >
                {selected === own && <Check className="size-ds-icon-xs" />}
              </span>
            </span>
            <span className="leading-tight font-medium">{label}</span>
            <span className="text-xs text-fg-secondary">
              {!own && !runtime.managed ? "Unavailable" : cost}
            </span>
          </label>
        ),
      )}
    </fieldset>
  );
}

export function AgentBotSetup({ runtime: r }: { runtime: Runtime }) {
  const { models, loading } = useProviderModels(r.status ? "" : r.provider, null);
  if (r.status)
    return (
      <p role="status" className="text-ui text-fg-secondary">
        {r.status}
      </p>
    );
  const engine = r.selected && subscriptionEngine(r.selected);
  const account =
    engine &&
    r.catalog?.find((p) => p.active && p.subscription && subscriptionEngine(p) === engine);
  return (
    <div className="grid min-w-0 grid-cols-2 gap-ds-3 text-ui">
      <ScheduleSelect
        label="Agent"
        value={r.provider}
        placeholder="Choose agent"
        options={r.installed.map((p) => ({
          value: p.id,
          textValue: p.label,
          label: (
            <span className="flex min-w-0 items-center gap-ds-2">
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
      <p className="col-span-2 text-xs text-fg-secondary">
        Can read and direct your coding chats across projects on this machine. Uses{" "}
        {account?.subscription?.nickname
          ? "the active account (" + account.subscription.nickname + ")"
          : "your active agent account"}
        . Keep the machine online. Provider limits and charges apply. No Concors credits.
      </p>
    </div>
  );
}
