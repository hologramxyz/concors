import { useCallback, useEffect, useRef, useState } from "react";
import { OpenOverviewContext } from "./open-overview";
import { useStatusOnOpen } from "./use-status-on-open";
import { X } from "lucide-react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { ChatFrameContext } from "@/agents/chat-frame";
import { Button } from "@/components/ui/button";
import { PaneVisibilityContext } from "@/components/compact-layout";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { SupervisorActions } from "./actions";
import { BotIcon } from "./bot-icon";
import { needsYouLine } from "./needs-you-rows";
import { SupervisorChat } from "./supervisor-chat";
import type { SupervisorSession } from "./use-supervisor";

/**
 * The Supervisor as a quick chat over Overview: a round button with its avatar at the bottom right,
 * and above it, while open, its chat in a popup. Neither dims or blocks the page: the board under
 * the popup still scrolls and answers, and clicking it leaves the popup open. The button, the
 * popup's close button and Escape close it. The chat stays mounted while closed, so a draft or a
 * scrolled place is where it was; it only counts as seen while the popup shows.
 */
export function SupervisorQuickChat({
  workspace,
  connected,
  session,
  open,
  onOpenChange,
  count,
  onOpenAgent,
  onOpenProject,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  session: SupervisorSession;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What needs the person: a dot on the button when any. */
  count: number;
  onOpenAgent: (id: string) => void;
  onOpenProject: (projectId: string) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  // Where the chat puts its message list's button: in this header, before the options menu.
  const [messageList, setMessageList] = useState<HTMLSpanElement | null>(null);
  // Opening it shows what changed since the person last looked, once.
  useStatusOnOpen(open);
  const closeToOverview = useCallback(() => onOpenChange(false), [onOpenChange]);
  // Escape closes it, unless something else took the key first: a menu or dialog, or the chat
  // stopping its running turn (it handles Escape before this, and marks it handled).
  useEffect(() => {
    if (!open) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (
        document.querySelector(
          ':is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]):not([data-state="closed"])',
        )
      )
        return;
      const inside = popup.current?.contains(document.activeElement);
      onOpenChange(false);
      if (inside) button.current?.focus();
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [open, onOpenChange]);
  return (
    <>
      <div
        ref={popup}
        role="region"
        aria-label="Supervisor"
        data-supervisor-popup=""
        hidden={!open}
        // Above the button, anchored to its right edge: about 400 by 600, never taller than the
        // page leaves above the button.
        className={cn(
          "absolute right-4 bottom-[84px] z-30 flex h-[min(600px,calc(100%-100px))] w-[min(400px,calc(100%-32px))] min-w-0 origin-bottom-right flex-col overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10",
          open && "animate-in duration-100 fade-in-0 zoom-in-95 motion-reduce:animate-none",
        )}
      >
        {/* The logo sets the left edge the messages and updates start at (see ChatFrameContext). */}
        <div data-supervisor-header="" className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-5">
          <BotIcon
            shape="supervisor"
            animate={open}
            working={session.working}
            className="size-[20px] shrink-0 text-foreground"
            aria-hidden="true"
          />
          <h2 className="min-w-0 flex-1 truncate text-ui font-medium">Supervisor</h2>
          <span ref={setMessageList} data-message-list-slot="" className="contents" />
          <SupervisorActions workspace={workspace} />
          <SidebarTooltip place="title-bar" content="Close">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close Supervisor"
              onClick={() => {
                onOpenChange(false);
                button.current?.focus();
              }}
            >
              <X />
            </Button>
          </SidebarTooltip>
        </div>
        <PaneVisibilityContext value={open}>
          <ChatFrameContext value={{ popup: true, messageList }}>
            {/* Overview is under it: bringing it up shuts the popup. */}
            <OpenOverviewContext value={closeToOverview}>
              <SupervisorChat
                workspace={workspace}
                connected={connected}
                session={session}
                onOpenAgent={onOpenAgent}
                onOpenProject={onOpenProject}
              />
            </OpenOverviewContext>
          </ChatFrameContext>
        </PaneVisibilityContext>
        {/* Under the header, the timeline fades in as the chat's does into its composer, so items
            never meet the header with a hard edge. After the chat, so it lies over the timeline. */}
        <div
          aria-hidden="true"
          data-supervisor-top-fade=""
          className="pointer-events-none absolute inset-x-0 top-11 h-[24px] bg-linear-to-b from-popover to-transparent"
        />
      </div>
      <SupervisorButton
        ref={button}
        open={open}
        count={count}
        working={session.working}
        onClick={() => onOpenChange(!open)}
        className="absolute right-4 bottom-4"
      />
    </>
  );
}

/**
 * The round button with the Supervisor's avatar that opens its quick chat (its sheet on a phone),
 * on the elevated surface menus use. Its eyes blink, and glance while it works; a dot in the
 * Needs you colour says something waits on the person.
 */
export function SupervisorButton({
  ref,
  open,
  count,
  working,
  onClick,
  className,
}: {
  ref?: React.Ref<HTMLButtonElement>;
  open: boolean;
  count: number;
  working: boolean;
  onClick: () => void;
  /** Where it floats. */
  className: string;
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={count ? `Supervisor, ${needsYouLine(count)}` : "Supervisor"}
      aria-expanded={open}
      data-supervisor-button=""
      onClick={onClick}
      className={cn(
        "z-30 flex size-14 items-center justify-center rounded-full bg-popover text-foreground shadow-lg ring-1 ring-foreground/10 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [@media(hover:none)]:hover:bg-popover",
        className,
      )}
    >
      <BotIcon
        shape="supervisor"
        animate
        working={working}
        className="size-[30px]"
        aria-hidden="true"
      />
      {count > 0 && (
        <span data-supervisor-button-dot="" className="absolute top-1 right-1 flex">
          <SidebarDot dot="attention" />
        </span>
      )}
    </button>
  );
}
