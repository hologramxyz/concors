import * as React from "react";
import { cn } from "cn";
import { Dialog as DialogPrimitive } from "radix-ui";

import { Button } from "@/components/ui/button";
import { XIcon } from "lucide-react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { useMobileDrawerGesture } from "./mobile-drawer";

const DrawerContext = React.createContext<{ open: boolean; dismiss(): void }>({
  open: false,
  dismiss: () => undefined,
});

function Dialog({
  open,
  defaultOpen = false,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const [localOpen, setLocalOpen] = React.useState(defaultOpen);
  const change = (next: boolean) => {
    if (open === undefined) setLocalOpen(next);
    onOpenChange?.(next);
  };
  return (
    <DrawerContext value={{ open: open ?? localOpen, dismiss: () => change(false) }}>
      <DialogPrimitive.Root
        data-slot="dialog"
        open={open ?? localOpen}
        onOpenChange={change}
        {...props}
      />
    </DrawerContext>
  );
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  skipExitAnimation,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay> & { skipExitAnimation?: boolean }) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-scrim duration-(--ds-motion-duration-slow) data-open:animate-in data-open:fade-in-0",
        !skipExitAnimation &&
          "data-closed:animate-out data-closed:duration-(--ds-motion-duration-slow-out) data-closed:fade-out-0",
        className,
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  size = "default",
  showCloseButton = true,
  closeLabel = "Close",
  headerActions,
  skipExitAnimation = false,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ref: forwardedRef,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  /**
   * `media` grows with what it shows (an image at its own size) up to the window's edges.
   * `fullscreen` covers the whole screen on a phone, where every other size is a bottom sheet;
   * elsewhere it is `media`.
   */
  size?: "default" | "wide" | "media" | "fullscreen";
  showCloseButton?: boolean;
  closeLabel?: string;
  headerActions?: React.ReactNode;
  skipExitAnimation?: boolean;
}) {
  const phone = React.useContext(CompactLayoutContext);
  const fullscreen = phone && size === "fullscreen";
  /** Shown as a bottom sheet. */
  const compact = phone && !fullscreen;
  const drawer = React.useContext(DrawerContext);
  const [content, setContent] = React.useState<HTMLDivElement | null>(null);
  const overlay = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useCallback(
    (element: HTMLDivElement | null) => {
      setContent(element);
      if (typeof forwardedRef === "function") return forwardedRef(element);
      if (forwardedRef) forwardedRef.current = element;
    },
    [forwardedRef],
  );
  useMobileDrawerGesture(content, overlay, compact, drawer.open, drawer.dismiss);
  const returnFocus = React.useRef<HTMLElement | null>(null);
  return (
    <DialogPortal>
      <DialogOverlay
        ref={overlay}
        className={compact ? "mobile-drawer-overlay" : undefined}
        skipExitAnimation={skipExitAnimation}
      />
      <DialogPrimitive.Content
        ref={contentRef}
        data-slot="dialog-content"
        data-size={size}
        data-mobile-drawer={compact || undefined}
        data-mobile-fullscreen={fullscreen || undefined}
        onOpenAutoFocus={(event) => {
          returnFocus.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          onOpenAutoFocus?.(event);
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (!phone || event.defaultPrevented) return;
          event.preventDefault();
          requestAnimationFrame(() => {
            const previous = returnFocus.current;
            const target =
              previous?.isConnected && !previous.closest("[inert]")
                ? previous
                : (document.querySelector<HTMLElement>(
                    "#mobile-sidebar:not([inert]) .mobile-account-trigger",
                  ) ?? document.getElementById("mobile-sidebar-toggle"));
            const nextDialog = document.querySelector(
              '[data-slot="dialog-content"][data-state="open"]',
            );
            if (!nextDialog || (target && nextDialog.contains(target))) target?.focus();
          });
        }}
        className={cn(
          "chat-scroll fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] min-w-0 -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto overscroll-contain rounded-ds-xl ds-floating p-6 text-sm text-fg-primary duration-(--ds-motion-duration-slow) ease-ds-out outline-none motion-reduce:animate-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95",
          !skipExitAnimation &&
            "data-closed:animate-out data-closed:duration-(--ds-motion-duration-slow-out) data-closed:fade-out-0 data-closed:zoom-out-95",
          (size === "default" || size === "wide") && "overflow-x-hidden wrap-anywhere",
          fullscreen
            ? "inset-0 h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 gap-0 overflow-hidden rounded-none bg-black p-0 ring-0"
            : size === "media" || size === "fullscreen"
              ? // Centred by its margins: a fit-content box placed at left: 50% could only grow
                // into the right half of the window.
                "inset-x-0 mx-auto w-fit max-w-[calc(100vw-2rem)] min-w-[min(28rem,calc(100vw-2rem))] translate-x-0"
              : size === "wide"
                ? "max-w-3xl"
                : "max-w-xl",
          className,
        )}
        {...props}
      >
        {compact && <div className="mobile-drawer-handle" aria-hidden="true" />}
        {children}
        {(showCloseButton || headerActions) && (
          <div
            data-slot="dialog-actions"
            className="absolute top-3 right-3 flex items-center gap-1"
          >
            {headerActions}
            {showCloseButton && (
              <DialogPrimitive.Close data-slot="dialog-close" asChild>
                <Button variant="ghost" size="icon">
                  <XIcon className="size-ds-icon-sm" />
                  <span className="sr-only">{closeLabel}</span>
                </Button>
              </DialogPrimitive.Close>
            )}
          </div>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex min-w-0 shrink-0 flex-col gap-2 pr-8", className)}
      {...props}
    />
  );
}

function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-body"
      className={cn(
        "chat-scroll min-h-0 min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain",
        className,
      )}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        // No strip of its own (one surface per dialog): the actions sit apart by spacing.
        "-mx-6 -mb-6 flex shrink-0 flex-col-reverse gap-2 rounded-b-ds-xl p-6 pt-2 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("font-heading ds-page-title break-words", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-fg-secondary *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
