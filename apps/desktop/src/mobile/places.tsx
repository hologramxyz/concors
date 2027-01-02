import {
  cloneElement,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  Ellipsis,
  Eye,
  FileDiff,
  FolderOpen,
  Home,
  Lock,
  Menu,
  SquareKanban,
  TextSearch,
} from "lucide-react";
import { setChangesOpen, toggleChanges, useChangesOpen } from "@/changes/open";
import { DialogClose } from "@/components/ui/dialog";
import { RowMenuItem, RowMenuSheet } from "@/components/row-menu-sheet";
import { useChatAccessRow } from "@/team/chat-access";
import { ChatVisibility } from "@/team/share-controls";
import { useTeam } from "@/team/state";

type Place = "home" | "bots" | "tasks";

/** Which of the pill's places a page is; none for the others (Pull requests, a channel). */
function placeOf(page: string | undefined, section: string): Place | null {
  if (!page) return "home";
  if (page !== "teams") return null;
  return section === "personal" ? "tasks" : section === "agent-bot" ? "bots" : null;
}

/**
 * The places a closed Duo held upright moves between, in one pill at the foot of the strip under
 * its clock: the project's open chat, the bots and Tasks, with the one on screen marked. It stays
 * where it is on every page and over the bots' sheet, so a place is always one tap away. What acts
 * on the chat itself (files, changes, its messages) is under "…" below the clock instead.
 *
 * `bot` is the bots' own launcher, which keeps its dot and its sheet.
 */
export function Places({
  page,
  bot,
  over,
  onHome,
  onSidebar,
}: {
  page: string | undefined;
  bot: ReactNode;
  /** Drawn over the bots' sheet, which leaving for another place closes. */
  over: boolean;
  onHome: () => void;
  onSidebar: () => void;
}) {
  const { place, go } = useTeam();
  const current = over ? "bots" : placeOf(page, place.section);
  const leaving = (button: ReactElement) =>
    over ? <DialogClose asChild>{button}</DialogClose> : button;
  return (
    <>
      {/* The sheet covers the sidebar's button under the clock, so it has one of its own there. */}
      {over && (
        <DialogClose asChild>
          <button
            type="button"
            className="mobile-icon mobile-glass mobile-strip-sidebar"
            aria-label="Open sidebar"
            onClick={onSidebar}
          >
            <Menu />
          </button>
        </DialogClose>
      )}
      <nav className="mobile-places" aria-label="Places">
        {leaving(
          <button
            type="button"
            className="mobile-place"
            aria-label="Home"
            aria-current={current === "home" ? "page" : undefined}
            onClick={onHome}
          >
            <Home />
          </button>,
        )}
        {isValidElement(bot) &&
          cloneElement(bot as ReactElement<{ "aria-current"?: "page" | undefined }>, {
            "aria-current": current === "bots" ? "page" : undefined,
          })}
        {leaving(
          <button
            type="button"
            className="mobile-place"
            aria-label="Tasks"
            aria-current={current === "tasks" ? "page" : undefined}
            onClick={() => go("personal")}
          >
            <SquareKanban />
          </button>,
        )}
      </nav>
    </>
  );
}

/**
 * The chat on screen's own button for its messages, which the strip keeps out of sight. A WebView
 * too old to tell which column is on screen (before iPadOS 17.4) takes the first.
 */
function messagesTrigger() {
  return [...document.querySelectorAll<HTMLElement>(".mobile-pane .message-list-trigger")].find(
    (trigger) => trigger.closest(".mobile-pane-column")?.checkVisibility?.() ?? true,
  );
}

/**
 * Puts focus back on "…" once a row's step is done: the row took it, and the button that would
 * otherwise get it back is out of sight.
 */
function focusMore() {
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(".mobile-strip-more")?.focus({ preventScroll: true }),
  );
}

/**
 * Opens the chat's messages from "…". Focus goes back to "…" when they close, since the button
 * they would return it to is out of sight.
 */
