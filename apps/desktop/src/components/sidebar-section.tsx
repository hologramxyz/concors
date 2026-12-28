import { CompactLayoutContext } from "./compact-layout";
import { useContext, useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Collapse } from "@/components/ui/collapse";

export function SidebarSection({
  title,
  action: actionOf,
  children,
  compact = false,
  icon,
  defaultExpanded = true,
}: {
  title: string;
  /** Beside the title; given as a function, it is drawn for whether the section is open. */
  action?: ReactNode | ((expanded: boolean) => ReactNode);
  children: ReactNode;
  compact?: boolean;
  icon?: ReactNode;
  /** Whether the section starts open; it is not remembered once toggled. */
  defaultExpanded?: boolean;
}) {
  const phone = useContext(CompactLayoutContext);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const action = typeof actionOf === "function" ? actionOf(expanded) : actionOf;
  const id = useId();
  return (
    <section aria-label={title}>
      <div
        data-sidebar-section-header=""
        className={`flex h-(--ds-size-control-lg) items-center gap-ds-1 ${compact ? "justify-center" : ""}`}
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
              className={`flex cursor-pointer items-center rounded-ds-sm text-muted-foreground outline-none hover:text-sidebar-foreground focus-visible:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-focus ${phone ? "gap-ds-2 text-ui font-medium" : "gap-ds-1 text-xs font-semibold"} ${compact ? "sidebar-rail-control" : "h-(--ds-size-control-lg) w-full px-ds-2"}`}
            >
              {compact ? (
                <span aria-hidden="true">{icon}</span>
              ) : (
                <ChevronRight
                  className={`${phone ? "size-ds-icon-sm" : "order-last size-ds-icon-xs"} transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none ${expanded ? "rotate-90" : ""}`}
                />
              )}
              <span className={compact ? "sr-only" : undefined}>{title}</span>
            </button>
          </h2>
        )}
        {!compact && action}
      </div>
      <Collapse id={id} open={expanded || !!(compact && action)} keep>
        {children}
      </Collapse>
    </section>
  );
}
