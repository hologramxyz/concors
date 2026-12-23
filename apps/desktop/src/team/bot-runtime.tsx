import { Field } from "@/components/ui/form-field";
import { Select, SelectOption } from "@/components/ui/select";
import { runners, type Runner } from "./bot-runners";
import { subscriptionEngine } from "@concors/protocol";
import { ProviderIcon } from "@/agents/provider-icon";
import { ScheduleSelect } from "@/schedules/schedule-select";
import type { useBotRuntime } from "./use-bot-runtime";

type Runtime = ReturnType<typeof useBotRuntime>;

export function BotRuntimeChoice({
  runner,
  options,
  onChange,
}: {
  runner: Runner;
  options: Runner[];
  onChange: (value: Runner) => void;
}) {
  return (
    <Field label="Runs on">
      <Select
        aria-label="Runs on"
        value={runner}
        onValueChange={(v) => onChange(v as Runner)}
        className="[&_small]:hidden"
      >
        {options.map((id) => {
          const { icon: Icon, label, description } = runners[id];
          return (
            <SelectOption key={id} value={id} aria-description={description} textValue={label}>
              <span className="flex items-center gap-ds-2">
                <Icon className="size-ds-icon-sm shrink-0" />
                <span>
                  {label}
                  <small aria-hidden="true" className="block text-xs text-fg-secondary">
                    {description}
                  </small>
                </span>
              </span>
            </SelectOption>
          );
        })}
      </Select>
    </Field>
  );
}

export function AgentBotSetup({ runtime: r }: { runtime: Runtime }) {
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
    <div className="grid min-w-0 grid-cols-1 gap-ds-3 text-ui">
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
      <p className="text-xs text-fg-secondary">
        Can read and direct your coding chats across projects on this machine. Uses{" "}
        {account?.subscription?.nickname
          ? "the active account (" + account.subscription.nickname + ")"
          : "your active agent account"}
        . Keep the machine online. Provider limits and charges apply. No Concors credits.
      </p>
    </div>
  );
}
