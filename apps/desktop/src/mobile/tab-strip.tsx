import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Ellipsis, Eye, FileDiff, FolderOpen, Lock, Plus } from "lucide-react";
import type { MobileTarget } from "@concors/client-core";
import type { WorkspaceOperation, WorkspaceProject, WorkspaceTab } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { ChangeSize, ChangesToggle } from "@/changes/changes-toggle";
import { setChangesOpen, toggleChanges, useChangesOpen } from "@/changes/open";
import { RowMenuItem, RowMenuSheet } from "@/components/row-menu-sheet";
import { SessionAssignment } from "@/team/session-assignment";
import { useChatAccessRow } from "@/team/chat-access";
import { ChatVisibility } from "@/team/share-controls";
import { useChangeSummary } from "@/changes/change-summary";
import { TabStrip } from "@/workspace/tab-strip";
import { TabButton } from "@/workspace/tab-button";
import { MessagesItem } from "./places";
import { projectTabs, type PaneNode } from "./selection";
import { WorkspaceActions } from "./workspace-actions";

/** As long as a system long-press, so a slow tap still selects. */
const LONG_PRESS_MS = 500;
/** A finger that moves this far is scrolling the strip, not holding a tab. */
const LONG_PRESS_SLOP_PX = 8;

/**
 * A finger that rested this long before it moved is carrying the tab, not scrolling the strip.
 * Moving straight down needs no rest: the strip only scrolls sideways.
 */
const DRAG_HOLD_MS = 200;

