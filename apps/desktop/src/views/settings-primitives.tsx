import { useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "cn";

import { CompactLayoutContext } from "@/components/compact-layout";
import { Separator } from "@/components/ui/separator";
import { BandTitleContext, WindowBandContext } from "@/window/band";

/** Layout blocks of the settings page, shared with the org-scoped sections in `src/settings/`. */

/** On the phone the section picker already names these pages, so their heading is for screen readers. */
const COMPACT_HIDDEN_TITLES = new Set([
  "About",
  "Agent notifications",
  "Agent providers",
  "Billing",
  "Machines",
  "MCP servers",
  "Plugins",
  "SSH keys",
  "Subscriptions",
  "Team",
]);

export function Section({
  title,
  description,
  actions,
  empty = false,
  children,
}: {
  readonly title: string;
  readonly description?: string | undefined;
  readonly actions?: ReactNode;
  /** The page is one empty state: it takes the page's height, so the state is in its middle. */
  readonly empty?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <section
      data-settings-section
      data-settings-empty={empty ? "" : undefined}
      aria-label={title}
      className={cn(
        "mb-ds-section min-w-0 [overflow-wrap:anywhere] last:mb-0",
        empty && "flex flex-1 flex-col",
      )}
    >
      <SettingsSectionHeader title={title} description={description} actions={actions} />
      <div className={cn("flex flex-col", empty && "min-h-[50dvh] flex-1")}>{children}</div>
    </section>
  );
}

export function SettingsSectionHeader({
  title,
  description,
  actions,
  inlineActions = false,
}: {
  readonly title: string;
  readonly description?: string | undefined;
  readonly actions?: ReactNode | undefined;
  /** Keeps the actions beside the description on the phone too, instead of on a row below it. */
  readonly inlineActions?: boolean;
}) {
  const compact = useContext(CompactLayoutContext);
  const band = useContext(WindowBandContext);
  // The page's own heading: the window's band shows it, and has the page's actions at its end.
  const inBand = useContext(BandTitleContext) === title && !!band;
  const titleHidden = inBand || (compact && COMPACT_HIDDEN_TITLES.has(title));
  return (
    <>
      <div
        data-settings-heading
        className={cn(
          "grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-start",
          inlineActions && "grid-cols-[minmax(0,1fr)_auto] items-center",
        )}
      >
        <div className="min-w-0">
          <h2 className={titleHidden ? "sr-only" : "ds-page-title"}>{title}</h2>
          {description && (
            <p
              className={cn(
                "text-sm text-muted-foreground",
                !(titleHidden && inlineActions) && !inBand && "mt-1",
              )}
            >
              {description}
            </p>
          )}
        </div>
        {actions && !inBand && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        {actions &&
          inBand &&
          createPortal(
            <div
              data-tauri-drag-region="false"
              className="ml-auto flex shrink-0 items-center gap-2"
            >
              {actions}
            </div>,
            band,
          )}
      </div>
      {!compact && (!titleHidden || description || (actions && !inBand)) && (
        <Separator className="my-ds-group" />
      )}
    </>
  );
}

/** A consistent surface for related settings without prescribing the controls inside it. */
export function SettingsCard({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div
      data-settings-card
      // The raised card surface, as the Tasks board's cards: no outline, no shadow.
      className={cn("min-w-0 overflow-hidden rounded-ds-lg bg-surface-raised", className)}
    >
      {children}
    </div>
  );
}

export function Row({
  label,
  hint,
  children,
  inline = false,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly children: ReactNode;
  readonly inline?: boolean;
}) {
  return (
    <div
      data-settings-row
      data-inline={inline || undefined}
      className="flex flex-col gap-3 px-ds-group py-3.5 md:flex-row md:items-center md:justify-between md:gap-6"
    >
      <div className="min-w-0 md:max-w-[45%] md:shrink-0">
        <div className="font-medium">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
      </div>
      <div className="selectable max-w-full min-w-0 text-muted-foreground">{children}</div>
    </div>
  );
}

export function Mono({ children }: { readonly children: ReactNode }) {
  return <span className="font-mono text-xs">{children}</span>;
}
