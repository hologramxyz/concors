import { useContext, useLayoutEffect, useRef } from "react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import type { CharacterState } from "@concors/supervisor-character";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { BotCharacterMark } from "./bot-character-mark";
import { needsYouLine, reviewTitle, type ReviewState } from "./needs-you-rows";
import { BotWho } from "./bot-who";
import { fromWorkspace, insideOwn } from "./card-path";
import { useNeedsYouOwners } from "./use-overview";
import { reviewKey, type OverviewRow } from "./overview-model";
import { OverviewReview } from "./overview-review";

/**
 * The original Supervisor's avatar, floating centred at the top of its chat, which has no header
 * bar (a bot's too on a phone, whose page has no header of its own), and under it a small card
 * with its name and what waits on the person. Messages scroll beside and behind it, fading out
 * over the chat's column at the very top of the page, down to about the avatar's foot; the card's
 * own surface and shadow keep its words readable over them. The page gives the timeline room for
 * it at the top (see `onHeight`).
 */
export function BotHeader({
  workspace,
  botId,
  count,
  open,
  onNeedsYou,
  onSettings,
  onHeight,
  working = false,
  state,
  onSettle,
}: {
  workspace: WorkspaceSnapshot | null;
  botId: string | null;
  /** Its conversation is working: where the character cannot draw, its flat avatar works. */
  working?: boolean;
  /** What the original Supervisor's own turn is doing, which its character acts (`SupervisorTurn`). */
  state?: CharacterState | undefined;
  /** When the character's Success lands. */
  onSettle?: (() => void) | undefined;
  /**
   * What waits on the person for this Supervisor, from the shared count (`useNeedsYou`): its own
   * items and its chats'; for the original Supervisor, the whole team's (`useNeedsYouRows`).
   */
  count: number;
  /** The review opened from the Needs you line is showing. */
  open: boolean;
  /** Opens the review of what waits; absent on a phone. */
  onNeedsYou: (() => void) | undefined;
  /** Opens the bot's settings from its avatar or name; absent for the original Supervisor. */
  onSettings?: (() => void) | undefined;
  /** Its height, for the room the timeline leaves at its top. */
  onHeight: (height: number) => void;
}) {
  const name = (botId && workspace?.bots?.find((bot) => bot.id === botId)?.name) || "Supervisor";
  const compact = useContext(CompactLayoutContext);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => onHeight(element.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [onHeight]);
  // Its character, idle (where a bot's page has no header bar); the original Supervisor's acts
  // what its own turn is doing, as a bot's chat character does.
  const avatar = (
    <BotCharacterMark
      workspace={workspace}
      botId={botId}
      size={40}
      motion="idle"
      working={!botId && working}
      state={botId ? undefined : state}
      // Only Success lands; a state it settles out of must not end it early.
      onSettle={!botId && state === "success" ? onSettle : undefined}
      className="text-foreground"
    />
  );
  const press = "rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div
      ref={root}
      data-bot-header=""
      // At the top of the page, the page header's controls floating beside it, with the small gap
      // above it that the window's floating controls keep. Over that floating bar, so the avatar
      // (the Supervisor's settings) takes its clicks; only the avatar and name card take any.
      className="pointer-events-none absolute inset-x-0 top-0 z-30 flex justify-center px-4 pt-2 pb-3"
    >
      {/* Over the chat's column only: the page's colour at the very top, gone 56px down, about
          the avatar's foot, so text scrolling up fades out behind the avatar and stays readable
          from the name card down. */}
      <div
        aria-hidden="true"
        data-bot-header-fade=""
        className={`absolute inset-x-0 top-0 ${compact ? "px-3" : "px-[24px]"}`}
      >
        <div
          data-bot-header-column=""
          className="mx-auto h-[56px] max-w-chat bg-linear-to-b from-background to-transparent"
        />
      </div>
      <div className="pointer-events-auto relative flex max-w-full min-w-0 flex-col items-center gap-1.5">
        {onSettings ? (
          <button
            type="button"
            aria-label={`${name} settings`}
            onClick={onSettings}
            className={press}
          >
            {avatar}
          </button>
        ) : (
          avatar
        )}
        <div className="flex max-w-full min-w-0 flex-col items-center rounded-lg border bg-popover/60 px-3 py-1 text-popover-foreground shadow-md backdrop-blur-md">
          {onSettings ? (
            // The avatar is the control people and assistive tech reach; the name is a second
            // place to click, out of the Tab order, so the page has one "<name>" button: its row.
            <button
              type="button"
              data-bot-name=""
              tabIndex={-1}
              aria-hidden="true"
              onClick={onSettings}
              className={`max-w-full truncate text-sm font-medium ${press}`}
            >
              {name}
            </button>
          ) : (
            <span data-bot-name="" className="max-w-full truncate text-sm font-medium">
              {name}
            </span>
          )}
          {count > 0 &&
            (onNeedsYou ? (
              <button
                type="button"
                data-bot-needs-you=""
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={onNeedsYou}
                className={`flex items-center gap-1.5 text-xs text-foreground tabular-nums ${press}`}
              >
                <SidebarDot dot="attention" />
                {needsYouLine(count)}
              </button>
            ) : (
              <span
                data-bot-needs-you=""
                className="flex items-center gap-1.5 text-xs text-foreground tabular-nums"
              >
                <SidebarDot dot="attention" />
                {needsYouLine(count)}
              </span>
            ))}
        </div>
      </div>
    </div>
  );
}

