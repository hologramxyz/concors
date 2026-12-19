import { useContext, useLayoutEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { CompactLayoutContext } from "@/components/compact-layout";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import type { paneProfiles } from "./tab-profiles";
import { useSteadyInSave } from "./steady-save";

type Option = ReturnType<typeof paneProfiles>[number];

/** How the row shows: with its words, as its marks alone, or not at all. */
type Fit = "labels" | "icons" | "none";

// 4px between chips and inside them keeps the desktop row narrow, so a split pane shows its words for
// longer before it falls back to the marks.
const LOOK = "gap-[4px] text-fg-secondary";

/**
 * The start screen's other ways to begin, beside the prompt box: everything the new-tab menu lists
 * after New chat, opened in this pane. On desktop they are one row, never cut or wrapped, since how
 * wide it is depends on the terminal profiles someone has saved: with their words where they fit,
 * as their marks alone (each named by its tooltip) where only those fit, and otherwise not at all.
 * The new-tab menu offers the same things when the row is hidden. A phone has no panes to widen, so
 * there they wrap, with their words.
 */
export function StartOptions({
  options,
  disabled,
  onOpen,
}: {
  options: readonly Option[];
  disabled: boolean;
  onOpen: (option: Option) => void;
}) {
  const compact = useContext(CompactLayoutContext);
  // A split's new pane shows these during the split's own save (see `useSteadyInSave`).
  const steadyInSave = useSteadyInSave();
  const box = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit>("labels");
  const shown = options.filter((option) => option.profile !== "chat");
  const names = shown.map((option) => option.label).join("\n");
  useLayoutEffect(() => {
    const outer = box.current;
    const inner = row.current;
    if (compact || !outer || !inner) return;
    // The row's size each way, from a copy that is never seen, whichever way it shows now.
    const size = (labels: boolean) => {
      const copy = inner.cloneNode(true) as HTMLElement;
      copy.setAttribute("aria-hidden", "true");
      copy.inert = true;
      copy.style.position = "absolute";
      copy.style.visibility = "hidden";
      for (const button of copy.querySelectorAll("button"))
        button.className = buttonVariants({
          variant: "outline",
          size: labels ? "md" : "icon",
          className: LOOK,
        });
      for (const label of copy.querySelectorAll("[data-start-label]"))
        label.className = labels ? "truncate" : "sr-only";
      outer.appendChild(copy);
      const area = { width: copy.offsetWidth, height: copy.offsetHeight };
      copy.remove();
      return area;
    };
    const measure = () => {
      const fits = (area: { width: number; height: number }) =>
        area.width <= outer.clientWidth && area.height <= outer.clientHeight;
      setFit(fits(size(true)) ? "labels" : fits(size(false)) ? "icons" : "none");
    };
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    measure();
    return () => observer.disconnect();
  }, [compact, names]);
  const iconsOnly = !compact && fit !== "labels";
  return (
    <div
      ref={box}
      className={compact ? undefined : "relative flex h-full justify-center overflow-hidden"}
    >
      <div
        ref={row}
        role="group"
        aria-label="Start with"
        className={
          compact
            ? "flex flex-wrap justify-center gap-2"
            : // `invisible` also takes the buttons out of the Tab order and the accessibility tree.
              `flex h-fit w-max shrink-0 gap-[4px] ${fit === "none" ? "invisible" : ""}`
        }
      >
        {shown.map((option) => (
          <SidebarTooltip
            key={option.id}
            place="above"
            content={iconsOnly ? option.label : undefined}
          >
            <Button
              variant="outline"
              size={iconsOnly ? "icon" : "md"}
              className={compact ? "text-fg-secondary" : LOOK}
              data-steady-while-creating
              {...steadyInSave}
              disabled={disabled}
              onClick={() => onOpen(option)}
            >
              <option.icon className="size-ds-icon-md shrink-0" aria-hidden="true" />
              {/* Its name, said by the button even when only its icon shows. */}
              <span data-start-label="" className={iconsOnly ? "sr-only" : "truncate"}>
                {option.label}
              </span>
            </Button>
          </SidebarTooltip>
        ))}
      </div>
    </div>
  );
}
