import { useContext, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "cn";

import { CompactLayoutContext } from "@/components/compact-layout";
import { BandTitleContext, WindowBandContext } from "@/window/band";
import { EvenTitleRows } from "./even-title-rows";
import { settingsInset } from "./settings-classes";

/**
 * Layout blocks of the settings page, shared with the org-scoped sections in `src/settings/`. They
 * own the spacing, so the pages cannot drift apart: a heading (with its helper line, if any) is 12
 * above its block, and a block is 32 above the next heading. Rows sit in a SettingsCard.
 */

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
  children,
}: {
  readonly title: string;
  readonly description?: string | undefined;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section
      data-settings-section
      aria-label={title}
      className="mb-ds-section min-w-0 [overflow-wrap:anywhere] last:mb-0"
    >
      <SettingsSectionHeader title={title} description={description} actions={actions} />
      <div className="flex flex-col">{children}</div>
    </section>
  );
}

/** A section's title and helper line, with its action on the right. */
function SectionHeading({
  as: Heading,
  id,
  title,
  description,
  action,
  narrow = false,
}: {
  readonly as: "h2" | "h3";
  readonly id?: string;
  readonly title: string;
  readonly description?: string | undefined;
  readonly action?: ReactNode;
  readonly narrow?: boolean;
}) {
  if (useContext(EvenTitleRows))
    return (
      <div className="mb-ds-3">
        <div
          data-title-row=""
          className="flex h-(--ds-size-control) items-center justify-between gap-ds-3"
        >
          <Heading id={id} className="min-w-0 truncate text-ui font-medium">
            {title}
          </Heading>
          {/* A button's fill stops at its clear 1px edge: past the block by that much, they line up. */}
          {action && <div className="-mr-px flex shrink-0 items-center gap-ds-2">{action}</div>}
        </div>
        {description && <p className="mt-ds-1 text-xs text-fg-secondary">{description}</p>}
      </div>
    );
  const helper = description && <p className="mt-0.5 text-xs text-fg-secondary">{description}</p>;
  return (
    <div className="mb-ds-3">
      <div className="flex items-center justify-between gap-ds-3">
        <div className="min-w-0">
          <Heading id={id} className="text-ui font-medium">
            {title}
          </Heading>
          {!narrow && helper}
        </div>
        {/* A button is taller than the title; it must not push the block below further away. */}
        {action && <div className="-my-ds-1 flex shrink-0 items-center gap-ds-2">{action}</div>}
      </div>
      {narrow && helper}
    </div>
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
  if (inBand)
    return (
      <>
        <h2 className="sr-only">{title}</h2>
        {description && <p className="mb-ds-3 text-xs text-fg-secondary">{description}</p>}
        {actions &&
          createPortal(
            <div
              data-tauri-drag-region="false"
              className="ml-auto flex shrink-0 items-center gap-2"
            >
              {actions}
            </div>,
            band,
          )}
      </>
    );
  if (!compact)
    return <SectionHeading as="h2" title={title} description={description} action={actions} />;
  const titleHidden = COMPACT_HIDDEN_TITLES.has(title);
  return (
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
              !(titleHidden && inlineActions) && "mt-1",
            )}
          >
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

/**
 * One part of a page with several: its heading with its action on the right, then its content. 32
 * between parts. A part with nothing in it keeps its heading and shows EmptyState's compact line;
 * the full EmptyState is only for a page with nothing else on it.
 */
export function PageSection({
  title,
  description,
  action,
  label,
  narrow = false,
  children,
}: {
  readonly title: string;
  readonly description?: string | undefined;
  readonly action?: ReactNode;
  /** In a narrow pane: the helper line runs under the title and its action, not beside the action. */
  readonly narrow?: boolean;
  /** The section's name for assistive tech, when the heading alone does not say. */
  readonly label?: string;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      data-page-section
      {...(label ? { "aria-label": label } : { "aria-labelledby": id })}
      className="min-w-0 not-first:mt-ds-section"
    >
      <SectionHeading
        as="h3"
        id={id}
        title={title}
        description={description}
        action={action}
        narrow={narrow}
      />
      {children}
    </section>
  );
}

/**
 * The block a section's rows share. Each child is a row with its own padding (Row, or the classes in
 * settings-classes.ts), so the card itself has none.
 */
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
      className={cn("min-w-0 divide-y overflow-hidden rounded-ds-lg bg-surface-raised", className)}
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
  readonly hint?: ReactNode;
  readonly children: ReactNode;
  readonly inline?: boolean;
}) {
  return (
    <div
      data-settings-row
      data-inline={inline || undefined}
      className={cn(
        settingsInset,
        "flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-6",
      )}
    >
      <div className="min-w-0 md:max-w-[45%] md:shrink-0">
        <div className="text-ui font-medium">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-fg-secondary">{hint}</div>}
      </div>
      <div className="selectable max-w-full min-w-0 text-muted-foreground">{children}</div>
    </div>
  );
}

export function Mono({ children }: { readonly children: ReactNode }) {
  return <span className="font-mono text-xs">{children}</span>;
}