/** A bot's character in its page's header. */
const TITLE_MARK = 28;

/**
 * A bot's avatar and name at the left of its page's header, and right after the name, when
 * something waits, how many, after the Needs you dot. The avatar blinks, and glances while the bot
 * works; it or the name opens the bot's settings, and the count opens the review.
 */
export function BotTitle({
  workspace,
  botId,
  count,
  failed = 0,
  open,
  onNeedsYou,
  onSettings,
}: {
  workspace: WorkspaceSnapshot | null;
  /** The bot; null for the original Supervisor, named over its Kanban. */
  botId: string | null;
  /** What waits on the person for this bot, from the shared count (`useNeedsYou`). */
  count: number;
  /**
   * How many of those are failed turns. When failures are all that waits, the line is a red dot
   * and "Failed"; anything else waiting keeps "N needs you".
   */
  failed?: number;
  /** The review opened from the Needs you line is showing. */
  open: boolean;
  onNeedsYou: (() => void) | undefined;
  onSettings?: (() => void) | undefined;
}) {
  const name = (botId && workspace?.bots?.find((bot) => bot.id === botId)?.name) || "Supervisor";
  const press = "rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const failedOnly = !!botId && count > 0 && failed === count;
  const signal = (
    <>
      <SidebarDot dot="attention" failed={failedOnly} />
      {failedOnly ? "Failed" : needsYouLine(count)}
    </>
  );
  // Its character at 28px, as tall as the header allows: idle, blinking and glancing, never its
  // work; the original Supervisor's too, over its Kanban.
  const avatar = (
    <BotCharacterMark
      workspace={workspace}
      botId={botId}
      size={TITLE_MARK}
      motion="idle"
      className="text-foreground"
    />
  );
  return (
    <div data-bot-title="" className="flex min-w-0 items-center gap-2 pl-1">
      {onSettings ? (
        <>
          <button
            type="button"
            aria-label={`${name} settings`}
            onClick={onSettings}
            className={`shrink-0 ${press}`}
          >
            {avatar}
          </button>
          {/* A second place to click, out of the Tab order, so the page has one "<name>"
              button: its sidebar row. */}
          <button
            type="button"
            data-bot-name=""
            tabIndex={-1}
            aria-hidden="true"
            onClick={onSettings}
            className={`min-w-0 truncate text-ui font-medium text-foreground ${press}`}
          >
            {name}
          </button>
        </>
      ) : (
        <>
          {avatar}
          <span data-bot-name="" className="min-w-0 truncate text-ui font-medium text-foreground">
            {name}
          </span>
        </>
      )}
      {count > 0 &&
        (onNeedsYou ? (
          <button
            type="button"
            data-bot-needs-you=""
            data-bot-failed={failedOnly ? "" : undefined}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={onNeedsYou}
            className={`flex shrink-0 items-center gap-1.5 text-xs text-foreground tabular-nums ${press}`}
          >
            {signal}
          </button>
        ) : (
          <span
            data-bot-needs-you=""
            data-bot-failed={failedOnly ? "" : undefined}
            className="flex shrink-0 items-center gap-1.5 text-xs text-foreground tabular-nums"
          >
            {signal}
          </span>
        ))}
    </div>
  );
}