interface DropZone {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The menu a held finger opens can reach up under that finger, where the click the lift ends with
 * would pick whatever item is there. That one click is dropped; the next touch is a new one.
 */
function swallowLiftClick() {
  const stop = () => {
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("pointerdown", stop, true);
  };
  const swallow = (event: MouseEvent) => {
    stop();
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", swallow, true);
  window.addEventListener("pointerdown", stop, true);
}

const paneKey = (tabId: string, paneId: string) => `${tabId}:${paneId}`;

/**
 * The phone's tabs, in a row under its header: desktop's strip and tab labels, with each pane of a
 * split tab as a tab of its own, in the order the old Tabs sheet listed them. A tab's "…" sheet opens
 * on a long-press, and from a hidden "More actions" button a screen reader reaches; "+" stays outside
 * the scrolling part and opens the New tab sheet. Touches that start here scroll the strip and never
 * open a side panel: the panel swipes leave `.mobile-tab-strip` alone.
 *
 * Where panes show side by side (`sides` names them), a tab is also dragged onto one: a finger that
 * rests on a tab and then moves, or pulls it down out of the strip, carries it, the sides light up,
 * and letting go over one puts the tab there. The menu offers the same, for a keyboard or a screen
 * reader. Desktop's strip reorders by dragging; this one never does.
 */
export function MobileTabStrip({
  project,
  tab,
  pane,
  shown,
  canEdit,
  keyboard,
  execute,
  command,
  onSelect,
  sides = [],
  onPlace,
  onNewTab,
  newTabAlone = false,
  changesAside = false,
  onFiles,
  shareElsewhere,
  titled = false,
}: {
  project: WorkspaceProject;
  tab: WorkspaceTab | null;
  pane: PaneNode | null;
  /** The panes on screen side by side. The ones beside the selected pane are marked too. */
  shown: string[];
  canEdit: boolean;
  keyboard: boolean;
  execute(operation: WorkspaceOperation): Promise<void>;
  command(operation: WorkspaceOperation): void;
  onSelect(target: MobileTarget): void;
  /** The name of each side panes show on, left to right; empty when there is one pane. */
  sides?: readonly string[];
  onPlace?(target: MobileTarget, side: number): void;
  onNewTab(): void;
  /** No tabs are shown beside New tab, so it is drawn as the header's other buttons are. */
  newTabAlone?: boolean;
  /** Changes stands with the header's round buttons (the clock strip), not at the tabs' end. */
  changesAside?: boolean;
  /** With no tabs and no sidebar open to list them, the row names the tab on screen. */
  titled?: boolean;
  /**
   * Opens the project's files. Given where the sidebar lists the tabs: New tab, Changes and Files
   * then share one "…" menu, so the row keeps the sidebar button, the tab's name and the bots.
   */
  onFiles?: (() => void) | undefined;
  /** Share is a row of a "…" elsewhere (a closed Duo held upright): the row keeps the chat's marks. */
  shareElsewhere?: boolean | undefined;
}) {
  const list = useRef<HTMLDivElement>(null);
  const changesSession = pane?.profile === "chat" ? pane.sessionId : undefined;
  // Stays mounted once its sheet has gone, for the rename, close or delete dialog it hands on to;
  // the count remounts it for the next long-press.
  const [menu, setMenu] = useState<{ tabId: string; paneId: string; count: number } | null>(null);
  const press = useRef<{
    id: number;
    x: number;
    y: number;
    at: number;
    timer: number;
    tabId: string;
    paneId: string;
    label: string;
  } | null>(null);
  const canPlace = sides.length > 1 && !!onPlace;
  const carried = useRef<{ id: number; tabId: string; paneId: string; over: number | null } | null>(
    null,
  );
  const ghost = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{
    label: string;
    zones: DropZone[];
    over: number | null;
    x: number;
    y: number;
  } | null>(null);
  // The click a held finger ends with is not a tap.
  const held = useRef(false);
  const agents = useAgents();
  const groups = projectTabs(project, agents);
  const entries = groups.flatMap((group) => group.panes);
  // The change's size needs room to give: beside the clock there is none, and with the tabs in an
  // open sidebar the row has no name to shorten, so the size would push Changes over the sidebar's
  // button.
  const changesIcon = changesAside || (newTabAlone && !titled);
  const agent =
    pane?.profile === "chat" ? agents.find((agent) => agent.id === pane.sessionId) : undefined;
  const changes = useChangeSummary(agent, true);
  // Beside the centred name there is no room for Share's button: it is a row behind "…".
  const access = useChatAccessRow(onFiles ? agent?.id : undefined);
  const [accessOpen, setAccessOpen] = useState(false);
  // The sheet goes with its row: another chat, or nothing left to share, must not find it open.
  const accessKey = access ? agent?.id : undefined;
  const [accessFor, setAccessFor] = useState(accessKey);
  if (accessFor !== accessKey) {
    setAccessFor(accessKey);
    setAccessOpen(false);
  }
  // Closing the panel removes the button that had focus. Where "…" opened it, focus goes back there
  // instead of falling to the page.
  const changesOpen = useChangesOpen(pane?.profile === "chat" ? pane.sessionId : undefined);
  const changesWereOpen = useRef(false);
  useEffect(() => {
    const closed = changesWereOpen.current && !changesOpen;
    changesWereOpen.current = changesOpen;
    if (!closed || !onFiles) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      document
        .querySelector<HTMLElement>(".mobile-header [data-more-trigger]")
        ?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [changesOpen, onFiles]);
  // Focus stays on "…" once it has opened the panel, outside the panel's own Escape, so Escape there
  // closes the panel too.
  const openChanges = changesOpen ? changesSession : undefined;
  useEffect(() => {
    if (!openChanges || !onFiles) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const more = document.querySelector(".mobile-header [data-more-trigger]");
      if (!more || document.activeElement !== more) return;
      event.preventDefault();
      setChangesOpen(openChanges, false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [openChanges, onFiles]);
  const active = tab && pane ? paneKey(tab.id, pane.id) : undefined;
  const current = entries.find((entry) => paneKey(entry.tab.id, entry.pane.id) === active);
  const menuEntry =
    menu && entries.find((entry) => entry.tab.id === menu.tabId && entry.pane.id === menu.paneId);
  const openMenu = (tabId: string, paneId: string) =>
    setMenu((shown) => ({ tabId, paneId, count: (shown?.count ?? 0) + 1 }));
  const release = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  const drop = () => {
    carried.current = null;
    setDrag(null);
  };
  const hold = (event: PointerEvent, tabId: string, paneId: string, label: string) => {
    held.current = false;
    release();
    drop();
    if (event.pointerType === "mouse" || !event.isPrimary) return;
    press.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      at: event.timeStamp,
      tabId,
      paneId,
      label,
      timer: window.setTimeout(() => {
        press.current = null;
        held.current = true;
        openMenu(tabId, paneId);
        swallowLiftClick();
      }, LONG_PRESS_MS),
    };
  };
  const move = (event: PointerEvent) => {
    const moving = carried.current;
    if (moving?.id === event.pointerId) {
      if (ghost.current) ghost.current.style.translate = `${event.clientX}px ${event.clientY}px`;
      const over = zoneAt(drag?.zones ?? [], event.clientX, event.clientY);
      if (over !== moving.over) {
        moving.over = over;
        setDrag((shown) => shown && { ...shown, over });
      }
      return;
    }
    const current = press.current;
    if (current?.id !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (Math.hypot(dx, dy) <= LONG_PRESS_SLOP_PX) return;
    release();
    if (
      !canPlace ||
      (event.timeStamp - current.at < DRAG_HOLD_MS && !(dy > 0 && dy > Math.abs(dx)))
    )
      return;
    const zones = dropZones(list.current);
    if (zones.length !== sides.length) return;
    // The click this finger ends with is not a tap either.
    held.current = true;
    const over = zoneAt(zones, event.clientX, event.clientY);
    carried.current = { id: event.pointerId, tabId: current.tabId, paneId: current.paneId, over };
    setDrag({ label: current.label, zones, over, x: event.clientX, y: event.clientY });
  };
  const lift = (event: PointerEvent) => {
    release();
    const moving = carried.current;
    if (moving?.id !== event.pointerId) return;
    drop();
    if (moving.over !== null)
      onPlace?.({ projectId: project.id, tabId: moving.tabId, paneId: moving.paneId }, moving.over);
  };
  const cancel = () => {
    release();
    drop();
  };
  // Once a finger has rested long enough to carry the tab, or is carrying it, the strip must not
  // scroll under it. Only a touchmove that is not passive can say so, which React's cannot be.
  useEffect(() => {
    const element = list.current;
    if (!element || !canPlace) return;
    const keep = (event: TouchEvent) => {
      const waiting = press.current;
      if (
        event.cancelable &&
        (carried.current || (waiting && event.timeStamp - waiting.at >= DRAG_HOLD_MS))
      )
        event.preventDefault();
    };
    element.addEventListener("touchmove", keep, { passive: false });
    return () => element.removeEventListener("touchmove", keep);
  }, [canPlace]);
  // Folding the phone, or leaving the project, ends a carry: its sides are gone.
  const sideCount = sides.length;
  useEffect(() => drop, [sideCount, project.id]);
  const placement = (paneId: string) =>
    canPlace
      ? sides.map((name, side) => ({
          name,
          disabled: shown[side] === paneId,
          onSelect: (target: MobileTarget) => onPlace(target, side),
        }))
      : undefined;
  const tabOf = ({ tab: item, pane: node, label }: (typeof entries)[number]) => {
    const key = paneKey(item.id, node.id);
    const selected = key === active;
    // On screen beside the selected pane: filled like it, as the strip says what is on screen.
    const beside = !selected && shown.includes(node.id);
    return (
      <div
        key={key}
        data-tab-id={key}
        data-active-tab={selected ? "" : undefined}
        data-shown-tab={beside ? "" : undefined}
        // The whole 44pt box takes the tap; the selected fill is drawn smaller inside it,
        // in the phone's corner style (mobile.css).
        className="mobile-tab-strip-tab flex shrink-0 items-center"
      >
        <TabButton
          tab={item}
          pane={node}
          label={label}
          selected={selected}
          aria-description={beside ? "On screen" : undefined}
          data-pane-choice
          data-value={key}
          className="mobile-tab-strip-item"
          onPointerDown={(event) => hold(event, item.id, node.id, label)}
          onPointerMove={move}
          onPointerUp={lift}
          onPointerCancel={cancel}
          // Android's own long-press, and a right click; the timer above covers iPhone.
          onContextMenu={(event) => {
            event.preventDefault();
            release();
            if (held.current) return;
            held.current = true;
            openMenu(item.id, node.id);
          }}
          onKeyDown={(event) => {
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
              event.preventDefault();
              openMenu(item.id, node.id);
            }
          }}
          onClick={() => {
            if (held.current) {
              held.current = false;
              return;
            }
            onSelect({ projectId: project.id, tabId: item.id, paneId: node.id });
          }}
        />
        <button
          type="button"
          className="sr-only"
          aria-label={`More actions for ${label}`}
          aria-haspopup="dialog"
          onClick={() => openMenu(item.id, node.id)}
        />
      </div>
    );
  };
  return (
    <>
      {/* Keeps the shown tab's shortcuts (close tab) while no sheet of its own is open. */}
      {tab && pane && (
        <WorkspaceActions
          key={paneKey(tab.id, pane.id)}
          label="Active tab actions"
          title={current?.label ?? tab.name}
          project={project}
          tab={tab}
          pane={pane}
          canEdit={canEdit}
          execute={execute}
          command={command}
          onSelect={onSelect}
          selected
          sides={placement(pane.id)}
          keyboard={keyboard}
          showTrigger={false}
        />
      )}
      {menu && menuEntry && (
        <WorkspaceActions
          key={menu.count}
          label={`Actions for tab ${menuEntry.label}`}
          title={menuEntry.label}
          project={project}
          tab={menuEntry.tab}
          pane={menuEntry.pane}
          selected={paneKey(menu.tabId, menu.paneId) === active}
          canEdit={canEdit}
          execute={execute}
          command={command}
          onSelect={onSelect}
          sides={placement(menuEntry.pane.id)}
          showTrigger={false}
          opened={{
            returnFocus: () =>
              list.current?.querySelector<HTMLElement>(
                `[data-pane-choice][data-value="${CSS.escape(paneKey(menu.tabId, menu.paneId))}"]`,
              ) ?? null,
          }}
        />
      )}
      <div role="group" aria-label="Tabs" className="mobile-tab-strip">
        <TabStrip
          listRef={list}
          scopeId={project.id}
          activeId={active}
          order={entries.map((entry) => paneKey(entry.tab.id, entry.pane.id)).join()}
          dragSlot={null}
          dragRegion={false}
        >
          {groups.map((group) =>
            group.panes.length === 1 ? (
              group.panes.map(tabOf)
            ) : (
              // Chats that sit side by side in one desktop tab, inside one thin line.
              <div
                key={group.tab.id}
                role="group"
                aria-label={`${group.name}, ${group.panes.length} side by side`}
                data-tab-group={group.tab.id}
                className="mobile-tab-strip-group flex shrink-0 items-center"
              >
                {group.panes.map(tabOf)}
              </div>
            ),
          )}
        </TabStrip>
        {titled && current && (
          // The name is also the way to the tab's menu, which a held tab opens where tabs show.
          <h1 className="min-w-0 flex-1 text-base font-medium">
            <button
              type="button"
              data-tab-title
              // The chat runs behind this row, so the name stands on glass like the buttons.
              className="mobile-tap-target mobile-glass flex max-w-full items-center gap-ds-1 px-ds-3 text-left"
              aria-haspopup="dialog"
              aria-description="Tab actions"
              onClick={() => openMenu(current.tab.id, current.pane.id)}
            >
              <span className="min-w-0 truncate">{current.label}</span>
              {/* Says the name opens a menu, as the page menu's does. */}
              <ChevronDown aria-hidden className="size-ds-icon-xs shrink-0 text-fg-secondary" />
            </button>
          </h1>
        )}
        {/* Who has the chat, where desktop's pane header says it. */}
        {pane?.profile === "chat" && agent && (
          <div data-chat-access className="flex shrink-0 items-center">
            <SessionAssignment key={"job-" + agent.id} agent={agent} />
            <ChatVisibility
              key={agent.id}
              sessionId={agent.id}
              parts={shareElsewhere ? "marks" : undefined}
              surface={
                onFiles
                  ? {
                      open: accessOpen,
                      onOpenChange: setAccessOpen,
                      // "…" opened it, so focus goes back there.
                      returnFocus: () =>
                        document.querySelector<HTMLElement>(".mobile-header [data-more-trigger]"),
                    }
                  : undefined
              }
            />
          </div>
        )}
        {onFiles ? (
          <RowMenuSheet
            label="More"
            title="More"
            icon={<Ellipsis />}
            className="mobile-tab-strip-new mobile-icon mobile-glass"
            // The New tab sheet gives focus back to the button it was reached from.
            triggerProps={{ "data-new-tab-trigger": "", "data-more-trigger": "" }}
          >
            <RowMenuItem
              icon={<Plus />}
              disabled={!canEdit || project.tabs.length >= 32}
              onSelect={onNewTab}
            >
              New tab
            </RowMenuItem>
            {changesSession && (
              <RowMenuItem
                icon={<FileDiff />}
                onSelect={() => {
                  toggleChanges(changesSession);
                  // The panel takes no focus, so it stays on "…", as it did on the Changes button.
                  document
                    .querySelector<HTMLElement>(".mobile-header [data-more-trigger]")
                    ?.focus({ preventScroll: true });
                }}
              >
                <span className="flex items-center justify-between gap-ds-2">
                  Changes
                  {changes && changes.files > 0 && <ChangeSize summary={changes} />}
                </span>
              </RowMenuItem>
            )}
            <RowMenuItem icon={<FolderOpen />} onSelect={onFiles}>
              Files
            </RowMenuItem>
            {pane?.profile === "chat" && (
              <MessagesItem
                returnFocus={() =>
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLElement>(".mobile-header [data-more-trigger]")
                      ?.focus({ preventScroll: true }),
                  )
                }
              />
            )}
            {access && (
              <RowMenuItem
                icon={access.shared ? <Eye /> : <Lock />}
                onSelect={() => setAccessOpen(true)}
              >
                {access.label}
              </RowMenuItem>
            )}
          </RowMenuSheet>
        ) : (
          <>
            {pane?.profile === "chat" && pane.sessionId && (
              <ChangesToggle
                sessionId={pane.sessionId}
                className={
                  changesIcon
                    ? "mobile-tab-strip-new mobile-icon mobile-glass"
                    : newTabAlone
                      ? // Glass without the icon's fixed width: here it still shows the change's size.
                        "mobile-tab-strip-new mobile-glass"
                      : "mobile-tab-strip-new"
                }
                summary={changesIcon ? null : changes}
              />
            )}
            <button
              type="button"
              data-new-tab-trigger
              className={
                newTabAlone
                  ? "mobile-tab-strip-new mobile-icon mobile-glass"
                  : "mobile-tab-strip-new"
              }
              aria-label="New tab"
              aria-haspopup="dialog"
              disabled={!canEdit || project.tabs.length >= 32}
              onClick={onNewTab}
            >
              <Plus />
            </button>
          </>
        )}
      </div>
      {drag &&
        createPortal(
          <div className="mobile-tab-drop" aria-hidden="true" data-testid="tab-drop">
            {drag.zones.map((zone, side) => (
              <div
                key={side}
                className="mobile-tab-drop-side"
                data-side={sides[side]}
                data-over={drag.over === side ? "" : undefined}
                style={zone}
              >
                <span>{sides[side]}</span>
              </div>
            ))}
            <div
              ref={ghost}
              className="mobile-tab-drop-ghost"
              style={{ translate: `${drag.x}px ${drag.y}px` }}
            >
              {drag.label}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Where each side's pane is on screen, below the header and its tabs. */
function dropZones(strip: HTMLElement | null): DropZone[] {
  const shell = strip?.closest(".mobile-shell") ?? document;
  const top = strip?.closest(".mobile-header")?.getBoundingClientRect().bottom ?? 0;
  return [...shell.querySelectorAll(".mobile-pane > .mobile-pane-column")].map((column) => {
    const box = column.getBoundingClientRect();
    const from = Math.max(box.top, top);
    return { left: box.left, top: from, width: box.width, height: box.bottom - from };
  });
}

function zoneAt(zones: DropZone[], x: number, y: number): number | null {
  const side = zones.findIndex(
    (zone) =>
      x >= zone.left && x < zone.left + zone.width && y >= zone.top && y < zone.top + zone.height,
  );
  return side < 0 ? null : side;
}
