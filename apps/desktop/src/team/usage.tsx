import { useEffect } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section, SettingsCard } from "@/views/settings-primitives";
import { ModelLogo } from "./model-logo";
import { useTeam } from "./state";

// Keep sub-cent charges visible and never round an insufficient balance up to the minimum.
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 6,
});
const money = (micros: number) => dollars.format(micros / 1_000_000);

export function UsageSettings() {
  const { home } = useTeam();
  const info = home.data;
  const resource = home.resource;
  useEffect(() => {
    void resource.load(0);
  }, [resource]);
  return (
    <>
      <Section
        title="Bot credits"
        description="Your personal balance covers managed bots across all your teams. Coding sessions use your own provider account."
        actions={
          <Button
            variant="outline"
            size="md"
            disabled={home.pending}
            onClick={() => void home.refresh()}
          >
            <RefreshCw className="size-ds-icon-xs" />
            Refresh
          </Button>
        }
      >
        {home.error ? <p role="alert">Couldn’t refresh usage. Try again.</p> : null}
        {!info && !home.error ? <p>Loading usage…</p> : null}
        {info && (
          <SettingsCard>
            <dl className="grid grid-cols-2 gap-ds-4 px-ds-4 py-ds-4 sm:grid-cols-3">
              {(
                [
                  ["Available", info.micros],
                  ["Spent to date", info.spent],
                  ["On hold", info.held],
                ] as const
              ).map(([label, amount]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs text-fg-secondary">{label}</dt>
                  <dd className="mt-ds-1 text-lg font-medium tabular-nums">{money(amount)}</dd>
                </div>
              ))}
            </dl>
            <div className="space-y-ds-2 px-ds-4 pb-ds-4 text-ui text-fg-secondary">
              {info.micros < info.turnReserve && (
                <p className="font-medium text-fg-primary" role="status">
                  You need {money(info.turnReserve)} available per bot. Ask the pilot operator for
                  credits.
                </p>
              )}
              <p>
                Each turn, including a follow-up, holds {money(info.turnReserve)}. You pay model and
                web search costs plus 10%, up to that amount. Unused credit returns to your balance.
              </p>
            </div>
          </SettingsCard>
        )}
      </Section>
      {info && (
        <Section title="Recent activity" description="Your last 20 bot turns, newest first.">
          <SettingsCard>
            {!info.ledger.length ? (
              <p className="px-ds-4 py-ds-4 text-ui text-fg-secondary">No bot activity yet.</p>
            ) : (
              <ul>
                {info.ledger.map((row, i) => (
                  <li
                    key={i}
                    className="flex min-h-(--ds-size-row-avatar) items-center justify-between gap-ds-3 px-ds-4 py-ds-2 text-ui"
                  >
                    <ModelLogo model={row.model} size={20} />
                    <div className="min-w-0 flex-1 wrap-anywhere">
                      <div className="font-medium">@{row.bot}</div>
                      <div className="mt-0.5 flex flex-wrap gap-x-ds-2 text-xs text-fg-secondary">
                        <span>
                          {new Date(row.at).toLocaleString([], {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        <span>{row.model}</span>
                      </div>
                    </div>
                    <span className="shrink-0 text-right tabular-nums">
                      {row.status === "reserved"
                        ? "On hold"
                        : row.status === "failed"
                          ? "No charge"
                          : money(row.charged ?? 0)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </SettingsCard>
        </Section>
      )}
    </>
  );
}
