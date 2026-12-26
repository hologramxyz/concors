import { Children, useState, type ComponentProps } from "react";
import { Collapse } from "./collapse";

/**
 * The native disclosure with the app's fold: `<Details>` is a `<details>` whose first child is its
 * `<summary>`, and the rest opens and shuts as a Collapse does. Style what follows its state (a
 * chevron) on `data-expanded`, which changes as it is pressed; `open` stays until it has shut.
 */
export function Details({
  defaultOpen = false,
  onOpenChange,
  children,
  ...props
}: Omit<ComponentProps<"details">, "open" | "onToggle" | "onClick"> & {
  defaultOpen?: boolean;
  /** Told when the reader opens or shuts it, for an owner that mounts it again. */
  onOpenChange?: ((open: boolean) => void) | undefined;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [shown, setShown] = useState(defaultOpen);
  const [summary, ...content] = Children.toArray(children);
  return (
    <details
      {...props}
      open={shown}
      data-expanded={open ? "" : undefined}
      onClick={(event) => {
        const { target, currentTarget } = event;
        // A press on its own summary, by pointer or key; not on a control inside it.
        if (event.defaultPrevented || !(target instanceof Element)) return;
        const pressed = target.closest("summary, button, a, input");
        if (pressed?.parentElement !== currentTarget || pressed.tagName !== "SUMMARY") return;
        event.preventDefault();
        setOpen(!open);
        onOpenChange?.(!open);
        if (!open) setShown(true);
      }}
      // Opened by the browser (a search on the page, a link to a place inside).
      onToggle={(event) => {
        if (!event.currentTarget.open || shown) return;
        setOpen(true);
        setShown(true);
        onOpenChange?.(true);
      }}
    >
      {summary}
      <Collapse open={open} keep onClosed={() => setShown(false)}>
        {content}
      </Collapse>
    </details>
  );
}
