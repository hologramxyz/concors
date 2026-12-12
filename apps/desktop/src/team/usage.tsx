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
            size="sm"
            disabled={home.pending}
            onClick={() => void home.refresh()}
          >
            <RefreshCw className="size-3.5" />
            Refresh
          </Button>
        }
      >
        {home.error ? <p role="alert">Couldn’t refresh usage. Try again.</p> : null}
        {!info && !home.error ? <p>Loading usage…</p> : null}
        {info && (
          <SettingsCard>
            <dl className="grid grid-cols-2 gap-4 px-4 py-4 sm:grid-cols-3">
              {(
                [
                  ["Available", info.micros],
                  ["Spent to date", info.spent],
                  ["On hold", info.held],
                ] as const
              ).map(([label, amount]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">{money(amount)}</dd>
                </div>
              ))}
            </dl>
            <div className="space-y-2 border-t px-4 py-3 text-ui text-muted-foreground">
              {info.micros < info.turnReserve && (
                <p className="font-medium text-foreground" role="status">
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
              <p className="px-4 py-4 text-ui text-muted-foreground">No bot activity yet.</p>
            ) : (
              <ul className="divide-y">
                {info.ledger.map((row, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-4 py-3 text-ui">
                    <ModelLogo model={row.model} size={18} />
                    <div className="min-w-0 flex-1 wrap-anywhere">
                      <div className="font-medium">@{row.bot}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {new Date(row.at).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}{" "}
                        · {row.model}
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
