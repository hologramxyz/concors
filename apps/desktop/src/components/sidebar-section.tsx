import { useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export function SidebarSection({
  title,
  action: actionOf,
  children,
  compact = false,
  icon,
  label = false,
  defaultExpanded = true,
  lead,
  count,
  className,
  group = false,
  chevronEnd = false,
  inset = "px-2",
}: {
  title: string;
  /** Beside the title; given as a function, it is drawn for whether the section is open. */
  action?: ReactNode | ((expanded: boolean) => ReactNode);
  children: ReactNode;
  compact?: boolean;
  icon?: ReactNode;
  /** Titled in the small label style, a divider between groups rather than a heading. */
  label?: boolean;
  /** Whether the section starts open; it is not remembered once toggled. */
  defaultExpanded?: boolean;
  /** Between the chevron and the title: the group's own mark (Overview's groups). */
  lead?: ReactNode;
  /** Right after the title, in the toggle: how many it holds (Overview's groups). */
  count?: ReactNode;
  /** The header's own surface and spacing, where it differs from the sidebar's. */
  className?: string | undefined;
  /**
   * A group's header on a page (Overview's List and Board): taller, its name in the body size and
   * the foreground colour; the chevron and count stay muted.
   */
  group?: boolean;
  /** The chevron after the count rather than before the mark, so nothing sits left of the mark. */
  chevronEnd?: boolean;
  /** The toggle's side padding, where its content lines up with a list's own edges. */
  inset?: string;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const action = typeof actionOf === "function" ? actionOf(expanded) : actionOf;
  const id = useId();
  const chevron = (
    <ChevronRight
      className={`${label && !group ? "size-3.5" : "size-4"} shrink-0 transition-transform ${expanded ? "rotate-90" : ""}`}
    />
  );
  return (
    <section aria-label={title}>
      <div
        // Its keyboard focus ring runs the whole header, its count or action too, not the toggle alone.
        className={`group/section flex items-center gap-1 rounded-md hover:bg-sidebar-accent/70 has-[:focus-visible:not([data-pointer-focus])]:bg-sidebar-accent/70 has-[>h2>button:focus-visible:not([data-pointer-focus])]:outline-2 ${compact ? "h-[32px] justify-center" : group ? "h-[36px]" : label ? "h-7" : "h-8"} ${className ?? ""}`}
      >
        {compact && action ? (
          <>
            <h2 className="sr-only">{title}</h2>
            {action}
          </>
        ) : (
          <h2 className="min-w-0 flex-1">
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={id}
              onClick={() => setExpanded(!expanded)}
              className={`flex items-center rounded-md font-medium text-muted-foreground ${group ? "" : "group-hover/section:text-sidebar-foreground"} ${label && !group ? "text-xs" : "text-ui"} ${compact ? "sidebar-rail-control" : `${group ? "h-[36px]" : label ? "h-7" : "h-8"} w-full gap-2 ${inset} py-1.5 outline-none`}`}
            >
              {compact ? <span aria-hidden="true">{icon}</span> : !chevronEnd && chevron}
              {!compact && lead}
              <span className={compact ? "sr-only" : group ? "text-foreground" : undefined}>
                {title}
              </span>
              {!compact && count}
              {!compact && chevronEnd && chevron}
            </button>
          </h2>
        )}
        {!compact && action}
      </div>
      <div
        id={id}
        className="sidebar-collapse"
        data-collapsed={(!expanded && !(compact && action)) || undefined}
      >
        <div>{children}</div>
      </div>
    </section>
  );
}

/**
 * What a sidebar section says when it has nothing to list.
 *
 * Indented to sit under the section's own name, one step quieter and smaller than both the heading
 * above it and a real item, so an empty section reads as absence rather than as something to act
 * on. All three sections share this so they cannot drift apart again.
 */
export function SidebarEmpty({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  /** `alert` keeps the same shape for a failure, which is still not a list item. */
  tone?: "muted" | "alert";
}) {
  return (
    <p
      {...(tone === "alert" ? { role: "alert" } : {})}
      className={`mt-1 py-1.5 pr-2 pl-8 text-xs ${
        tone === "alert" ? "text-destructive" : "text-muted-foreground/70"
      }`}
    >
      {children}
    </p>
  );
}
