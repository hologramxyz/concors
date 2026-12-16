import * as React from "react";
import { cn } from "cn";
import { nextToastPhase, type ToastPhase } from "./toast-phase";

const REDUCED = "(prefers-reduced-motion: reduce)";

/**
 * A toast: a glass surface that announces itself politely. It has a real exit: when `open` turns
 * false it stays mounted with `data-state="closed"` while it plays its exit (timing from the
 * tokens), then unmounts and calls `onExited`. Under reduced motion it goes at once.
 */
function Toast({
  open,
  onExited,
  title,
  description,
  action,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & {
  open: boolean;
  onExited?: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const [phase, setPhase] = React.useState<ToastPhase>(open ? "shown" : "gone");
  const exited = React.useRef(onExited);
  React.useLayoutEffect(() => {
    exited.current = onExited;
  });
  // `open` changed: move to the next phase during render (React's way to follow a prop).
  const [seenOpen, setSeenOpen] = React.useState(open);
  if (open !== seenOpen) {
    setSeenOpen(open);
    const instant = typeof window === "undefined" || window.matchMedia?.(REDUCED).matches === true;
    setPhase(nextToastPhase(phase, open, instant));
  }
  // Told once, when it has fully left (after its exit, or at once under reduced motion).
  const previous = React.useRef(phase);
  React.useEffect(() => {
    if (previous.current !== "gone" && phase === "gone") exited.current?.();
    previous.current = phase;
  }, [phase]);
  if (phase === "gone") return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-slot="toast"
      data-state={phase === "shown" ? "open" : "closed"}
      onAnimationEnd={(event) => {
        if (event.target !== event.currentTarget || phase !== "leaving") return;
        setPhase("gone");
      }}
      className={cn(
        "pointer-events-auto flex w-[min(360px,calc(100vw-32px))] items-start gap-ds-3 rounded-(--ds-toast-radius) bg-(--ds-toast-bg) p-ds-3 text-fg-primary [box-shadow:var(--ds-glass-edge),var(--ds-shadow-floating)] backdrop-blur-(--ds-glass-blur) backdrop-saturate-(--ds-glass-saturate) data-[state=closed]:animate-out data-[state=closed]:duration-(--ds-motion-duration-base-out) data-[state=closed]:ease-ds-in data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-top-2 data-[state=open]:animate-in data-[state=open]:duration-(--ds-motion-duration-base) data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-2 motion-reduce:animate-none",
        "[@media(prefers-reduced-transparency:reduce)]:bg-glass-solid [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none",
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-[length:var(--text-ui)] font-medium">{title}</p>
        {description && (
          <p className="text-[length:var(--text-ui)] text-fg-secondary">{description}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export { Toast };
