import {
  Activity,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { Bot, ChevronLeft, X } from "lucide-react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { BotDirectory, NewBot, BotDot, type BotEntry } from "./bot-directory";
import { cn } from "cn";
import { primitive } from "@/design-system/tokens";
import { describeAuthError } from "@/auth/auth-state";
import { MachineScope } from "@/machines/fleet";
import { useFleet, type Source } from "@/machines/fleet-context";
import type { PersonalWorkspace } from "@/personal/tasks";
import { AgentBotPage, PersonalBotSettings } from "./agent-bot-page";
import { useAgentBots, workspaceBots } from "./agent-bots";
import { EditBotButton, ManagedBotRename } from "./rename-bot";
import { BotAvatar, CustomizeBotDialog } from "./avatars";
import { BotSettings } from "./bot-settings";
import { BotAvatarButton } from "./bot-customize";
import { api } from "@/auth/api";
import { botRoom, ensureBotRoom } from "./bot-room";
import { ChatSizeButton } from "./chat-size-button";
import { arrive, boxOf, dissolve, grow, leave, shrink, type Box } from "./bot-morph";
import { passWayBack, rememberWayBack, setFloatable, took, useFloatRequest } from "./bot-float";
import { TeamConversation } from "./conversation";
import {
  changeWindow,
  clampPlacement,
  clusterFaces,
  clusterLimitFor,
  directoryWidth,
  dismissesDirectory,
  dockLayout,
  emptyWindows,
  fitWindows,
  floatBounds,
  movePlacement,
  resizePlacement,
  type Edge,
  type Placement,
} from "./bot-windows";
import { isUnread, TeamContext, useTeam } from "./state";

// `away`: a bot on another machine, whose full chat opens over there, so there is no way back.
// `face`: the bot's avatar at a given size, for the launcher's cluster.
// `settings`: the bot's settings, for whoever may change them, opened from the header's pencil and
// avatar; `character`: Customize character, opened from inside them. `rename` is an external bot's
// pencil instead.
type ChatEntry = BotEntry & {
  rename?: ReactNode;
  settings?: ((close: () => void, customize: () => void) => ReactNode) | undefined;
  character?: ((close: () => void) => ReactNode) | undefined;
  away?: boolean;
  face: (size: number, glance?: number) => ReactNode;
};

// `returnHere` leads back to this page from a full bot chat; on Teams pages the dock knows the way.
// `onTeams`: the dock is over the Teams page, where a bot's full chat may be what is showing (never
// the phone's, which sits in a project's header).
type Props = PersonalWorkspace & {
  machine: string;
  returnHere?: (() => void) | undefined;
  onTeams?: boolean | undefined;
};

const launcherClass =
  "ds-glass pointer-events-auto relative flex h-(--ds-size-touch) shrink-0 items-center justify-center rounded-ds-pill text-fg-primary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus disabled:opacity-(--ds-opacity-40)";

// Where the person has moved or resized each floating chat, by its key: kept until the app quits,
// across pages and teams.
const placements = new Map<string, Placement>();

// What a resize can pull from: each edge, a little in from the corners, and each corner.
const resizeEdges: [Edge, string][] = [
  ["n", "inset-x-ds-3 top-0 h-ds-1 cursor-ns-resize"],
  ["s", "inset-x-ds-3 bottom-0 h-ds-1 cursor-ns-resize"],
  ["e", "inset-y-ds-3 right-0 w-ds-1 cursor-ew-resize"],
  ["w", "inset-y-ds-3 left-0 w-ds-1 cursor-ew-resize"],
  ["nw", "top-0 left-0 size-ds-3 cursor-nwse-resize"],
  ["se", "right-0 bottom-0 size-ds-3 cursor-nwse-resize"],
  ["ne", "top-0 right-0 size-ds-3 cursor-nesw-resize"],
  ["sw", "bottom-0 left-0 size-ds-3 cursor-nesw-resize"],
];

export function BotDock(props: Props) {
  const { activeTeam, user, place } = useTeam();
  // Route changes dismiss the overlay. Conversation drafts live above it in TeamContext.
  return <Dock key={JSON.stringify([user, activeTeam?.id, props.machine, place])} {...props} />;
}

function Dock(props: Props) {
  const compact = useContext(CompactLayoutContext);
  const state = useTeam();
  const { activeTeam, solo, soloData, data, user, seen, go, goSolo, place } = state;
  const fleet = useFleet();
  const local = useAgentBots();
  const canCreatePersonal =
    (!!user && state.home.data?.personalSpaceId !== undefined) ||
    (local.available && state.personal.available && !state.team);
  const canCreateTeam = !!state.team;
  const [open, setOpen] = useState(false);
  const [glance, setGlance] = useState(0);
  const [windows, setWindows] = useState(emptyWindows);
  // A bot's settings or Customize character, opened from its floating chat's header.
  const [editing, setEditing] = useState<{ key: string; what: "settings" | "character" } | null>(
    null,
  );
  const dock = useRef<HTMLElement>(null);
  const [panelWidth, setPanelWidth] = useState(0);
  // The workspace pane on the page, which a moved chat stays inside.
  const [pane, setPane] = useState<DOMRect | null>(null);
  const [placed, setPlaced] = useState(() => new Map(placements));
  const launcherRef = useRef<HTMLButtonElement>(null);
  // Set while a press lands in the directory or on the launcher; React portals count as inside.
  const inside = useRef(false);
  const layout = dockLayout(panelWidth);
  const [busy, start] = useState(false);
  const [error, fail] = useState("");
  // Creating a DM may finish after the person has closed the dock or changed space.
  const opening = useRef(false);
  useEffect(
    () => () => {
      opening.current = false;
    },
    [],
  );

  const sources: (Source | undefined)[] = fleet?.sources ?? [undefined];
  // Keep a machine and a private/shared space in the identity. Labels are not unique.
  const personal: ChatEntry[] = sources.flatMap((source) =>
    (source ? workspaceBots(source.agents, activeTeam?.id) : local.bots).flatMap((agent) => {
      const bot = agent.personalBot;
      if (!bot || agent.supervisor) return [];
      const key = JSON.stringify(["agent", source?.host.machineId, bot.id]);
      const connection = source ? source.connection.transport : local.connection;
      const canEdit = source?.canEdit ?? props.canEdit;
      return [
        {
          key,
          away: !!source && source.host.machineId !== props.machine,
          name: bot.name,
          scope: source?.host.label ?? "",
          indexed: !!source?.indexed,
          needsYou: agent.status === "needs_input" || agent.attention?.kind === "needs_input",
          starred: state.starred.includes(bot.id),
          draft: { team: "machine:" + agent.id, room: bot.id },
          unread: !!agent.attention && !agent.attention.seen,
          lastActive: Date.parse(agent.updatedAt),
          local: { connection, session: agent.id },
          settings:
            canEdit && connection
              ? (close: () => void) => (
                  <MachineScope source={source}>
                    <PersonalBotSettings agent={agent} close={close} />
                  </MachineScope>
                )
              : undefined,
          avatar: (
            <BotAvatar
              name={bot.name}
              appearance={bot.appearance}
              size={24}
              working={agent.status === "working"}
            />
          ),
          face: (size: number, glance?: number) => (
            <BotAvatar
              name={bot.name}
              appearance={bot.appearance}
              size={size}
              working={agent.status === "working"}
              glance={glance}
            />
          ),
          enter: () => Promise.resolve(undefined),
          expand: () =>
            source && fleet
              ? fleet.visit(source.host, { kind: "teams", then: () => go("agent-bot", bot.id) })
              : go("agent-bot", bot.id),
          chat: () => (
            <MachineScope source={source}>
              <AgentBotPage
                {...props}
                workspace={source ? source.connection.workspace : props.workspace}
                canEdit={canEdit}
                docked
                botId={bot.id}
              />
            </MachineScope>
          ),
        },
      ];
    }),
  );
  const managed: ChatEntry[] = [
    { team: solo, resource: soloData, privateRoom: true },
    { team: activeTeam, resource: data, privateRoom: false },
  ].flatMap(({ team, resource, privateRoom }) => {
    const view = resource.data;
    if (!team || !user || !view) return [];
    return view.bots
      .filter((b) => b.canDm)
      .map((bot) => {
        const room = botRoom(view, user, bot.id);
        return {
          key: JSON.stringify([team.id, bot.id]),
          name: bot.name,
          scope: team.name,
          indexed: false,
          needsYou: false,
          starred: !!room && state.starred.includes(room.id),
          draft: room ? { team: team.id, room: room.id } : undefined,
          unread: !!room && isUnread(room, seen, user),
          lastActive: Date.parse(room?.lastAt ?? "") || 0,
          ...(bot.externalProvider
            ? {
                rename: (
                  <ManagedBotRename
                    bot={bot}
                    teamId={team.id}
                    user={user}
                    refresh={resource.refresh}
                  />
                ),
              }
            : bot.owner === user
              ? {
                  settings: room
                    ? (close: () => void, customize: () => void) => (
                        <TeamContext
                          value={{
                            ...state,
                            team,
                            data: resource,
                            go: privateRoom ? goSolo : go,
                            place: { section: "room", room: room.id, solo: privateRoom },
                          }}
                        >
                          <BotSettings
                            open
                            onOpenChange={(next) => !next && close()}
                            trigger={false}
                            teamId={team.id}
                            room={room.id}
                            view={view}
                            bot={bot}
                            working={false}
                            onCustomize={customize}
                            onModel={async (model) => {
                              await api.teamCommand(team.id, {
                                kind: "configure_bot",
                                botId: bot.id,
                                model,
                              });
                              await resource.refresh();
                            }}
                          />
                        </TeamContext>
                      )
                    : undefined,
                  character: (close: () => void) => (
                    <CustomizeBotDialog
                      botName={bot.name}
                      initialAppearance={bot.appearance}
                      onSave={async (appearance) => {
                        await api.teamCommand(team.id, {
                          kind: "configure_bot",
                          botId: bot.id,
                          appearance,
                        });
                        await resource.refresh();
                      }}
                      onClose={close}
                    />
                  ),
                }
              : {}),
          avatar: <BotAvatar name={bot.name} size={24} appearance={bot.appearance} />,
          face: (size: number, glance?: number) => (
            <BotAvatar name={bot.name} size={size} appearance={bot.appearance} glance={glance} />
          ),
          enter: async () => {
            if (room) return room.id;
            const id = await ensureBotRoom(team.id, view, user, bot.id);
            await resource.refresh();
            return id;
          },
          expand: (id = room?.id) => {
            if (id) (privateRoom ? goSolo : go)("room", id);
          },
          chat: () =>
            room ? (
              <TeamContext
                value={{
                  ...state,
                  team,
                  data: resource,
                  go: privateRoom ? goSolo : go,
                  place: { section: "room", room: room.id, solo: privateRoom },
                }}
              >
                <TeamConversation
                  docked
                  id={room.id}
                  view={view}
                  teamId={team.id}
                  machine={props.machine}
                  workspace={props.workspace}
                />
              </TeamContext>
            ) : (
              <p className="px-ds-4 py-ds-3 text-ui text-fg-secondary">
                Chat unavailable. Reopen it from the bot list.
              </p>
            ),
        };
      });
  });
  const entries = [...personal, ...managed].sort(
    (a, b) =>
      Number(b.needsYou) - Number(a.needsYou) ||
      Number(b.unread) - Number(a.unread) ||
      Number(b.starred) - Number(a.starred) ||
      b.lastActive - a.lastActive,
  );
  const available = !!entries.length || canCreatePersonal || canCreateTeam;
  useLayoutEffect(() => {
    const panel = dock.current?.parentElement;
    if (!panel || compact || !available) return;
    const measure = () => {
      const width = panel.clientWidth;
      setPanelWidth(width);
      setPane(panel.getBoundingClientRect());
      setWindows((prev) => fitWindows(prev, dockLayout(width).capacity));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [compact, available]);
  // On the phone the dock sits in the header row, and how wide that row is decides one face or two.
  const [row, setRow] = useState(0);
  useLayoutEffect(() => {
    const header = dock.current?.parentElement;
    if (!header || !compact || !available) return;
    const measure = () => setRow(header.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [compact, available]);
  // The page keeps a gutter clear of the launcher (`--bot-dock-gutter`), so tell it how wide the
  // launcher is: the pill grows with the faces. Written only when it changes, and
  // removed when the dock goes away or is hidden (Settings), where the gutter falls back to the
  // circle's width.
  const gutterPanel = useRef<HTMLElement | null>(null);
  // Where a closing surface shrinks to: the launcher as it last was, hidden while the surface is open.
  const launcherBox = useRef<Box>({ width: 44, height: 44, radius: 22 });
  useLayoutEffect(() => {
    const panel = dock.current?.parentElement;
    const width = launcherRef.current?.offsetWidth;
    if (!panel || compact || !width) return;
    launcherBox.current = boxOf(launcherRef.current as HTMLButtonElement);
    gutterPanel.current = panel;
    if (panel.style.getPropertyValue("--bot-launcher-width") !== width + "px")
      panel.style.setProperty("--bot-launcher-width", width + "px");
  });
  useLayoutEffect(
    () => () => {
      gutterPanel.current?.style.removeProperty("--bot-launcher-width");
    },
    [],
  );
  // A full bot chat asked to float again: open it here once its entry has loaded.
  const request = useFloatRequest();
  const floatable = compact
    ? []
    : entries.flatMap((e) => (e.draft && !e.indexed ? e.draft.room : []));
  useEffect(() => setFloatable(floatable));
  useEffect(() => () => setFloatable([]), []);
  const requested =
    request && !compact
      ? entries.find((e) => !e.indexed && e.draft?.room === request)?.key
      : undefined;
  useEffect(() => {
    if (!request || !requested) return;
    took(request);
    const width = dock.current?.parentElement?.clientWidth ?? 0;
    setWindows((prev) => changeWindow(prev, requested, "open", dockLayout(width).capacity));
    setOpen(false);
  }, [request, requested]);
  // The surfaces that morph: the panel, and each floating chat by key. `morphFrom` is what the next
  // one to appear grows out of: the launcher's box, or the shell of the surface it replaces;
  // `returned` is set when a surface has shrunk into the launcher.
  const panelRef = useRef<HTMLDivElement>(null);
  const chatRefs = useRef(new Map<string, HTMLDivElement>());
  const morphFrom = useRef<Box | HTMLElement | null>(null);
  const returned = useRef(false);
  // While a surface shrinks into it, the launcher waits to come back.
  const [shrinking, setShrinking] = useState(0);
  const shrinkInto = (element: HTMLElement, done: () => void) => {
    const layer = dock.current;
    if (!layer) return done();
    setShrinking((n) => n + 1);
    // Where the launcher comes back: the dock's bottom-right corner, above its margin, measured
    // now, since the page may have moved since the launcher was last on it.
    const { right, bottom } = layer.getBoundingClientRect();
    const to = { ...launcherBox.current, right, bottom: bottom - parseFloat(primitive.space[4]) };
    void shrink(element, layer, to, done).then(() => {
      returned.current = true;
      setShrinking((n) => n - 1);
    });
  };
  // Moving a chat by its header, or resizing it from an edge or corner. It becomes a placed chat at
  // its first step; until then a press is only a press. A pane that shrinks brings it back inside.
  const placementOf = (key: string) => {
    const stored = placed.get(key);
    return stored && pane && !compact ? clampPlacement(stored, floatBounds(pane)) : undefined;
  };
  const placeChat = (key: string, next: Placement | null) => {
    if (next) placements.set(key, next);
    else placements.delete(key);
    setPlaced(new Map(placements));
  };
  const gesture = useRef<{
    key: string;
    edge: Edge | undefined;
    pointer: number;
    x: number;
    y: number;
    start: Placement;
    next: Placement | null;
  } | null>(null);
  // Which chat is in front when two that were moved overlap: the one last pressed or focused.
  const [front, setFront] = useState<string | null>(null);
  const beginGesture = (event: ReactPointerEvent<HTMLElement>, key: string, edge?: Edge) => {
    if (compact || !pane || event.button !== 0 || !event.isPrimary) return;
    // Only presses on the header or the edge itself: not its buttons, and not the dialogs its
    // buttons open, whose events reach it through React although they are elsewhere on the page.
    const target = event.target as Element;
    if (!event.currentTarget.contains(target)) return;
    if (!edge && target.closest("button, a, input, textarea, [contenteditable]")) return;
    const element = chatRefs.current.get(key);
    if (!element) return;
    const rect = element.getBoundingClientRect();
    // From where it is, at no less than the minimum, so the first step pulls the edge it should.
    const start = clampPlacement(
      placementOf(key) ?? {
        left: rect.left - pane.left,
        top: rect.top - pane.top,
        width: rect.width,
        height: rect.height,
      },
      floatBounds(pane),
    );
    gesture.current = {
      key,
      edge,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start,
      next: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    // No text selected on the way.
    event.preventDefault();
  };
  // While the pointer moves, the chat moves on its own, with nothing else on the page drawn
  // again; where it ends up is kept when the pointer lets go.
  const moveGesture = (event: ReactPointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (!current || !pane || event.pointerId !== current.pointer) return;
    if (!event.buttons) return endGesture();
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.next && Math.hypot(dx, dy) < 3) return;
    const bounds = floatBounds(pane);
    const next = current.edge
      ? resizePlacement(current.start, current.edge, dx, dy, bounds)
      : movePlacement(current.start, dx, dy, bounds);
    current.next = next;
    const element = chatRefs.current.get(current.key);
    if (!element) return;
    element.setAttribute("data-placed", "");
    Object.assign(element.style, {
      position: "fixed",
      left: `${pane.left + next.left}px`,
      top: `${pane.top + next.top}px`,
      width: `${next.width}px`,
      height: `${next.height}px`,
      maxWidth: "none",
      maxHeight: "none",
      margin: "0",
    });
  };
  const endGesture = () => {
    const current = gesture.current;
    gesture.current = null;
    if (current?.next) placeChat(current.key, current.next);
  };
  const gestureHandlers = {
    onPointerMove: moveGesture,
    onPointerUp: endGesture,
    onPointerCancel: endGesture,
    onLostPointerCapture: endGesture,
  };
  const shown = useRef<string[]>([]);
  const panelShown = useRef(false);
  // One surface turning into another in the same corner: the old one's content fades, and its
  // shell resizes into the new one.
  const handOver = (from: Element) => {
    if (dock.current && from instanceof HTMLElement) morphFrom.current = leave(from, dock.current);
  };
  // A press outside puts the panel away: it shrinks into the launcher, or, with chats waiting
  // behind it, turns back into them.
  const dismiss = () => {
    opening.current = false;
    const panel = panelRef.current;
    if (!panel || compact) return setOpen(false);
    if (windows.open.length) {
      handOver(panel);
      return setOpen(false);
    }
    shrinkInto(panel, () => setOpen(false));
  };
  const dismissOutside = useEffectEvent(dismiss);
  // The panel's X and Esc close everything, whichever way the panel was reached: the chats waiting
  // behind it go too, and the panel shrinks into the launcher. Only a chat's back arrow leads from
  // a chat to the list.
  const closeAll = () => {
    opening.current = false;
    const put = () => {
      setWindows((prev) =>
        prev.open.reduce((next, key) => changeWindow(next, key, "minimize", layout.capacity), prev),
      );
      setOpen(false);
    };
    const panel = panelRef.current;
    if (!panel || compact) return put();
    shrinkInto(panel, put);
  };
  // The directory covers the page like a popover, so a press anywhere else puts it away.
  // On a phone the directory is a dialog, which handles this itself.
  useEffect(() => {
    if (!open || compact) return;
    // The press that opened the directory landed on the launcher before this listened.
    inside.current = false;
    const down = () => {
      if (dismissesDirectory({ type: "pointerdown", inside: inside.current })) dismissOutside();
      inside.current = false;
    };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [open, compact]);
  // After each render: what has just appeared grows out of `morphFrom` and takes focus; the
  // launcher, back after a surface shrank into it, fades in and takes focus back. Read from the
  // page, since chats put away stay mounted (hidden) to keep their drafts.
  useLayoutEffect(() => {
    const appeared: HTMLElement[] = [];
    const panel = panelRef.current;
    if (panel && !panelShown.current) appeared.push(panel);
    panelShown.current = !!panel;
    const now = [...chatRefs.current]
      .filter(([, element]) => element.isConnected && element.checkVisibility())
      .map(([key]) => key);
    for (const key of now) {
      const element = chatRefs.current.get(key);
      if (element && !shown.current.includes(key)) appeared.push(element);
    }
    shown.current = now;
    // Focus follows only what the person opened from the dock: not a chat coming back behind
    // a press on the page, and not one appearing while the panel is open.
    const focused = document.activeElement;
    const ours = !focused || focused === document.body || !!dock.current?.contains(focused);
    const layer = dock.current;
    // A shell turns into one surface only, the one in its corner (the panel's, beside the launcher);
    // any other appearing with it rises into place.
    const source = morphFrom.current;
    const heir =
      source instanceof HTMLElement
        ? appeared.reduce<HTMLElement | undefined>(
            (best, element) =>
              !best || element.getBoundingClientRect().right > best.getBoundingClientRect().right
                ? element
                : best,
            undefined,
          )
        : undefined;
    if (source instanceof HTMLElement) morphFrom.current = null;
    for (const element of appeared) {
      if (layer)
        grow(
          element,
          layer,
          source instanceof HTMLElement ? (element === heir ? source : null) : source,
        );
      if (!ours || (panel && element !== panel)) continue;
      requestAnimationFrame(() => {
        if (element.contains(document.activeElement)) return;
        const field = element.querySelector<HTMLElement>(
          'input[type="search"], textarea, [contenteditable="true"]',
        );
        (field ?? element).focus({ preventScroll: true });
      });
    }
    // A box or shell is for the render right after it was set, never a later one.
    if (source instanceof HTMLElement && !heir) dissolve(source);
    morphFrom.current = null;
    const launcher = launcherRef.current;
    if (launcher && returned.current) {
      returned.current = false;
      arrive(launcher);
      const focused = document.activeElement;
      if (!focused || focused === document.body) launcher.focus({ preventScroll: true });
    }
  });
  // Closing removes whatever had focus in the directory; hand it back to the launcher unless the
  // press that closed it put focus somewhere else, such as the composer.
  const wasOpen = useRef(false);
  useEffect(() => {
    const active = document.activeElement;
    if (wasOpen.current && !open && (!active || active === document.body))
      launcherRef.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  if (!available) return null;
  const lookup = (keys: string[]) =>
    keys.flatMap((key) => entries.find((e) => e.key === key) ?? []);
  const active = lookup(windows.open);
  const minimized = lookup(windows.minimized);
  // One surface at a time: the panel puts the chats away for as long as it is open, leaving their
  // drafts and scroll positions intact.
  const visible = open ? [] : active;
  // One surface at a time: the launcher hides while the panel or a floating chat is open.
  const showRail = open || !visible.length;
  // The bot whose full chat this page is (on Teams) is not in the launcher or the panel as well;
  // when it is the only bot, the launcher waits until the person leaves its chat.
  const fullChat =
    props.onTeams && (place.section === "room" || place.section === "agent-bot")
      ? place.room
      : undefined;
  const stacked = fullChat ? entries.filter((entry) => entry.draft?.room !== fullChat) : entries;
  const onlyOnPage = !!entries.length && !stacked.length;
  const showLauncher = !open && !visible.length && !shrinking && !onlyOnPage;
  const faces = clusterFaces(stacked, clusterLimitFor(compact, row));
  // The dot is about the first bot in the list needing the person whose chat is not on screen:
  // on the launcher that is its front face (the list puts attention first, and no chat is on
  // screen with it); on a chat's back arrow it is another bot.
  const overflow = stacked.find(
    (entry) => (entry.needsYou || entry.unread) && !visible.includes(entry),
  );
  const more = stacked.length - faces.length;
  const pill = faces.length > 1 || more > 0;
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1);
  const scopeOf = (entry: BotEntry) => (counts.get(entry.name) === 1 ? "" : entry.scope);
  const nameOf = (entry: BotEntry) =>
    scopeOf(entry) ? `${entry.name} (${entry.scope})` : entry.name;
  // Names the faces, then how many more: "Bots: pm, engineer and 3 more".
  const named = faces.map(nameOf);
  if (more > 0) named.push(`${more} more`);
  const launcherLabel = named.length
    ? "Bots: " +
      (named.length > 1 ? named.slice(0, -1).join(", ") + " and " + named.at(-1) : named[0])
    : "Bots";
  const attention =
    overflow &&
    (scopeOf(overflow) ? `${overflow.name} (${overflow.scope})` : overflow.name) +
      (overflow.needsYou ? " needs you" : " has unread messages");
  // `from` is what the panel grows out of: the launcher, or the chat that asked for all bots.
  const openList = (from?: Element | null) => {
    fail("");
    // With one bot in it, the launcher is that bot's face, so it opens that bot's chat.
    const [only] = stacked;
    if (!compact && stacked.length === 1 && only && !only.indexed && from === launcherRef.current) {
      void openChat(only);
      return;
    }
    if (from && !compact) {
      if (from === launcherRef.current) morphFrom.current = boxOf(from);
      else handOver(from);
    }
    setOpen(true);
  };
  const close = () => {
    opening.current = false;
    setOpen(false);
  };
  // The last chat on screen shrinks into the launcher before it goes.
  const hideChat = (entry: BotEntry) => {
    const change = () =>
      setWindows((prev) => changeWindow(prev, entry.key, "minimize", layout.capacity));
    const element = chatRefs.current.get(entry.key);
    if (open || !element || visible.length !== 1 || visible[0] !== entry) return change();
    shrinkInto(element, change);
  };
  const openChat = async (entry: BotEntry) => {
    opening.current = true;
    start(true);
    fail("");
    try {
      const room = await entry.enter();
      if (!opening.current) return;
      if (compact || entry.indexed) {
        close();
        entry.expand(room);
        return;
      }
      // Over a full chat, another bot takes its place rather than floating on top of it, and
      // inherits its way back, so Collapse still returns to the page the person came from.
      if (fullChat) {
        const next = entry.draft?.room ?? room;
        // As Expand: a bot on another machine opens there, so the way back does not go with it.
        const away = entries.find((candidate) => candidate.key === entry.key)?.away;
        if (next && !away) passWayBack(fullChat, next);
        close();
        entry.expand(room);
        return;
      }
      const width = dock.current?.parentElement?.clientWidth ?? panelWidth;
      // The panel turns into the chat in its place: the chat grows out of the panel's box as the
      // panel's content fades.
      const panel = panelRef.current;
      const launcher = launcherRef.current;
      if (panel) handOver(panel);
      else if (launcher) morphFrom.current = boxOf(launcher);
      setWindows((prev) => changeWindow(prev, entry.key, "open", dockLayout(width).capacity));
      setOpen(false);
    } catch (err) {
      if (!opening.current) return;
      setOpen(true);
      fail(describeAuthError(err));
    } finally {
      opening.current = false;
      start(false);
    }
  };
  const create = (
    <NewBot personal={canCreatePersonal} team={canCreateTeam} busy={busy} close={close} />
  );
  // The panel lists what the stack stands for: its faces and "+N", never the bot already full size.
  const directory = (
    <BotDirectory
      entries={stacked}
      busy={busy}
      error={error}
      openChat={(entry) => void openChat(entry)}
      scopeOf={scopeOf}
    />
  );
  const launcher = (
    <button
      ref={launcherRef}
      type="button"
      onPointerDown={() => {
        inside.current = true;
      }}
      // A mouse arriving over the stack makes each face play its expression once.
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setGlance((count) => count + 1);
      }}
      // A circle for one bot or none; with several, a pill of the same height that grows sideways.
      className={cn(
        compact
          ? // 40 to look at, 44 to press.
            // The sheet is the surface there: the launcher fades out under it and back after.
            cn(
              "mobile-glass mobile-hit-area pointer-events-auto relative flex h-(--ds-size-control-xl) shrink-0 items-center justify-center rounded-ds-pill text-fg-primary transition-opacity duration-(--ds-motion-duration-slow) ease-ds-out outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus motion-reduce:duration-(--ds-motion-duration-fast)",
              open && "opacity-0 duration-(--ds-motion-duration-slow-out) ease-ds-in",
            )
          : launcherClass,
        pill
          ? "w-auto gap-ds-1 px-ds-2"
          : compact
            ? "w-(--ds-size-control-xl)"
            : "w-(--ds-size-touch)",
      )}
      aria-label={launcherLabel}
      aria-description={attention || undefined}
      title="Bots"
      disabled={busy}
      // On desktop the launcher is gone while what it opens is there; the phone's stays under its
      // sheet.
      aria-expanded={compact ? open : undefined}
      onClick={(event) => (open ? dismiss() : openList(event.currentTarget))}
    >
      {faces.length ? (
        <BotCluster faces={faces} more={more} glance={glance} compact={compact} />
      ) : (
        <Bot className="size-ds-icon-lg" />
      )}
      {overflow && (
        // Centred on the rounded end where its edge crosses 45 degrees, for a circle or a pill.
        // Spacing steps here are 3.25px (a 13px root): with the 1px glass rim on desktop and the
        // phone's 1px border, these are the steps that put the centre nearest that point.
        <BotDot
          needsYou={overflow.needsYou}
          place={compact ? "top-0.5 right-0.5" : "top-1 right-1"}
        />
      )}
    </button>
  );
  if (compact)
    return (
      <aside ref={dock} data-bot-dock="" aria-label="Bot chats">
        {!onlyOnPage && launcher}
        <Dialog open={open} onOpenChange={close}>
          <DialogContent
            size="fullscreen"
            showCloseButton={false}
            aria-describedby={undefined}
            className="bg-surface pt-[var(--mobile-safe-top)] pb-[var(--mobile-safe-bottom)]"
            onOpenAutoFocus={(event) => event.preventDefault()}
          >
            <div className="flex min-h-ds-header shrink-0 items-center gap-ds-2 px-ds-3">
              <DialogTitle className="min-w-0 flex-1 truncate">Bots</DialogTitle>
              {create}
              <Button variant="ghost" size="icon-xl" aria-label="Close bot chats" onClick={close}>
                <X />
              </Button>
            </div>
            {directory}
          </DialogContent>
        </Dialog>
      </aside>
    );
  const paneClass =
    "pointer-events-auto flex max-h-[min(720px,90dvh)] min-h-0 max-w-full flex-col overflow-hidden rounded-t-ds-lg border border-b-0 border-border-default bg-surface shadow-(--ds-shadow-floating) outline-none";
  return (
    <aside
      ref={dock}
      data-bot-dock=""
      className={cn(
        "pointer-events-none absolute right-ds-4 bottom-0 z-20 flex max-w-[calc(100%-2*var(--ds-space-4))] items-end gap-ds-3",
        // Open, the dock spans the pane below its header so the directory can shrink to fit.
        open
          ? "h-[calc(100%-var(--ds-layout-header))]"
          : "max-h-[calc(100%-var(--ds-layout-header))]",
      )}
      aria-label="Bot chats"
      onKeyDown={(e) => {
        if (
          open &&
          dismissesDirectory({ type: "keydown", key: e.key, handled: e.defaultPrevented })
        ) {
          e.stopPropagation();
          closeAll();
        }
      }}
    >
      {[...active, ...minimized].map((current) => {
        const placement = placementOf(current.key);
        return (
          <Activity key={current.key} mode={visible.includes(current) ? "visible" : "hidden"}>
            <div
              ref={(element) => {
                if (element) chatRefs.current.set(current.key, element);
                else chatRefs.current.delete(current.key);
              }}
              role="region"
              tabIndex={-1}
              aria-label={
                scopeOf(current) ? current.name + " (" + current.scope + ")" : current.name
              }
              onKeyDown={(e) => {
                if (!open && e.key === "Escape" && !e.defaultPrevented) {
                  e.stopPropagation();
                  hideChat(current);
                }
              }}
              // Floats like the bot list, its corners and gap matching the launcher's, at a size that
              // keeps the page header and the first rows behind it readable.
              // Moved or resized, it is where the person left it, at their size, whatever the column.
              data-placed={placement ? "" : undefined}
              onPointerDownCapture={() => setFront(current.key)}
              onFocusCapture={() => setFront(current.key)}
              style={
                placement && pane
                  ? {
                      position: "fixed",
                      left: pane.left + placement.left,
                      top: pane.top + placement.top,
                      width: placement.width,
                      height: placement.height,
                      maxWidth: "none",
                      maxHeight: "none",
                      margin: 0,
                      zIndex: front === current.key ? 1 : undefined,
                    }
                  : undefined
              }
              className={cn(
                paneClass,
                "relative mb-ds-4 h-[min(720px,60dvh)] w-[calc(var(--ds-layout-reading)/2)] rounded-b-ds-lg border-b",
              )}
            >
              {/* Pointer only: the chat works the same without moving it. */}
              {!compact &&
                resizeEdges.map(([edge, place]) => (
                  <div
                    key={edge}
                    aria-hidden="true"
                    data-resize={edge}
                    className={cn("absolute z-10 touch-none select-none", place)}
                    onPointerDown={(event) => beginGesture(event, current.key, edge)}
                    {...gestureHandlers}
                  />
                ))}
              {/* The header moves the chat (its buttons stay buttons); a double-click puts it back
                in its corner at its own size. */}
              <div
                data-chat-header=""
                className="flex h-ds-header shrink-0 cursor-grab touch-none items-center gap-ds-1 px-ds-2 text-ui select-none active:cursor-grabbing"
                onPointerDown={(event) => beginGesture(event, current.key)}
                {...gestureHandlers}
                onDoubleClick={(event) => {
                  const target = event.target as Element;
                  if (!event.currentTarget.contains(target)) return;
                  if (target.closest("button, a, input, textarea, [contenteditable]")) return;
                  placeChat(current.key, null);
                }}
              >
                {!showRail && (
                  // With the launcher hidden, the way back to every bot carries its dot: another
                  // bot needing the person still shows while they are in this chat.
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="All bots"
                    aria-description={attention || undefined}
                    className="relative"
                    onClick={() => openList(chatRefs.current.get(current.key))}
                  >
                    <ChevronLeft />
                    {overflow && <BotDot needsYou={overflow.needsYou} place="top-0.5 right-0.5" />}
                  </Button>
                )}
                {current.settings && (
                  <BotAvatarButton
                    small
                    name={current.name}
                    onClick={() => setEditing({ key: current.key, what: "settings" })}
                  >
                    {current.avatar}
                  </BotAvatarButton>
                )}
                <span className="flex min-w-0 items-center gap-ds-2 p-ds-1">
                  {!current.settings && current.avatar}
                  <span className="truncate font-medium">{current.name}</span>
                  {scopeOf(current) && (
                    <span className="truncate text-xs text-fg-secondary">{current.scope}</span>
                  )}
                </span>
                {current.rename ??
                  (current.settings && (
                    <EditBotButton
                      onClick={() => setEditing({ key: current.key, what: "settings" })}
                    />
                  ))}
                {editing?.key === current.key &&
                  (editing.what === "settings"
                    ? current.settings?.(
                        () => setEditing(null),
                        () => setEditing({ key: current.key, what: "character" }),
                      )
                    : current.character?.(() => setEditing(null)))}
                <span className="flex-1" />
                <ChatSizeButton
                  to="full"
                  onClick={() => {
                    close();
                    const room = current.draft?.room;
                    if (room && !current.away)
                      rememberWayBack(
                        room,
                        props.returnHere ??
                          (() => (place.solo ? goSolo : go)(place.section, place.room, place.item)),
                      );
                    current.expand();
                  }}
                />
                {/* One way to put the chat away: it keeps its draft and scroll for next time. */}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close bot chats"
                  onClick={() => hideChat(current)}
                >
                  <X />
                </Button>
              </div>
              <div className="min-h-0 flex-1 [--ds-layout-gutter:var(--ds-layout-gutter-compact)] [&_[data-message-box]]:max-w-full">
                {current.chat()}
              </div>
            </div>
          </Activity>
        );
      })}
      {showRail && (
        <div
          className={cn(
            "flex min-h-0 flex-col items-end pb-ds-4",
            // Open, the column may narrow with a narrow pane so the whole list stays in view.
            open ? "max-h-full min-w-0 gap-ds-4" : "shrink-0 gap-ds-3",
          )}
        >
          {open && (
            // Anchored to the launcher like a popover: right-aligned, just above it.
            <div
              ref={panelRef}
              tabIndex={-1}
              className={cn(paneClass, "rounded-b-ds-lg border-b outline-none")}
              style={{ width: directoryWidth }}
              onPointerDown={() => {
                inside.current = true;
              }}
            >
              <div className="flex h-ds-header shrink-0 items-center gap-ds-1 px-ds-2 text-ui">
                <span className="min-w-0 flex-1 truncate pl-ds-2 ds-page-title">Bots</span>
                {create}
                <Button variant="ghost" size="icon" aria-label="Close bot chats" onClick={closeAll}>
                  <X />
                </Button>
              </div>
              {directory}
            </div>
          )}
          {showLauncher && launcher}
        </div>
      )}
    </aside>
  );
}

// One face fills the circle. Several, up to three (two on a narrow phone), in the Bots panel's
// order, overlap a third, each on a solid circle that reads apart from the launcher in both themes
// (sunken on the desktop's glass, raised on the phone's darker one), the face about three quarters
// of it, each circle over the one to its left. The
// bots past them are one more such circle on top, "+N", neutral (attention is only ever the dot).
// Each circle but the last is cut 2px clear of the next, so the ring at an overlap is the pill
// itself, whatever the glass shows and on hover too. Hover moves nothing: the pill takes the hover
// fill and each face plays its expression once (BotAvatar's glance).
const stackCircle =
  "flex size-(--ds-size-control) shrink-0 items-center justify-center rounded-full not-first:-ml-ds-2 not-last:[mask-image:radial-gradient(circle_at_calc(1.5*var(--ds-size-control)-var(--ds-space-2))_50%,transparent_calc(var(--ds-size-control)/2+2px),#000_calc(var(--ds-size-control)/2+2.5px))]";
// About 75% of the 28px circle.
const STACK_FACE = 21;
function BotCluster({
  faces,
  more,
  glance,
  compact,
}: {
  faces: ChatEntry[];
  more: number;
  glance: number;
  compact: boolean;
}) {
  const one = faces.length === 1 && !more;
  const circle = cn(stackCircle, compact ? "bg-surface-raised" : "bg-surface-sunken");
  return (
    <span aria-hidden="true" className="pointer-events-none flex items-center">
      {one
        ? faces.map((entry) => (
            <span key={entry.key} className="flex">
              {entry.face(28, glance)}
            </span>
          ))
        : faces.map((entry) => (
            <span key={entry.key} className={circle}>
              {entry.face(STACK_FACE, glance)}
            </span>
          ))}
      {!one && more > 0 && (
        // Drawn, not text: the label says how many more there are.
        <span
          data-bot-count={`+${more}`}
          className={cn(
            circle,
            "text-xs font-medium text-fg-secondary tabular-nums before:content-[attr(data-bot-count)]",
          )}
        />
      )}
    </span>
  );
}
