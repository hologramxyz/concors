import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { TextSearch } from "lucide-react";
import { Popover } from "radix-ui";
import { botPreview } from "./bot-instruction";
import { CompactLayoutContext } from "@/components/compact-layout";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { EdgeFade } from "@/components/ui/edge-fade";
import { ControlTooltip } from "./control-tooltip";
import { firstBelow } from "./message-geometry";
import type { MessageEntry } from "./message-index";

export function MessageNavigation({
  entries,
  viewport,
  onJump,
  loading,
  error,
  onRetry,
  hasEarlier,
  hasNewer,
}: {
  entries: MessageEntry[];
  viewport: RefObject<HTMLDivElement | null>;
  onJump: (entry: MessageEntry) => Promise<void>;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  hasEarlier: boolean;
  hasNewer: boolean;
}) {
  const titleId = useId();
  const compact = useContext(CompactLayoutContext);
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const [active, setActive] = useState<string | null>(null);
  // A rail needs somewhere to jump: a single message, or messages that all fit on screen, show none.
  const [scrolls, setScrolls] = useState(false);
  const [open, setOpen] = useState(false);
  const [jumping, setJumping] = useState(false);
  const [jumpError, setJumpError] = useState<string | null>(null);
  const rail = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const candidate = useRef<number | null>(null);
  const engaged = useRef(false);
  const attention = hovered ?? focused;
  const clearHover = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    engaged.current = false;
    candidate.current = null;
    setHovered(null);
  }, []);
  const hover = useCallback((index: number) => {
    candidate.current = index;
    if (engaged.current) setHovered(index);
    else if (!timer.current)
      timer.current = setTimeout(() => {
        timer.current = null;
        engaged.current = true;
        setHovered(candidate.current);
      }, 150);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      setScrolls(hasEarlier || hasNewer || el.scrollHeight - el.clientHeight > 2);
      // Several prompts can fit in the final viewport. At the bottom, select the
      // final prompt rather than whichever one happens to sit near the top.
      // Allow for fractional scroll positions and rounded viewport dimensions.
      if (!hasNewer && el.scrollHeight - Math.max(0, el.scrollTop) - el.clientHeight <= 2) {
        setActive(entries.at(-1)?.id ?? null);
        return;
      }
      const inset = Math.max(36, Number.parseFloat(getComputedStyle(el).scrollPaddingTop) || 0);
      // A jump lands its message a fraction of a pixel below the line, so the line allows for one.
      const top = el.getBoundingClientRect().top + inset + 1;
      const messages = el.querySelectorAll<HTMLElement>("[data-user-message]");
      const index = Math.max(0, firstBelow(messages, top, "top") - 1);
      setActive(messages[index]?.dataset.userMessage ?? null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    el.addEventListener("scroll", schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    observer.observe(el);
    schedule();
    return () => {
      el.removeEventListener("scroll", schedule);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [viewport, entries, hasEarlier, hasNewer]);
  const jump = useCallback(
    async (entry: MessageEntry) => {
      if (jumping) return;
      setJumping(true);
      setJumpError(null);
      try {
        await onJump(entry);
        setOpen(false);
        clearHover();
      } catch (cause) {
        setJumpError(cause instanceof Error ? cause.message : "Could not find this message.");
      } finally {
        setJumping(false);
      }
    },
    [jumping, onJump, clearHover],
  );
  if (!entries.length && !loading && !error && !hasEarlier) return null;
  const problem = jumpError ?? error;
  const list = open && (
    <>
      {hasEarlier && (
        <p className="px-2 py-2 text-xs text-muted-foreground">
          Scroll up in the conversation to load earlier messages.
        </p>
      )}
      {error && (
        <button
          className="w-full rounded-ds-sm px-ds-2 py-ds-2 text-left text-sm hover:bg-fill-hover"
          onClick={onRetry}
        >
          Retry loading messages
        </button>
      )}
      {entries.map((entry, index) => (
        <button
          key={entry.id}
          disabled={jumping}
          aria-current={entry.id === active ? "location" : undefined}
          className="flex w-full gap-2.5 rounded-ds-sm px-ds-2 py-ds-2 text-left text-sm hover:bg-fill-hover disabled:opacity-50 aria-[current=location]:bg-fill-active"
          onClick={() => void jump(entry)}
        >
          <span className="w-5 shrink-0 text-muted-foreground tabular-nums">{index + 1}</span>
          <span className="line-clamp-2 min-w-0 break-words">{botPreview(entry.preview)}</span>
        </button>
      ))}
    </>
  );
  const notes = (
    <>
      {(loading || jumping) && (
        <p role="status" className="px-2 pt-2 pb-1 text-xs text-muted-foreground">
          {jumping ? "Finding message…" : "Loading messages…"}
        </p>
      )}
      {problem && (
        <p role="alert" className="px-2 pt-2 pb-1 text-xs text-destructive">
          {problem}
        </p>
      )}
    </>
  );
  return (
    <>
      <nav
        ref={rail}
        hidden={!scrolls || entries.length < 2}
        aria-label="Your messages"
        aria-busy={loading || jumping}
        className="message-rail"
        onPointerLeave={clearHover}
      >
        {entries.map((entry, index) => (
          <RailMark
            key={entry.id}
            entry={entry}
            index={index}
            count={entries.length}
            active={entry.id === active}
            tabStop={entry.id === (active ?? entries[0]?.id)}
            jumping={jumping}
            distance={attention === null ? 3 : Math.min(3, Math.abs(index - attention))}
            onJump={jump}
            onHover={hover}
            onFocus={setFocused}
            clearHover={clearHover}
            rail={rail}
          />
        ))}
      </nav>
      {compact ? (
        // On a phone it is the drawer every other sheet is: a popover there is small to reach and
        // has no way to close it but a tap elsewhere.
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <button
              type="button"
              aria-label="Browse your messages"
              className="message-list-trigger"
            >
              {/* The phone header's round buttons' icon size (.mobile-icon svg). */}
              <TextSearch className="size-ds-icon-lg" />
            </button>
          </DialogTrigger>
          <DialogContent closeLabel="Close messages" className="overflow-hidden">
            <DialogHeader>
              <DialogTitle>Your messages</DialogTitle>
              <DialogDescription>Jump to a message in this conversation.</DialogDescription>
            </DialogHeader>
            <DialogBody>
              {list}
              {notes}
            </DialogBody>
          </DialogContent>
        </Dialog>
      ) : (
        <Popover.Root open={open} onOpenChange={setOpen}>
          <ControlTooltip text="Your messages" hidden={open} side="bottom">
            <Popover.Trigger
              type="button"
              aria-label="Browse your messages"
              className="message-list-trigger"
            >
              {/* Large enough that the magnifier reads; the box stays 32px. */}
              <TextSearch className="size-ds-icon-md" />
            </Popover.Trigger>
          </ControlTooltip>
          {/*
            Holds the button's place: wide panes hide the button but can still open this on a retry.
            It goes after the trigger, which registers itself as the anchor until it knows of this one.
          */}
          <Popover.Anchor className="message-list-anchor" />
          <Popover.Portal>
            <Popover.Content
              aria-labelledby={titleId}
              side="bottom"
              align="end"
              sideOffset={6}
              collisionPadding={12}
              className="z-50 w-72 max-w-[calc(100vw-24px)] overflow-hidden rounded-ds-lg ds-glass p-ds-1 text-fg-primary"
            >
              <p id={titleId} className="px-2 pt-1 pb-1.5 text-sm font-medium">
                Your messages
              </p>
              <MessageList>{list}</MessageList>
              {notes}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
      {problem && !open && (
        <button
          onClick={() => setOpen(true)}
          className="absolute top-12 right-2 z-10 rounded-ds-pill ds-glass px-ds-3 py-ds-1 text-xs text-fg-primary"
        >
          Could not load messages. Retry
        </button>
      )}
    </>
  );
}

/** The popover's list, which fades at the ends it scrolls past. */
function MessageList({ children }: { children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  return (
    <EdgeFade scroller={scroller}>
      <div ref={scroller} className="chat-scroll max-h-72 overflow-auto">
        {children}
      </div>
    </EdgeFade>
  );
}

// Scrolling across a prompt changes only two marks, even for a long transcript.
const RailMark = memo(function RailMark({
  entry,
  index,
  count,
  active,
  tabStop,
  jumping,
  distance,
  onJump,
  onHover,
  onFocus,
  clearHover,
  rail,
}: {
  entry: MessageEntry;
  index: number;
  count: number;
  active: boolean;
  tabStop: boolean;
  jumping: boolean;
  distance: number;
  onJump: (entry: MessageEntry) => Promise<void>;
  onHover: (index: number) => void;
  onFocus: (index: number | null) => void;
  clearHover: () => void;
  rail: RefObject<HTMLElement | null>;
}) {
  const weight = (1 - distance / 3) ** 2;
  return (
    <div
      className="message-rail-slot"
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") onHover(index);
      }}
    >
      <button
        type="button"
        className="message-rail-target"
        aria-label={`Message ${index + 1} of ${count}: ${botPreview(entry.preview)}`}
        aria-current={active ? "location" : undefined}
        tabIndex={tabStop ? 0 : -1}
        aria-disabled={jumping}
        onClick={() => void onJump(entry)}
        onFocus={() => onFocus(index)}
        onBlur={() => onFocus(null)}
        onKeyDown={(event) => {
          const next =
            event.key === "ArrowDown"
              ? Math.min(count - 1, index + 1)
              : event.key === "ArrowUp"
                ? Math.max(0, index - 1)
                : event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? count - 1
                    : null;
          if (event.key === "Escape") {
            clearHover();
            onFocus(null);
          }
          if (next === null) return;
          event.preventDefault();
          rail.current?.querySelectorAll<HTMLButtonElement>(".message-rail-target")[next]?.focus();
        }}
      >
        <span
          className="message-rail-tick"
          data-active={active}
          data-attention={distance === 0}
          style={{ width: (active ? 10 : 6) + weight * 14, height: 2 + weight * 2 }}
        />
      </button>
      {distance === 0 && (
        <div className="message-rail-preview" aria-hidden="true">
          <span className="line-clamp-2">{botPreview(entry.preview)}</span>
        </div>
      )}
    </div>
  );
});
