import { cn } from "cn";
import { Radio } from "@/components/ui/choice";
import { fieldHelp } from "@/components/ui/form-field";
import { optionCard } from "@/components/ui/option-card";
import { SectionLabel } from "@/components/ui/section-label";
import { LOCAL_HOST } from "@/workspace/machines";
import { runners, type Runner } from "./bot-runners";
import { machineAccount } from "@/agents/machine-account";
import { UNNAMED_SUBSCRIPTION } from "@/agents/account-name";
import { ProviderIcon } from "@/agents/provider-icon";
import { ScheduleSelect } from "@/schedules/schedule-select";
import type { useBotRuntime } from "./use-bot-runtime";

type Runtime = ReturnType<typeof useBotRuntime>;

export function BotRuntimeChoice({
  runner,
  machine,
  options,
  onChange,
}: {
  runner: Runner;
  /** The machine a bot on one's own agent runs on. */
  machine: string;
  options: Runner[];
  onChange: (value: Runner) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Runs on" className="grid grid-cols-1 gap-ds-2">
      <SectionLabel className="!px-0">Runs on</SectionLabel>
      {options.map((id) => {
        const { icon: Icon, label, description } = runners[id];
        return (
          <label
            key={id}
            className={cn(
              "flex cursor-pointer items-center gap-ds-3 rounded-ds-md p-ds-3",
              optionCard(runner === id),
            )}
          >
            <Icon aria-hidden className="size-ds-icon-sm shrink-0" />
            <span className="flex min-w-0 flex-1 flex-col text-ui">
              <span className="font-medium wrap-anywhere text-fg-primary">
                {id === "local" ? machine : label}
              </span>
              <span className={fieldHelp}>
                {id === "local"
                  ? `Online while ${machine === LOCAL_HOST.label ? "this computer" : machine} is on. Uses your agent subscription or API key.`
                  : description}
              </span>
            </span>
            <Radio
              name="runs-on"
              aria-label={id === "local" ? machine : label}
              checked={runner === id}
              onChange={() => onChange(id)}
            />
          </label>
        );
      })}
    </div>
  );
}

export function AgentBotSetup({ runtime: r }: { runtime: Runtime }) {
  if (r.status)
    return (
      <p role="status" className="text-ui text-fg-secondary">
        {r.status}
      </p>
    );
  const nickname = r.catalog && machineAccount(r.catalog, r.provider)?.subscription?.nickname;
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
        Uses {nickname && nickname !== UNNAMED_SUBSCRIPTION ? nickname : "your subscription"}. No
        Concors credits. Can read and direct coding chats across projects while this machine is
        online.
      </p>
    </div>
  );
}
