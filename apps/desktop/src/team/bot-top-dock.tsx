import {
  Activity,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Bot, ChevronLeft, Plus, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { describeAuthError } from "@/auth/auth-state";
import { BotBarContext } from "@/window/band";
import type { AddBotAction } from "./bot-connect";
import { BotAvatarButton } from "./bot-customize";
import { BotDirectory, BotDot, type BotEntry } from "./bot-directory";
import { rememberWayBack, setFloatable, took, useFloatRequest } from "./bot-float";
import {
  pinLimit,
  pinnedKeys,
  pinsAfter,
  sidebarDocks,
  sidebarWidth,
  useBotPins,
} from "./bot-placement";
import { useLoadPreviews } from "./bot-previews";
import { changeWindow, directoryWidth, emptyWindows } from "./bot-windows";
import { ChatSizeButton } from "./chat-size-button";
import { EditBotButton } from "./rename-bot";
import { useTeam } from "./state";

/**
 * The bots along the top right of the window (Appearance, Bot placement): up to three pinned
 * faces and the rest behind "+N", which opens the Bots list. A face opens that bot's chat in a
 * sidebar the full height of the page, pinned to its right edge: the page makes room for it, and
 * in a window too small for both it covers the page's right side until closed. One chat at a
 * time; the others keep their draft and scroll. The floating dock (bot-dock.tsx) is the other
 * placement, and the phone's.
 */
export interface TopEntry extends BotEntry {
  rename?: ReactNode;
  settings?: ((close: () => void, customize: () => void) => ReactNode) | undefined;
  character?: ((close: () => void) => ReactNode) | undefined;
  away?: boolean;
  face: (size: number, glance?: number) => ReactNode;
}

const barButton =
  "relative flex size-(--ds-size-control) shrink-0 items-center justify-center rounded-full text-fg-primary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus aria-pressed:ring-1 aria-pressed:ring-fg-primary aria-expanded:ring-1 aria-expanded:ring-fg-primary";
const listRow =
  "flex min-h-(--ds-size-touch) w-full items-center gap-ds-3 rounded-ds-sm px-ds-2 py-ds-1 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus disabled:opacity-(--ds-opacity-40)";

export function TopDock({
  entries,
  page,
  canCreate,
  connects,
  creating,
  onCreate,
  onAddBotChange,
  returnHere,
  onTeams,
}: {
  entries: TopEntry[];
  page: string;
  canCreate: boolean;
  connects: boolean;
  /** The New bot dialog, while it is open. */
  creating: ReactNode;
  onCreate: () => void;
  onAddBotChange?: ((action: AddBotAction | null) => void) | undefined;
  returnHere?: (() => void) | undefined;
  onTeams?: boolean | undefined;
}) {
  const bar = useContext(BotBarContext);
  const state = useTeam();
  const { place, go, goSolo, soloData, data } = state;
  const { pages } = state.floats;
  const [windows, setWindows] = useState(() => pages.get(page)?.windows ?? emptyWindows);
  useLayoutEffect(() => {
    pages.set(page, { scroll: 0, windows });
  }, [pages, page, windows]);
  const [open, setOpen] = useState(false);
  // The list, managing: a bot's row opens its settings instead of its chat.
  const [managing, setManaging] = useState(false);
  const [editing, setEditing] = useState<{ key: string; what: "settings" | "character" } | null>(
    null,
  );
  const [glance, setGlance] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const opening = useRef(false);
  useEffect(
    () => () => {
      opening.current = false;
    },
    [],
  );
  const side = useRef<HTMLElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [docked, setDocked] = useState(true);

  const { chosen, setPins } = useBotPins();
  // A bot whose full chat is the page itself is not offered beside it.
  const rooms = (place.solo ? soloData : data).data?.rooms;
  const botPage =
    place.section === "agent-bot" ||
    (place.section === "room" &&
      !!rooms?.some((r) => r.id === place.room && r.kind === "dm" && r.bots.length === 1));
  const fullChat = onTeams && botPage ? place.room : undefined;
  const listed = entries.filter((entry) => !(fullChat && entry.draft?.room === fullChat));
  const pinned = pinnedKeys(
    listed.map((entry) => entry.key),
    chosen,
  );
  const faces = listed.filter((entry) => pinned.includes(entry.key));
  const rest = listed.filter((entry) => !pinned.includes(entry.key));
  const current = listed.find((entry) => entry.key === windows.open.at(-1));
  const kept = listed.filter((entry) => entry !== current && windows.minimized.includes(entry.key));
  // "+N" carries the mark of a bot behind it that needs the person, or has something new.
  const behind = rest.find((entry) => entry.needsYou) ?? rest.find((entry) => entry.unread);
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1);
  const scopeOf = (entry: BotEntry) => (counts.get(entry.name) === 1 ? "" : entry.scope);
  const nameOf = (entry: BotEntry) =>
    scopeOf(entry) ? entry.name + " (" + entry.scope + ")" : entry.name;

  useLoadPreviews(
    entries.map((entry) => entry.preview),
    open,
  );
  useEffect(() => {
    if (!canCreate || !onAddBotChange) return;
    onAddBotChange({
      connects,
      open: () => {
        setOpen(false);
        onCreate();
      },
      list: () => setOpen(true),
    });
    return () => onAddBotChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onCreate only sets state.
  }, [canCreate, connects, onAddBotChange]);

  const show = (key: string) => setWindows((prev) => changeWindow(prev, key, "open", 1));
  const hide = (key: string) => setWindows((prev) => changeWindow(prev, key, "minimize", 1));
  const openChat = async (entry: TopEntry) => {
    if (entry.key === current?.key) {
      setOpen(false);
      return hide(entry.key);
    }
    opening.current = true;
    setBusy(true);
    fail("");
    try {
      const room = await entry.enter();
      if (!opening.current) return;
      setOpen(false);
      // A bot on a machine that is not connected has no chat to show here: its own page opens.
      if (entry.indexed) entry.expand(room);
      else show(entry.key);
    } catch (err) {
      if (!opening.current) return;
      setOpen(true);
      fail(describeAuthError(err));
    } finally {
      opening.current = false;
      setBusy(false);
    }
  };
  // A full bot chat asked to collapse: it is back in the sidebar, over the page it came from.
  const request = useFloatRequest();
  const floatable = entries.flatMap((e) => (e.draft && !e.indexed ? e.draft.room : []));
  useEffect(() => setFloatable(floatable));
  useEffect(() => () => setFloatable([]), []);
  const requested = request
    ? entries.find((e) => !e.indexed && e.draft?.room === request)?.key
    : undefined;
  // Opened as it is asked for, once; the request is taken when the chat is on screen.
  const [taken, setTaken] = useState<string | null>(null);
  if (request !== taken) {
    if (!request) setTaken(null);
    else if (requested) {
      setTaken(request);
      setWindows((prev) => changeWindow(prev, requested, "open", 1));
      setOpen(false);
    }
  }
  useLayoutEffect(() => {
    if (request && request === taken) took(request);
  }, [request, taken]);

  // The page makes room for the sidebar while it has the room, and is covered by it otherwise.
  const shown = !!current;
  useLayoutEffect(() => {
    const panel = side.current?.parentElement;
    if (!panel || !shown) return;
    const measure = () => {
      const fits = sidebarDocks(panel.clientWidth);
      setDocked(fits);
      panel.style.paddingRight = fits ? sidebarWidth + "px" : "";
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => {
      observer.disconnect();
      panel.style.paddingRight = "";
    };
  }, [shown]);

  const setList = (next: boolean) => {
    setOpen(next);
    // However it was closed, the list opens on the bots, not on managing them.
    setManaging(false);
    if (!next) {
      opening.current = false;
      fail("");
    }
  };
  const label = !entries.length ? "New bot" : rest.length ? `${rest.length} more bots` : "All bots";
  const row = (
    <div
      data-bot-bar=""
      role="group"
      aria-label="Bots"
      className="flex shrink-0 items-center gap-ds-1 pl-ds-2"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setGlance((count) => count + 1);
      }}
    >
      {faces.map((entry) => (
        <button
          key={entry.key}
          type="button"
          data-bot-face={entry.key}
          aria-label={nameOf(entry)}
          aria-description={entry.needsYou ? "Needs you" : entry.unread ? "Unread" : undefined}
          aria-pressed={entry.key === current?.key}
          title={nameOf(entry)}
          disabled={busy}
          className={barButton}
          onClick={() => void openChat(entry)}
        >
          {entry.face(20, glance)}
          {(entry.needsYou || entry.unread) && entry.key !== current?.key && (
            <BotDot needsYou={entry.needsYou} place="top-0 right-0" />
          )}
        </button>
      ))}
      <Popover open={open} onOpenChange={setList}>
        <PopoverAnchor asChild>
          <button
            ref={more}
            type="button"
            data-bot-more=""
            aria-label={label}
            aria-description={behind ? (behind.needsYou ? "Needs you" : "Unread") : undefined}
            aria-haspopup="dialog"
            aria-expanded={open}
            title={entries.length ? "All bots" : "New bot"}
            className={cn(
              barButton,
              "text-xs font-medium tabular-nums",
              // With no bots the lone icon says what it does.
              !entries.length && "w-auto gap-ds-2 px-ds-3",
            )}
            // Shown with no bots only to someone who can make one: the words go straight there.
            onClick={() => (entries.length ? setList(!open) : onCreate())}
          >
            {rest.length ? `+${rest.length}` : <Bot aria-hidden className="size-ds-icon-md" />}
            {!entries.length && "New bot"}
            {behind && <BotDot needsYou={behind.needsYou} place="top-0 right-0" />}
          </button>
        </PopoverAnchor>
        <PopoverContent
          align="end"
          aria-label={managing ? "Manage bots" : "Bots"}
          data-bot-list=""
          className="flex max-h-[min(720px,var(--radix-popover-content-available-height))] flex-col p-0"
          style={{ width: directoryWidth }}
          onInteractOutside={(event) => {
            // Its own button closes it; a bot's settings, opened from it, do not.
            if (more.current?.contains(event.target as Node) || editing) event.preventDefault();
          }}
        >
          <div className="flex h-ds-header shrink-0 items-center gap-ds-1 px-ds-2 text-ui">
            {managing && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Back to bots"
                title="Back to bots"
                onClick={() => setManaging(false)}
              >
                <ChevronLeft />
              </Button>
            )}
            <span className={cn("min-w-0 flex-1 truncate ds-page-title", !managing && "pl-ds-2")}>
              {managing ? "Manage bots" : "Bots"}
            </span>
            <Button variant="ghost" size="icon" aria-label="Close" onClick={() => setList(false)}>
              <X />
            </Button>
          </div>
          <BotDirectory
            entries={listed}
            total={entries.length}
            busy={busy}
            error={error}
            scopeOf={scopeOf}
            onCreate={canCreate ? onCreate : undefined}
            connects={connects}
            openChat={(entry) => {
              // A connected bot (Devin, Grok Bot) has no settings of its own: its owner renames it
              // from its chat's header.
              if ((entry as TopEntry).settings && managing)
                return setEditing({ key: entry.key, what: "settings" });
              // Managing, a chat already open stays open: a second click is not a way to close it.
              if (managing && entry.key === current?.key) return setOpen(false);
              void openChat(entry as TopEntry);
            }}
            locked={
              managing
                ? (entry) =>
                    (entry as TopEntry).settings || (entry as TopEntry).rename
                      ? undefined
                      : "Only its owner can change this bot"
                : undefined
            }
            pins={
              managing
                ? undefined
                : {
                    pinned,
                    full: pinned.length >= pinLimit,
                    // Pins of bots not in this list (another team's) are kept.
                    toggle: (key) =>
                      setPins(
                        pinsAfter(
                          chosen,
                          listed.map((entry) => entry.key),
                          key,
                        ),
                      ),
                  }
            }
            footer={
              !managing &&
              !!entries.length && (
                <div className="pt-ds-2">
                  {canCreate && (
                    <button type="button" className={listRow} disabled={busy} onClick={onCreate}>
                      <span className="flex size-6 items-center justify-center">
                        <Plus aria-hidden className="size-ds-icon-md" />
                      </span>
                      New bot
                    </button>
                  )}
                  <button type="button" className={listRow} onClick={() => setManaging(true)}>
                    <span className="flex size-6 items-center justify-center">
                      <Bot aria-hidden className="size-ds-icon-md" />
                    </span>
                    Manage bots
                  </button>
                </div>
              )
            }
          />
        </PopoverContent>
      </Popover>
    </div>
  );
  const edited = entries.find((entry) => entry.key === editing?.key);
  return (
    <aside
      ref={side}
      data-bot-dock="top"
      data-docked={docked}
      aria-label="Bot chats"
      aria-hidden={!shown || undefined}
      className={cn(
        "absolute inset-y-0 right-0 z-20 flex max-w-full flex-col border-l border-border-default bg-background",
        !shown && "hidden",
        !docked && "shadow-(--ds-shadow-floating)",
      )}
      style={{ width: sidebarWidth }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || docked || !current) return;
        event.stopPropagation();
        hide(current.key);
        bar?.querySelector<HTMLElement>(`[data-bot-face=${JSON.stringify(current.key)}]`)?.focus();
      }}
    >
      {bar && createPortal(row, bar)}
      {creating}
      {edited &&
        (editing?.what === "settings"
          ? edited.settings?.(
              () => setEditing(null),
              () => setEditing({ key: edited.key, what: "character" }),
            )
          : edited.character?.(() => setEditing(null)))}
      {[current, ...kept].map(
        (entry) =>
          entry && (
            <Activity key={entry.key} mode={entry === current ? "visible" : "hidden"}>
              <div
                role="region"
                aria-label={nameOf(entry)}
                data-bot-chat={entry.key}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div className="flex h-ds-header shrink-0 items-center gap-ds-1 px-ds-2 text-ui">
                  {entry.settings && (
                    <BotAvatarButton
                      small
                      name={entry.name}
                      onClick={() => setEditing({ key: entry.key, what: "settings" })}
                    >
                      {entry.avatar}
                    </BotAvatarButton>
                  )}
                  <span className="flex min-w-0 items-center gap-ds-2 p-ds-1">
                    {!entry.settings && entry.avatar}
                    <span className="truncate font-medium">{entry.name}</span>
                    {scopeOf(entry) && (
                      <span className="truncate text-xs text-fg-secondary">{entry.scope}</span>
                    )}
                  </span>
                  {entry.rename ??
                    (entry.settings && (
                      <EditBotButton
                        onClick={() => setEditing({ key: entry.key, what: "settings" })}
                      />
                    ))}
                  <span className="flex-1" />
                  <ChatSizeButton
                    to="full"
                    onClick={() => {
                      const room = entry.draft?.room;
                      if (room && !entry.away)
                        rememberWayBack(
                          room,
                          returnHere ??
                            (() =>
                              (place.solo ? goSolo : go)(place.section, place.room, place.item)),
                        );
                      hide(entry.key);
                      entry.expand();
                    }}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Close bot chat"
                    title="Hide chat and reopen it from its bot"
                    onClick={() => hide(entry.key)}
                  >
                    <X />
                  </Button>
                </div>
                <div className="min-h-0 flex-1 [--ds-layout-gutter:var(--ds-layout-gutter-compact)] [&_[data-message-box]]:max-w-full">
                  {entry.chat()}
                </div>
              </div>
            </Activity>
          ),
      )}
    </aside>
  );
}