/**
 * The review of a Supervisor's Needs you items, as a centred dialog over the dimmed page: opened
 * from the header's Needs you line on the oldest item, or from an Overview row on that row's. Its
 * previous and next step through the rest; Escape, its close button and the dimmed area close it.
 */
export function NeedsYouDialog({
  workspace,
  rows,
  review,
  setReview,
  names,
  askLabel,
  canAsk,
  onAsk,
  onOpenAgent,
}: {
  workspace: WorkspaceSnapshot | null;
  rows: OverviewRow[];
  review: ReviewState | null;
  setReview: (next: ReviewState | null) => void;
  names: ReadonlyMap<string, string>;
  askLabel: string;
  canAsk: boolean;
  onAsk: (agent: AgentInfo, quote?: string) => void;
  onOpenAgent: (sessionId: string) => void;
}) {
  const keys = rows.map(reviewKey);
  const position = review ? keys.indexOf(review.key) : -1;
  const active = rows[position];
  const { owner, waits } = useNeedsYouOwners(workspace);
  // Paths inside a workspace from its folder's name down, as is a chat's own folder; a bot's
  // own folder, whose name is only its ID, from inside it.
  const home = active?.agent.supervisor ? active.agent.directory : null;
  const roots = [
    ...(workspace?.projects ?? []).map((project) => project.directory),
    ...(active && !home ? [active.agent.directory] : []),
  ];
  const short = (path: string) => {
    const inside = insideOwn(path, home);
    return inside === path ? (fromWorkspace(path, roots) ?? path) : inside;
  };
  // An item answered while it shows gives way to the next one still waiting.
  useLayoutEffect(() => {
    if (!review || position >= 0) return;
    const next = review.following.find((key) => keys.includes(key));
    setReview(next ? { key: next, following: keys.slice(keys.indexOf(next) + 1) } : null);
  });
  // Focus goes back to what opened it, unless the person went on to a chat or the composer.
  const returnFocus = useRef(true);
  const opener = useRef<HTMLElement | null>(null);
  const close = () => setReview(null);
  return (
    <Dialog open={!!active} onOpenChange={(next) => !next && close()}>
      <DialogContent
        aria-label="Review Needs you item"
        aria-describedby={undefined}
        showCloseButton={false}
        onOpenAutoFocus={() => {
          returnFocus.current = true;
          opener.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (returnFocus.current && opener.current?.isConnected) opener.current.focus();
        }}
        className="max-w-[480px] gap-0 p-5"
      >
        {/* Named for assistive tech without a second heading: the item's own title is the heading. */}
        <DialogTitle asChild>
          <span className="sr-only">Review Needs you item</span>
        </DialogTitle>
        {active && (
          <OverviewReview
            row={active}
            workspace={names.get(active.agent.projectId) ?? ""}
            title={reviewTitle(active)}
            who={
              <BotWho
                workspace={workspace}
                owner={owner.get(active.agent.id) ?? workspace?.supervisor?.id ?? ""}
                handoff={waits.get(active.agent.id)}
              />
            }
            short={short}
            index={position}
            count={keys.length}
            onMove={(offset) => {
              const key = keys[position + offset];
              if (key) setReview({ key, following: keys.slice(position + offset + 1) });
            }}
            onClose={close}
            onOpen={() => {
              returnFocus.current = false;
              close();
              onOpenAgent(active.agent.id);
            }}
            askLabel={askLabel}
            onAsk={(quote) => {
              returnFocus.current = false;
              close();
              onAsk(active.agent, quote);
            }}
            canAsk={canAsk}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
