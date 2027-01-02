import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { Ellipsis, FileDiff, FolderOpen, House, SquareKanban, TextSearch } from "lucide-react";
import { toggleChanges } from "@/changes/open";
import { RowMenuItem, RowMenuSheet } from "@/components/row-menu-sheet";
import { useTeam } from "@/team/state";

export type Place = "home" | "bots" | "tasks";

/** Which of the pill's places a page is; none for the others (Pull requests, a channel). */
export function placeOf(page: string | undefined, section: string): Place | null {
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
 * `bot` is the bots' own launcher, which keeps its dot and its sheet; `leave` closes that sheet
 * when the pill is the copy drawn over it.
 */
export function Places({
  page,
  bot,
  leave,
  onHome,
}: {
  page: string | undefined;
  bot: ReactNode;
  leave: (() => void) | null;
  onHome: () => void;
}) {
  const { place, go } = useTeam();
  const current = leave ? "bots" : placeOf(page, place.section);
  return (
    <nav className="mobile-places" aria-label="Places">
      <button
        type="button"
        className="mobile-place"
        aria-label="Home"
        aria-current={current === "home" ? "page" : undefined}
        onClick={() => {
          leave?.();
          onHome();
        }}
      >
        <House />
      </button>
      {isValidElement(bot) &&
        cloneElement(bot as ReactElement<{ "aria-current"?: "page" | undefined }>, {
          "aria-current": current === "bots" ? "page" : undefined,
        })}
      <button
        type="button"
        className="mobile-place"
        aria-label="Tasks"
        aria-current={current === "tasks" ? "page" : undefined}
        onClick={() => {
          leave?.();
          go("personal");
        }}
      >
        <SquareKanban />
      </button>
    </nav>
  );
}

/** The chat on screen's own button for its messages, which the strip keeps out of sight. */
function messagesTrigger() {
  return [...document.querySelectorAll<HTMLElement>(".mobile-pane .message-list-trigger")].find(
    (trigger) => trigger.closest(".mobile-pane-column")?.checkVisibility() ?? true,
  );
}

/**
 * "…" under the clock on a closed Duo held upright: what acts on the chat on screen, so the strip
 * keeps one button for all of it and the pill at its foot has the room.
 */
export function ChatMore({
  session,
  onFiles,
}: {
  /** The chat on screen, whose changes and messages it opens; none on a terminal. */
  session: string | undefined;
  onFiles: () => void;
}) {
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
        <RowMenuItem icon={<FileDiff />} onSelect={() => toggleChanges(session)}>
          Changes
        </RowMenuItem>
      )}
      {session && (
        <RowMenuItem icon={<TextSearch />} onSelect={() => messagesTrigger()?.click()}>
          Messages
        </RowMenuItem>
      )}
    </RowMenuSheet>
  );
}