function openMessages(returnFocus: () => void) {
  const trigger = messagesTrigger();
  if (!trigger) return;
  trigger.click();
  const closed = new MutationObserver(() => {
    if (trigger.dataset.state !== "closed") return;
    closed.disconnect();
    returnFocus();
  });
  closed.observe(trigger, { attributes: true, attributeFilter: ["data-state"] });
}

/**
 * The row for the chat's messages, which a chat has once there is one to jump to. `returnFocus`
 * names the "…" it is behind, where that is not the strip's.
 */
export function MessagesItem({ returnFocus = focusMore }: { returnFocus?: () => void }) {
  if (!messagesTrigger()) return null;
  return (
    <RowMenuItem icon={<TextSearch />} onSelect={() => openMessages(returnFocus)}>
      Messages
    </RowMenuItem>
  );
}

/**
 * "…" under the clock on a closed Duo held upright: what acts on the chat on screen, so the strip
 * keeps one button for all of it and the pill at its foot has the room. A phone's row shows it
 * while a bot's status is there, which leaves no room for files, changes and messages (mobile.css).
 */
export function ChatMore({
  session,
  onFiles,
  share = true,
}: {
  /** The chat on screen, whose changes and messages it opens; none on a terminal. */
  session: string | undefined;
  onFiles: () => void;
  /** Whether Share is one of its rows: not where the row keeps its own Share button. */
  share?: boolean;
}) {
  const access = useChatAccessRow(share ? session : undefined);
  const [accessOpen, setAccessOpen] = useState(false);
  // The sheet goes with its row: another chat, or nothing left to share, must not find it open.
  const accessKey = access ? session : undefined;
  const [accessFor, setAccessFor] = useState(accessKey);
  if (accessFor !== accessKey) {
    setAccessFor(accessKey);
    setAccessOpen(false);
  }
  return (
    <>
      {session && share && (
        <ChatVisibility
          key={session}
          sessionId={session}
          parts="sheet"
          surface={{
            open: accessOpen,
            onOpenChange: setAccessOpen,
            // "…" opened it, so focus goes back there.
            returnFocus: () => document.querySelector<HTMLElement>(".mobile-strip-more"),
          }}
        />
      )}
      <ChatMoreMenu session={session} onFiles={onFiles}>
        {access && (
          <RowMenuItem
            icon={access.shared ? <Eye /> : <Lock />}
            onSelect={() => setAccessOpen(true)}
          >
            {access.label}
          </RowMenuItem>
        )}
      </ChatMoreMenu>
    </>
  );
}

function ChatMoreMenu({
  session,
  onFiles,
  children,
}: {
  session: string | undefined;
  onFiles: () => void;
  children: ReactNode;
}) {
  // Changes has no button of its own here, so however it closes (its "×", Escape, "…" again) the
  // focus its panel held comes back to "…" rather than to nothing.
  const changes = useChangesOpen(session);
  const hadChanges = useRef(changes);
  useEffect(() => {
    const closed = hadChanges.current && !changes;
    hadChanges.current = changes;
    if (!closed) return;
    const frame = requestAnimationFrame(() => {
      const held = document.activeElement;
      if (!held || held === document.body || held.closest(".changes-panel"))
        document.querySelector<HTMLElement>(".mobile-strip-more")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [changes]);
  // Focus stays on "…" once it has opened the panel, outside the panel's own Escape, so Escape
  // there closes the panel too.
  const openChanges = changes ? session : undefined;
  useEffect(() => {
    if (!openChanges) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (!document.activeElement?.matches(".mobile-strip-more")) return;
      event.preventDefault();
      setChangesOpen(openChanges, false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [openChanges]);
  return (
    <RowMenuSheet
      label="More"
      title="More"
      icon={<Ellipsis />}
      className="mobile-strip-more mobile-icon mobile-glass"
    >
      <RowMenuItem icon={<FolderOpen />} onSelect={onFiles}>
        Files
      </RowMenuItem>
      {session && (
        <RowMenuItem
          icon={<FileDiff />}
          onSelect={() => {
            toggleChanges(session);
            focusMore();
          }}
        >
          Changes
        </RowMenuItem>
      )}
      {session && <MessagesItem />}
      {children}
    </RowMenuSheet>
  );
}
