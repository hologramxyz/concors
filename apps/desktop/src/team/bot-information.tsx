import type { ReactNode } from "react";
import { cn } from "cn";
import { settingsInset, settingsRow } from "@/views/settings-classes";
import { PageSection, SettingsCard } from "@/views/settings-primitives";

/** One value of a bot: what it is on the left, the value on the right. Left out when it has none. */
export interface BotFact {
  label: string;
  value: ReactNode;
}

/**
 * What a bot is, to read: its job, then everything else about it in one block. Its name and role
 * are in the BotHeader above. Nothing here changes the bot.
 */
export function BotInformation({
  instructions,
  facts,
  note,
}: {
  instructions: string;
  facts: readonly BotFact[];
  /** What using it costs, the last line. */
  note: ReactNode;
}) {
  const shown = facts.filter(({ value }) => value);
  return (
    <div>
      {instructions && (
        <PageSection title="Responsibilities">
          <SettingsCard>
            <p className={cn("leading-relaxed wrap-anywhere whitespace-pre-wrap", settingsInset)}>
              {instructions}
            </p>
          </SettingsCard>
        </PageSection>
      )}
      {!!shown.length && (
        <SettingsCard className="not-first:mt-ds-section">
          {shown.map(({ label, value }) => (
            <div key={label} data-bot-fact="" className={settingsRow}>
              <span className="shrink-0 font-medium">{label}</span>
              <span className="ml-auto flex min-w-0 items-center gap-ds-2 text-right wrap-anywhere text-fg-secondary">
                {value}
              </span>
            </div>
          ))}
        </SettingsCard>
      )}
      <p className="mt-ds-5 text-xs leading-relaxed text-fg-secondary">{note}</p>
    </div>
  );
}
