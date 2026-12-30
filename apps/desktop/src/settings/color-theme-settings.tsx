import { EmptyState } from "@/components/ui/empty-state";
import { BUILTIN_THEME_IDS } from "@concors/protocol";
import { useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import { useColorThemes } from "@/theme/color-theme-context";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { settingsInset } from "@/views/settings-classes";
import { Section, SettingsCard } from "@/views/settings-primitives";

export function ColorThemeSettings() {
  const { themes, selected, select, mode, catalog, error, refresh } = useColorThemes();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyExample = async () => {
    if (!catalog) return;
    try {
      await navigator.clipboard.writeText(
        `Create a Concors color theme in this machine's theme directory:\n${catalog.directory}\n\nCreate the directory if needed, then save a file named my-theme.json. Use this JSON as a starting point:\n${JSON.stringify({ version: 1, id: "my-theme", name: "My theme", extends: "cobalt", light: { accent: "#3055bb" }, dark: { accent: "#a4bbff", terminal: { blue: "#a4bbff" } } }, null, 2)}\n\nUse a unique lowercase ID and six- or eight-digit hex colors. The app reloads files automatically; select the result in Settings → Appearance. No daemon restart is needed. Base palettes: ${BUILTIN_THEME_IDS.join(", ")}. Both modes inherit unspecified colors from the base. You can override background, foreground, surface, sidebar, muted, mutedForeground, border, accent, accentForeground, selection, and terminal colors. Save atomically with a temporary file and rename when finished. Keep each JSON file below 32 KiB.`,
      );
      setCopyError(null);
      setCopied(true);
    } catch {
      setCopyError("Could not copy. Check clipboard access and try again.");
    }
  };
  return (
    <Section title="Color theme">
      <fieldset>
        <legend className="sr-only">Color theme</legend>
        {/* Each tile has its hover fill around its sample; the samples line up with the blocks. */}
        <div className="-mx-ds-2 -mt-ds-2 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {themes.map((theme) => {
            const c = theme[mode],
              active = theme.id === selected.id;
            return (
              <label
                key={theme.id}
                className="group relative min-w-0 cursor-pointer rounded-lg border p-2 transition-colors hover:bg-muted/70 has-focus-visible:ring-1 has-focus-visible:ring-ring"
              >
                <input
                  className="sr-only"
                  type="radio"
                  name="color-theme"
                  aria-label={theme.name}
                  checked={active}
                  onChange={() => select(theme.id)}
                />
                <span
                  aria-hidden="true"
                  // The selected one's edge is on its sample, so its name stays outside like the rest.
                  className={cn(
                    "flex h-20 overflow-hidden rounded-md border",
                    active && "border-fg-primary",
                  )}
                  style={{ background: c.background, borderColor: active ? undefined : c.border }}
                >
                  <span
                    className="flex w-1/4 shrink-0 flex-col gap-2 p-2"
                    style={{ background: c.sidebar }}
                  >
                    <span className="mt-1 h-1.5 rounded-full" style={{ background: c.accent }} />
                    <span
                      className="h-1 rounded-full"
                      style={{ background: c.mutedForeground, opacity: 0.6 }}
                    />
                    <span
                      className="h-1 w-2/3 rounded-full"
                      style={{ background: c.mutedForeground, opacity: 0.4 }}
                    />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col justify-center gap-2 p-2">
                    <span
                      className="h-1.5 w-3/4 rounded-full"
                      style={{ background: c.foreground, opacity: 0.85 }}
                    />
                    <span
                      className="h-1 w-full rounded-full"
                      style={{ background: c.mutedForeground, opacity: 0.55 }}
                    />
                    <span
                      className="flex h-5 items-center justify-end rounded border px-1"
                      style={{ background: c.surface, borderColor: c.border }}
                    >
                      <span className="size-2 rounded-full" style={{ background: c.accent }} />
                    </span>
                  </span>
                </span>
                <span className="mt-2 flex items-center gap-2 px-1 pb-1 text-sm font-medium">
                  <span className="truncate">{theme.name}</span>
                  {active && (
                    <Check className="ml-auto size-ds-icon-sm shrink-0" aria-hidden="true" />
                  )}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <SettingsCard className="mt-ds-3">
        <div className={cn("space-y-3", settingsInset)}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">Custom themes</h3>
            {catalog && (
              <Button variant="ghost" size="md" onClick={refresh}>
                <RefreshCw /> Refresh themes
              </Button>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Ask an agent to create a theme, or edit a JSON file yourself.
          </p>
          {catalog ? (
            <>
              <code
                className="selectable block text-xs break-all text-muted-foreground"
                aria-label="Theme directory"
              >
                {catalog.directory}
              </code>
              <Button variant="outline" size="md" onClick={() => void copyExample()}>
                <Copy /> {copied ? "Instructions copied" : "Copy theme instructions"}
              </Button>
              {catalog.issues.map((issue, index) => (
                <p
                  role="status"
                  key={`${issue.file}:${index}`}
                  className="text-sm text-destructive"
                >
                  <span className="font-medium">{issue.file}:</span> {issue.message}
                </p>
              ))}
            </>
          ) : (
            <EmptyState compact title="No machine with custom themes connected" inset="flush" />
          )}
          {(error || copyError) && (
            <p role="status" className="text-sm text-destructive">
              {error ?? copyError}
            </p>
          )}
        </div>
      </SettingsCard>
    </Section>
  );
}
