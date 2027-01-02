import {
  Activity,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { ChevronLeft, X } from "lucide-react";
import botLauncher from "@/assets/bot-launcher.svg";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { EdgeFade } from "@/components/ui/edge-fade";
import { HIDE_NATIVE_SCROLLBAR } from "@/agents/overlay-scrollbar";
import { canConnectBot, type AddBotAction } from "./bot-connect";
import { BotDirectory, NewBot, BotDot, type BotEntry } from "./bot-directory";
import { BotOfferBubble } from "./bot-offer-bubble";
import { useAgents } from "@/agents/context";
import { agentPreview, useLoadPreviews } from "./bot-previews";
import { cn } from "cn";
import { duration, reducedMotion } from "@/lib/motion";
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
import { ConversationDialog } from "./forms";
import { api } from "@/auth/api";
import { botRoom, ensureBotRoom } from "./bot-room";
import { ChatSizeButton } from "./chat-size-button";
import {
  arrive,
  boxOf,
  dissolve,
  grow,
  hold,
  keepLooks,
  leave,
  moveCover,
  moveFaces,
  placesOf,
  reveal,
  rowTime,
  settle,
  showLooks,
  shrink,
  shrinkAway,
  skipEntrances,
  slide,
  unveil,
  type Box,
  type FacePlaces,
} from "./bot-morph";
import {
  passWayBack,
  rememberWayBack,
  setFloatable,
  takeRow,
  took,
  useFloatRequest,
} from "./bot-float";
import { TeamConversation } from "./conversation";
import {
  changeWindow,
  clampSize,
  clusterFaces,
  clusterLimitFor,
  directoryWidth,
  dismissesDirectory,
  dockLayout,
  emptyWindows,
  fitWindows,
  floatMaxHeight,
  floatRoom,
  inGap,
  resizeSize,
  railClearance,
  restoreRow,
  rowFade,
  rowPast,
  rowRest,
  rowRight,
  rowStop,
  rowWidth,
  type Edge,
  type FloatSize,
} from "./bot-windows";
import { isUnread, TeamContext, useTeam } from "./state";
import { BotBarContext } from "@/window/band";
import { useBotPlacement } from "./bot-placement";
import { TopDock } from "./bot-top-dock";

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
// `page`: which page this is, outside Teams: each keeps its own floating chats.
type Props = PersonalWorkspace & {
  onAddBotChange?: (action: AddBotAction | null) => void;
  machine: string;
  returnHere?: (() => void) | undefined;
  onTeams?: boolean | undefined;
  page?: string | undefined;
  /** The launcher is one round button whatever the number of bots: where it has no room to grow. */
  single?: boolean | undefined;
  /**
   * Draws the launcher as one of a pill of places, where the phone has one (a closed Duo held
   * upright): given the launcher, or nothing with no bots to show, and again over the open sheet
   * with the way to close it, so the pill stays where it was.
   */
  places?: ((bot: ReactNode, over: boolean) => ReactNode) | undefined;
};

const launcherClass =
  "ds-glass ds-glass-cover pointer-events-auto relative flex h-(--ds-size-touch) shrink-0 items-center justify-center rounded-ds-pill text-fg-primary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus disabled:opacity-(--ds-opacity-40)";

// The size the person gave each floating chat, by its key: kept until the app quits, across pages
// and teams.
const sizes = new Map<string, FloatSize>();

// What a resize pulls from: the edges away from the launcher's corner, where the chat is anchored,
// and the corner between them.
const resizeEdges: [Edge, string][] = [
  ["n", "top-0 right-ds-3 left-ds-3 h-ds-1 cursor-ns-resize"],
  ["w", "top-ds-3 bottom-ds-3 left-0 w-ds-1 cursor-ew-resize"],
  ["nw", "top-0 left-0 size-ds-3 cursor-nwse-resize"],
];

// A floating chat's size: the person's, if they resized it. Never wider than the row beside the
// rail, nor taller than the pane under its header; the row does not narrow it while the panel is
// open (it scrolls instead), so nothing in it wraps again as it slides.
const sizeStyle = (size: FloatSize | undefined, pane: FloatSize | null, narrow: boolean) => ({
  ...(size && { width: size.width, height: size.height }),
  ...(pane && {
    // In a narrow pane it has the rail's place too.
    maxWidth: narrow ? Math.max(0, pane.width - 2 * railRight) : rowWidth(pane.width, false),
    maxHeight: floatMaxHeight(pane.height),
  }),
});

// In a narrow pane the chat takes the rail's place, at the corner's margin.
const railRight = parseFloat(primitive.space[4]);

const after = (time: number) => performance.now() + time;

export function BotDock(props: Props) {
  const { activeTeam, user, place } = useTeam();
  // On Teams, a conversation or Artifacts; anything else there is Tasks (with a dialog over it).
  const room = ["room", "agent-bot", "personal-channel"].includes(place.section);
  const teams = room
    ? JSON.stringify([place.section, place.room])
    : place.section === "artifacts"
      ? "artifacts"
      : "tasks";
  const compact = useContext(CompactLayoutContext);
  const bar = useContext(BotBarContext);
  const { placement } = useBotPlacement();
  // Along the top right the sidebar is the app's, not the page's: it stays as the page changes.
  if (!compact && bar && placement === "top") {
    const page = JSON.stringify([activeTeam?.id, "top"]);
    return <TopBots key={JSON.stringify([user, props.machine, page])} {...props} page={page} />;
  }
  const page = JSON.stringify([activeTeam?.id, props.onTeams === false ? props.page : teams]);
  // Another page's dock is another dock, with that page's chats. Conversation drafts, and the chats
  // each page has open, live above it in TeamContext.
  return (
    <Dock
      key={JSON.stringify([user, props.machine, page])}
      {...props}
      page={page}
      // A project chat is the page, not Resources or Tasks, which keep its tab selected.
      onChat={props.onTeams === false && !!props.page?.startsWith("chat:")}
    />
  );
}

function TopBots(props: Props & { page: string }) {
  const state = useTeam();
  const local = useAgentBots();
  const entries = useBotRoster(props);
  const [creating, setCreating] = useState(false);
  const canCreatePersonal =
    (!!state.user && state.home.data?.personalSpaceId !== undefined) ||
    (local.available && state.personal.available && !state.team);
  const canCreate = canCreatePersonal || !!state.team;
  const connects = canConnectBot(state.home.data, {
    personal: canCreatePersonal,
    activeTeam: !!state.activeTeam,
    team: !!state.team,
  });
  if (!entries.length && !canCreate) return null;
  return (
    <TopDock
      entries={entries}
      page={props.page}
      canCreate={canCreate}
      connects={connects}
      onCreate={() => setCreating(true)}
      creating={
        creating && (
          <ConversationDialog
            mode="bot"
            {...(canCreatePersonal ? { personalBot: props } : {})}
            onClose={() => setCreating(false)}
          />
        )
      }
      onAddBotChange={props.onAddBotChange}
      returnHere={props.returnHere}
      onTeams={props.onTeams}
    />
  );
}

// Every bot the person can chat with here, in the Bots list's order: whoever needs them, then
// unread, then starred, then most recent.
function useBotRoster(props: Props): ChatEntry[] {
  const state = useTeam();
  const { activeTeam, solo, soloData, data, user, seen, go, goSolo } = state;
  const fleet = useFleet();
  const local = useAgentBots();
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
          privateBot: !!activeTeam,
          indexed: !!source?.indexed,
          needsYou: agent.status === "needs_input" || agent.attention?.kind === "needs_input",
          starred: state.starred.includes(bot.id),
          draft: { team: "machine:" + agent.id, room: bot.id },
          unread: !!agent.attention && !agent.attention.seen,
          lastActive: Date.parse(agent.updatedAt),
          preview: { ...agentPreview(agent), local: { connection, session: agent.id } },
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
          privateBot: privateRoom && !!activeTeam,
          indexed: false,
          needsYou: false,
          starred: !!room && state.starred.includes(room.id),
          draft: room ? { team: team.id, room: room.id } : undefined,
          preview: {
            started: !!room?.lastAt,
            version: room?.lastAt ?? "",
            room: room && { team: team.id, room: room.id },
          },
          unread: !!room && isUnread(room, seen, user),
          lastActive: Date.parse(room?.lastAt ?? "") || 0,
          ...(bot.externalProvider
            ? bot.owner === user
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
              : {}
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
  const roster = [...personal, ...managed];
  const entries = [...roster].sort(
    (a, b) =>
      Number(b.needsYou) - Number(a.needsYou) ||
      Number(b.unread) - Number(a.unread) ||
      Number(b.starred) - Number(a.starred) ||
      b.lastActive - a.lastActive,
  );
  return entries;
}

function Dock(props: Props & { page: string; onChat: boolean }) {
  const compact = useContext(CompactLayoutContext);
  const state = useTeam();
  const { activeTeam, solo, soloData, data, user, go, goSolo, place } = state;
  const local = useAgentBots();
  const agents = useAgents();
  const canCreatePersonal =
    (!!user && state.home.data?.personalSpaceId !== undefined) ||
    (local.available && state.personal.available && !state.team);
  const canCreateTeam = !!state.team;
  const [open, setOpen] = useState(false);
  const [glance, setGlance] = useState(0);
  // This page's own chats, as they were when it was last on screen.
  const { pages } = state.floats;
  const [windows, setWindows] = useState(() => pages.get(props.page)?.windows ?? emptyWindows);
  useLayoutEffect(() => {
    pages.set(props.page, { scroll: pages.get(props.page)?.scroll ?? 0, windows });
  }, [pages, props.page, windows]);
  // Those are there at once, with nothing played again: no opening, no focus taken. Until the
  // person moves it, the row is put back where it was scrolled to as they come in.
  const restored = useRef(new Set(windows.open));
  const [scrollBack] = useState(() => pages.get(props.page)?.scroll ?? 0);
  const scrollTo = useRef<number | null>(scrollBack || null);
  // The chats of the bots in the panel, rendered out of sight once it is open, so the one picked
  // is all there as it opens (they stay, as chats put away do).
  const [warm, setWarm] = useState<string[]>([]);
  // A bot's settings or Customize character, opened from its floating chat's header.
  const [editing, setEditing] = useState<{ key: string; what: "settings" | "character" } | null>(
    null,
  );
  const [creating, setCreating] = useState(false);
  const canCreate = canCreatePersonal || canCreateTeam;
  const connects = canConnectBot(state.home.data, {
    personal: canCreatePersonal,
    activeTeam: !!activeTeam,
    team: !!state.team,
  });
  const { onAddBotChange } = props;
  useEffect(() => {
    if (!canCreate || !onAddBotChange) return;
    onAddBotChange({
      connects,
      open: () => {
        setOpen(false);
        setCreating(true);
      },
    });
    return () => onAddBotChange(null);
  }, [canCreate, connects, onAddBotChange]);
  const dock = useRef<HTMLElement>(null);
  // The row of floating chats, and whether it goes back to its right end after the next render
  // (a chat or the panel opening). It scrolls from its right end, where it rests, so it stays
  // there by itself as it or its chats change size, and a chat growing pushes the ones before it.
  const rowRef = useRef<HTMLDivElement>(null);
  const toEnd = useRef(false);
  // Until when the row stays where it was just put: a chat laying itself out as it opens may bring
  // something of its own into view, which moves the row under it by a few pixels.
  const pinned = useRef({ at: 0, until: 0 });
  // How far its chats went past its left edge as last drawn, which the next change moves from: at
  // rest, less where it is scrolled to, in a pane this wide.
  const pastWas = useRef<{ rest: number; scroll: number; pane: number } | null>(null);
  // What the row does at rest so no chat is cut a few pixels past that edge (`rowRest`).
  const resting = useRef({ whole: false, push: 0 });
  const leftMove = useRef<Animation | null>(null);
  // The motion of the next render: where each chat on screen was, to slide from.
  const before = useRef<Map<string, DOMRect> | null>(null);
  // The panel's shell as it closes onto the rail (set as it goes, settled once the rail is back),
  // and whether the panel was open at the last render, for the row's edge to move with it.
  const closing = useRef<HTMLElement | null>(null);
  const held = useRef<HTMLElement | null>(null);
  const settling = useRef(false);
  const wasPanel = useRef(false);
  const edgeMove = useRef<Animation | null>(null);
  const [panelWidth, setPanelWidth] = useState(0);
  // The workspace pane on the page, which a resized chat stays inside.
  const [pane, setPane] = useState<DOMRect | null>(null);
  const [sized, setSized] = useState(() => new Map(sizes));
  /** The bots' place in the pill drawn over the open sheet. */
  const placeRef = useRef<HTMLButtonElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  // Set while a press lands in the directory or on the launcher; React portals count as inside.
  const inside = useRef(false);
  // Not measured yet, it is as it mostly is: wide.
  const layout = dockLayout(panelWidth || Infinity);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  // Creating a DM may finish after the person has closed the dock or changed space.
  const opening = useRef(false);
  useEffect(
    () => () => {
      opening.current = false;
    },
    [],
  );

  const entries = useBotRoster(props);
  // Read before the list is asked for, so each row has its last message as it opens.
  useLoadPreviews(
    entries.map((entry) => entry.preview),
    open,
  );
  const available = !!entries.length || canCreatePersonal || canCreateTeam;
  useLayoutEffect(() => {
    const panel = dock.current?.parentElement;
    if (!panel || compact || !available) return;
    const measure = () => {
      const width = panel.clientWidth;
      setPanelWidth(width);
      setPane(panel.getBoundingClientRect());
      // The Bots list opens over the end of the row: a chat it leaves no room for goes back into
      // its icon, the oldest first, rather than being cut off at the row's other end.
      setWindows((prev) => fitWindows(prev, dockLayout(width, open).capacity));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [compact, available, open]);
  useLayoutEffect(() => {
    const panel = dock.current?.parentElement;
    if (!panel || compact || !available) return;
    panel.style.setProperty("--bot-rail-clearance", railClearance(entries.length) + "px");
    // What a reply box in the launcher's corner keeps clear of it, so Send is never under it.
    panel.style.setProperty("--bot-rail-inset", railClearance(1) + "px");
    return () => {
      panel.style.removeProperty("--bot-rail-clearance");
      panel.style.removeProperty("--bot-rail-inset");
    };
  }, [available, compact, entries.length]);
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
  // Where a closing surface shrinks to: the launcher as it last was, hidden while the surface is open.
  const labelPanel = useRef<HTMLElement | null>(null);
  const launcherBox = useRef<Box>({ width: 44, height: 44, radius: 22 });
  const [railHeight, setRailHeight] = useState(parseFloat(primitive.size.touch));
  useLayoutEffect(() => {
    const panel = dock.current?.parentElement;
    const width = launcherRef.current?.offsetWidth;
    if (!panel || compact || !width) return;
    launcherBox.current = boxOf(launcherRef.current as HTMLButtonElement);
    // With its "New bot" label it is wider than the margin beside a centred composer.
    labelPanel.current = panel;
    panel.toggleAttribute("data-bot-launcher-label", width > 2 * launcherBox.current.height);
  });
  useLayoutEffect(() => () => labelPanel.current?.removeAttribute("data-bot-launcher-label"), []);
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
  // With the chats that were floating when it expanded, in their order, if it expanded from here.
  const focusChat = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!request || !requested) return;
    took(request);
    const width = dock.current?.parentElement?.clientWidth ?? 0;
    const capacity = dockLayout(width).capacity;
    const row = takeRow(request);
    focusChat.current = requested;
    restored.current.add(requested);
    setWindows((prev) =>
      row ? restoreRow(row, requested, capacity) : changeWindow(prev, requested, "open", capacity),
    );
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
  const shrinkInto = (element: HTMLElement, done: () => void, together = false) => {
    const layer = dock.current;
    if (!layer) return done();
    setShrinking((n) => n + 1);
    void shrink(element, layer, launcherBox.current, done, { together }).then(() => {
      returned.current = true;
      setShrinking((n) => n - 1);
    });
  };
  // Resizing a chat from its top or left edge, or the corner between: it stays in its corner by
  // the launcher and grows up and left. A pane that shrinks makes it smaller for as long as it
  // has to; the size chosen comes back with the room.
  // The chats are anchored to the launcher as the Bots panel is: over it, on its right edge. They
  // cover the page's input behind them until closed. A narrow pane's chat is in the rail's place.
  // As tall beside the open panel as over the launcher, so a chat only slides when the panel
  // opens or closes: a resize under a press on its header would move the button pressed.
  const chatPane = pane;
  const sizeOf = (key: string) => {
    const chosen = sized.get(key);
    return chosen && chatPane && !compact
      ? { width: chosen.width, height: Math.min(chosen.height, floatMaxHeight(chatPane.height)) }
      : undefined;
  };
  const sizeChat = (key: string, next: FloatSize | null) => {
    if (next) sizes.set(key, next);
    else sizes.delete(key);
    setSized(new Map(sizes));
  };
  const gesture = useRef<{
    key: string;
    edge: Edge;
    pointer: number;
    x: number;
    y: number;
    start: FloatSize;
    room: FloatSize;
    next: FloatSize | null;
  } | null>(null);
  const beginResize = (event: ReactPointerEvent<HTMLElement>, key: string, edge: Edge) => {
    if (compact || !pane || event.button !== 0 || !event.isPrimary) return;
    const element = chatRefs.current.get(key);
    if (!element) return;
    const rect = element.getBoundingClientRect();
    // As wide as the row beside the rail (the chats before it move left, and the row scrolls), as
    // tall as the pane under its header.
    const room = {
      width: layout.narrow ? floatRoom(rect, pane).width : rowWidth(pane.width, false),
      height: floatRoom(rect, pane).height,
    };
    // The axis not pulled keeps the size chosen, even while a small window shows less of it.
    const chosen = sized.get(key);
    const limit = {
      width: edge.includes("w") ? room.width : Infinity,
      height: edge.includes("n") ? room.height : Infinity,
    };
    gesture.current = {
      key,
      edge,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      // From the size it has, at no less than the minimum.
      start: clampSize(
        {
          width: edge.includes("w") || !chosen ? rect.width : chosen.width,
          height: edge.includes("n") || !chosen ? rect.height : chosen.height,
        },
        limit,
      ),
      room: limit,
      next: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    // No text selected on the way.
    event.preventDefault();
  };
  // While the pointer moves, the chat resizes on its own, with nothing else on the page drawn
  // again; the size is kept when the pointer lets go.
  const moveResize = (event: ReactPointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (!current || event.pointerId !== current.pointer) return;
    if (!event.buttons) return endResize();
    const next = resizeSize(
      current.start,
      current.edge,
      event.clientX - current.x,
      event.clientY - current.y,
      current.room,
    );
    current.next = next;
    const element = chatRefs.current.get(current.key);
    if (!element) return;
    // Its right edge stays where it is, as the row scrolls from its right end: it grows left under
    // the pointer, pushing the chats before it.
    element.setAttribute("data-sized", "");
    Object.assign(element.style, { width: `${next.width}px`, height: `${next.height}px` });
    // The row's chats are where the drag leaves them: nothing to move from when it ends.
    if (pane && rowRef.current && pastWas.current) {
      restRow(rowRef.current);
      pastWas.current = pastNow(pane, rowRef.current);
    }
  };
  const endResize = () => {
    const current = gesture.current;
    gesture.current = null;
    if (!current?.next) return;
    capture();
    sizeChat(current.key, current.next);
  };
  // Before anything that moves the row: the chats slide from where they are now.
  const capture = () => {
    if (compact) return;
    before.current = placesOf(chatRefs.current);
  };
  const railWas = useRef<number | null>(null);
  // The panel leaves its shell, content fading, for the next render to settle onto the rail.
  const closePanel = (panel: HTMLElement) => {
    const layer = dock.current;
    if (!layer) return;
    closing.current?.remove();
    closing.current = leave(panel, layer, { together: true });
    settling.current = true;
  };
  const shown = useRef<string[]>([]);
  const panelShown = useRef(false);
  // One surface turning into another in the same corner: the old one's content fades, and its
  // shell resizes into the new one.
  const handOver = (from: Element) => {
    if (dock.current && from instanceof HTMLElement) morphFrom.current = leave(from, dock.current);
  };
  // The rail's faces fade out where they are, centred, over the panel opening from its shape.
  const leaveRail = () => {
    if (!dock.current || !launcherRef.current) return null;
    const shell = leave(launcherRef.current, dock.current, { together: true });
    Object.assign(shell.style, { justifyContent: "", alignItems: "", overflow: "visible" });
    return shell;
  };
  // A press outside puts the panel away: it shrinks back into the rail and the chats beside it
  // stay as they are. In a narrow pane, where the panel stood in for the chat, it turns back into it.
  const dismiss = () => {
    opening.current = false;
    const panel = panelRef.current;
    if (!panel || compact) return setOpen(false);
    if (layout.narrow && windows.open.length) {
      handOver(panel);
      return setOpen(false);
    }
    if (layout.narrow) return shrinkInto(panel, () => setOpen(false));
    capture();
    // Back onto the rail, which is there under it at once, as the row's edge goes back right.
    closePanel(panel);
    setOpen(false);
  };
  const dismissOutside = useEffectEvent(dismiss);
  // The panel's X and Esc close the panel, back into the rail, and leave the chats beside it open.
  // In a narrow pane, where one surface shows at a time, they close everything, as there.
  const closeAll = () => {
    opening.current = false;
    if (!layout.narrow) return dismiss();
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
    // A press on a chat beside it waits for the release, and for the click that follows: the row
    // slides as the panel goes, which would take the button pressed from under the pointer.
    let pending: (() => void) | null = null;
    const down = (event: PointerEvent) => {
      const outside = dismissesDirectory({ type: "pointerdown", inside: inside.current });
      inside.current = false;
      if (!outside) return;
      const target = event.target;
      const onChat =
        target instanceof Node &&
        [...chatRefs.current.values()].some((chat) => chat.contains(target));
      if (!onChat) return dismissOutside();
      pending?.();
      const up = () => {
        pending?.();
        setTimeout(dismissOutside);
      };
      pending = () => {
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        pending = null;
      };
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    };
    document.addEventListener("pointerdown", down);
    return () => {
      document.removeEventListener("pointerdown", down);
      pending?.();
    };
  }, [open, compact]);
  // How far the row's chats are too wide for it. Read from the page, so a chat being resized counts
  // as it is drawn.
  const overNow = (pane: DOMRect) =>
    rowPast(
      [...chatRefs.current.values()]
        .filter((element) => element.isConnected && element.checkVisibility())
        .map((element) => element.offsetWidth),
      rowWidth(pane.width, open),
    );
  // How far they go past its left edge.
  const pastNow = (pane: DOMRect, row: HTMLElement) => {
    const { whole, push } = resting.current;
    // Whole, the row has its left margin too.
    const rest = overNow(pane) + (whole ? -railRight : push);
    return { rest, scroll: row.scrollLeft, pane: pane.width };
  };
  // Drawn straight on the page, as it depends on how wide the chats came out. One being resized
  // holds its right edge still, so nothing is pushed until the pointer lets go.
  const restRow = (row: HTMLElement) => {
    const [fade, chats] = [row.parentElement, row.firstElementChild];
    if (!fade || !(chats instanceof HTMLElement)) return;
    const last = resting.current;
    const next = pane && !layout.narrow ? rowRest(overNow(pane)) : { whole: false, push: 0 };
    if (gesture.current) next.push = last.push;
    const moves = !!pastWas.current;
    // The window changed size, and the row goes from one to the other: the chats slide there.
    if (moves && wasPanel.current === open && Math.abs(next.push - last.push) > rowFade / 2)
      before.current ??= placesOf(chatRefs.current);
    resting.current = next;
    chats.style.paddingRight = next.push ? `${next.push}px` : "";
    if (next.whole === last.whole) return;
    // Its left edge goes with the chats too, and with it the fade there.
    const from = getComputedStyle(fade).left;
    leftMove.current?.cancel();
    fade.style.left = next.whole ? "0px" : "";
    // Their shadow is left alone once they are there, not while one may still be at the edge.
    delete fade.dataset.whole;
    const there = () => {
      if (resting.current.whole) fade.dataset.whole = "";
    };
    if (!moves || !fade.animate || reducedMotion()) return there();
    const move = fade.animate(
      { left: [from, getComputedStyle(fade).left] },
      { duration: rowTime(), easing: primitive.motion.easing.move },
    );
    move.onfinish = there;
    leftMove.current = move;
  };
  // A swipe that stops with the oldest chat cut a few pixels goes on to the nearer of the two.
  const stopping = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(stopping.current), []);
  const stopRow = useEffectEvent(() => {
    const row = rowRef.current;
    if (!row || !pane || compact || layout.narrow || gesture.current) return;
    // Its page's chats still coming in.
    if (scrollTo.current !== null && shown.current.length < windows.open.length) return;
    const { rest, scroll } = pastNow(pane, row);
    const stop = rowStop(rest + scroll);
    if (rest <= 0 || stop === rest + scroll) return;
    scrollTo.current = null;
    row.scrollTo({ left: stop - rest, behavior: reducedMotion() ? "auto" : "smooth" });
  });
  const stopSoon = useEffectEvent(() => {
    clearTimeout(stopping.current);
    stopping.current = setTimeout(() => stopRow(), duration("base"));
  });
  // After each render: what has just appeared grows out of `morphFrom` and takes focus; the
  // launcher, back after a surface shrank into it, fades in and takes focus back. Read from the
  // page, since chats put away stay mounted (hidden) to keep their drafts.
  useLayoutEffect(() => {
    // Back to the row's right end, the newest chat beside the rail, before anything is measured;
    // or, coming back to a page, to where its row was.
    const row = rowRef.current;
    if (row) restRow(row);
    if (toEnd.current) scrollTo.current = null;
    if (row && toEnd.current) {
      row.scrollLeft = 0;
      pinned.current = { at: 0, until: after(rowTime() + duration("base")) };
    } else if (row && pane && scrollTo.current !== null) row.scrollLeft = scrollTo.current;
    toEnd.current = false;
    const appeared: HTMLElement[] = [];
    const panel = panelRef.current;
    if (panel && !panelShown.current) appeared.push(panel);
    panelShown.current = !!panel;
    const now = [...chatRefs.current]
      .filter(([, element]) => element.isConnected && element.checkVisibility())
      .map(([key]) => key);
    for (const key of now) {
      const element = chatRefs.current.get(key);
      if (!element || shown.current.includes(key)) continue;
      if (!restored.current.delete(key)) appeared.push(element);
      else skipEntrances(element);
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
    const wide = !compact && !layout.narrow;
    // The row's right edge goes with the panel: just left of it while it is open, of the rail
    // otherwise, moving with the panel's shape on the same timeline. The chats ride it, held at
    // the row's right end, without laying out again.
    const fade = row?.parentElement;
    const edge = wide && fade && wasPanel.current !== open && !!fade.animate && !reducedMotion();
    // From wherever the edge had got to, if the panel changed its mind on the way.
    const from = !edge
      ? 0
      : edgeMove.current?.playState === "running"
        ? parseFloat(getComputedStyle(fade).right)
        : rowRight(wasPanel.current);
    // Only a new move stops the last one: any other render leaves it running.
    if (edge) edgeMove.current?.cancel();
    wasPanel.current = open;
    // The chats already there slide to their new places, measured before the edge moves (it
    // starts back where it was, which the slide allows for), so they move from the frame the new
    // ones start in; the row's fades are read again once they have arrived.
    if (before.current)
      slide(
        [...chatRefs.current].filter(([, element]) => !appeared.includes(element)),
        before.current,
        () => row?.dispatchEvent(new Event("scroll")),
        edge ? rowRight(open) - from : 0,
      );
    before.current = null;
    if (edge)
      edgeMove.current = fade.animate(
        { right: [`${from}px`, `${rowRight(open)}px`] },
        { duration: rowTime(), easing: primitive.motion.easing.move },
      );
    const rail = launcherRef.current;
    const railBox = rail?.checkVisibility() ? boxOf(rail) : launcherBox.current;
    for (const element of appeared) {
      if (!layer) continue;
      if (wide && element !== panel) {
        // Beside the rail, a new chat opens at the row's right end, up and left out of its
        // corner, from the rail's height, as the chats before it slide left.
        unveil(element, { width: 0, height: railBox.height, radius: railBox.radius });
      } else if (wide && !reducedMotion()) {
        // The rail opens into the panel: the panel opens out of the rail's shape, its list fading
        // in as it does, while the rail's faces fade (or the panel's shell, caught closing, gives
        // way to it).
        const shell = source instanceof HTMLElement ? source : null;
        const box = shell ? boxOf(shell) : railBox;
        const caught = !!shell && shell === held.current;
        const content =
          caught && shell.firstElementChild
            ? Number(getComputedStyle(shell.firstElementChild).opacity)
            : 0;
        const surface = caught ? Number(getComputedStyle(shell).opacity) : 1;
        held.current = null;
        if (caught) shell.remove();
        else if (shell) dissolve(shell);
        unveil(element, box, content, surface);
      } else
        grow(
          element,
          layer,
          source instanceof HTMLElement ? (element === heir ? source : null) : source,
          { together: wide },
        );
    }
    // The panel's shell, closing, lands on the rail as it now is.
    const closingShell = closing.current;
    const back = launcherRef.current;
    if (settling.current && closingShell) {
      settling.current = false;
      if (back?.checkVisibility()) settle(closingShell, boxOf(back));
      else dissolve(closingShell);
      closingShell.getAnimations()[0]?.finished.then(
        () => {
          if (closing.current === closingShell) closing.current = null;
        },
        () => undefined,
      );
    }
    // A face back in the rail, or gone from it, shows as the rail's top edge moving.
    const railShown = !!rail?.checkVisibility();
    railWas.current =
      wide && rail && railShown ? reveal(rail, returned.current ? null : railWas.current) : null;
    // The chats sit over the rail, however many faces tall it is now: the height it is going to,
    // not the one it shows on the way. They slide to it from where they are.
    const tall = railWas.current === null ? railHeight : Math.round(railWas.current);
    if (tall !== railHeight) {
      before.current = placesOf(chatRefs.current);
      setRailHeight(tall);
    }
    // The chat that collapsed, among the row put back with it, takes focus, scrolled into view.
    const collapsed =
      focusChat.current && pane && now.includes(focusChat.current)
        ? chatRefs.current.get(focusChat.current)
        : undefined;
    if (collapsed) focusChat.current = null;
    if (collapsed && row) {
      const [inner, outer] = [collapsed.getBoundingClientRect(), row.getBoundingClientRect()];
      if (inner.left < outer.left) row.scrollLeft -= outer.left - inner.left;
      else if (inner.right > outer.right) row.scrollLeft += inner.right - outer.right;
      scrollTo.current = row.scrollLeft;
    }
    for (const element of collapsed ? [collapsed] : appeared) {
      if (!ours || (panel && element !== panel)) continue;
      requestAnimationFrame(() => {
        if (element.contains(document.activeElement)) return;
        const field = element.querySelector<HTMLElement>(
          'input[type="search"], textarea, [contenteditable="true"]',
        );
        (field ?? element).focus({ preventScroll: true });
      });
    }
    // What covers the chats past the row's left edge moves with them; as the pane changes size, it
    // is just there.
    if (wide && fade && row && pane) {
      const past = pastNow(pane, row);
      const was = pastWas.current;
      pastWas.current = past;
      if (was?.pane === past.pane && was.rest + was.scroll !== past.rest + past.scroll)
        moveCover(fade, was.rest + was.scroll, past.rest + past.scroll, rowFade);
      // A pane that changed size may leave a row scrolled to its other end cut there.
      if (was?.pane !== past.pane) stopSoon();
    } else pastWas.current = null;
    // A box or shell is for the render right after it was set, never a later one.
    if (source instanceof HTMLElement && !heir && !(wide && !reducedMotion())) dissolve(source);
    morphFrom.current = null;
    const launcher = launcherRef.current;
    if (launcher && returned.current) {
      returned.current = false;
      arrive(launcher);
      const focused = document.activeElement;
      if (!focused || focused === document.body) launcher.focus({ preventScroll: true });
    }
  });
  // Another page's dock takes this one's place: its faces go over to it.
  useLayoutEffect(() => {
    const clear = showLooks(dock.current);
    const keep = () => keepLooks(dock.current);
    return () => {
      clear();
      keep();
    };
  }, []);
  // The row's place is kept with its page, but not where the browser puts it while it is put back.
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const keep = () => {
      const { at, until } = pinned.current;
      if (performance.now() < until && Math.abs(row.scrollLeft - at) > 0.5) {
        row.scrollLeft = at;
        return;
      }
      if (pastWas.current) pastWas.current.scroll = row.scrollLeft;
      const page = pages.get(props.page);
      if (page && scrollTo.current === null) page.scroll = row.scrollLeft;
      stopSoon();
    };
    const taken = () => {
      scrollTo.current = null;
      pinned.current.until = 0;
    };
    const events = ["wheel", "pointerdown", "keydown"] as const;
    row.addEventListener("scroll", keep, { passive: true });
    for (const event of events) row.addEventListener(event, taken, { passive: true });
    return () => {
      row.removeEventListener("scroll", keep);
      for (const event of events) row.removeEventListener(event, taken);
    };
  }, [pages, props.page, available, compact]);
  // The gap between two chats is the row's for a sideways swipe, though a press there still goes to
  // the page behind. Listened for only while the pointer is over one, as a listener that may stop
  // the page scrolling holds up every scroll. A swipe is the row's, or not, from where it began.
  const several = windows.open.length > 1 && !compact;
  useEffect(() => {
    const row = rowRef.current;
    if (!row || !several) return;
    let on = false;
    let last = 0;
    let ours = false;
    const over = (point: { clientX: number; clientY: number }) =>
      inGap(
        { x: point.clientX, y: point.clientY },
        [...placesOf(chatRefs.current).values()].filter((box) => {
          const edge = row.getBoundingClientRect();
          return box.right > edge.left && box.left < edge.right;
        }),
      );
    const wheel = (event: WheelEvent) => {
      const by = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      if (event.timeStamp - last > 200)
        ours =
          Math.abs(by) > (event.shiftKey ? 0 : Math.abs(event.deltaY)) &&
          over(event) &&
          !!(event.target as Element).closest("[data-content-panel]");
      last = event.timeStamp;
      if (!ours) return;
      event.preventDefault();
      scrollTo.current = null;
      pinned.current.until = 0;
      row.scrollLeft += by * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1);
    };
    const listen = (next: boolean) => {
      if (next === on) return;
      on = next;
      if (on) window.addEventListener("wheel", wheel, { capture: true, passive: false });
      else window.removeEventListener("wheel", wheel, { capture: true });
    };
    const point = (event: PointerEvent) => listen(event.pointerType === "mouse" && over(event));
    window.addEventListener("pointermove", point, { passive: true });
    return () => {
      listen(false);
      window.removeEventListener("pointermove", point);
    };
  }, [several]);
  // Once the panel has opened (not while it does), the chats it lists render out of sight.
  // Not a bot whose chat opens full page, nor the one this page already is.
  const listed =
    open && !compact && !layout.narrow
      ? entries
          .filter((entry) => !entry.indexed && !(props.onTeams && entry.draft?.room === place.room))
          .map((entry) => entry.key)
      : [];
  const listedKey = JSON.stringify(listed);
  useEffect(() => {
    const keys = JSON.parse(listedKey) as string[];
    if (!keys.length) return;
    const later = setTimeout(
      () => setWarm((prev) => [...prev, ...keys.filter((key) => !prev.includes(key))]),
      rowTime(),
    );
    return () => clearTimeout(later);
  }, [listedKey]);
  // Closing removes whatever had focus in the directory; hand it back to the launcher unless the
  // press that closed it put focus somewhere else, such as the composer.
  const wasOpen = useRef(false);
  useEffect(() => {
    const active = document.activeElement;
    if (wasOpen.current && !open && (!active || active === document.body))
      launcherRef.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  // The launcher's offer stays while it is making its bot, though the bot is in the list by then.
  const [offerHeld, setOfferHeld] = useState(false);
  // The bot the offer made opens its chat once it is in the list, as a press on its row would.
  const [offered, setOffered] = useState<string | null>(null);
  const offeredKey = offered
    ? entries.find((entry) => entry.key.includes(offered))?.key
    : undefined;
  const openOffered = useEffectEvent((key: string) => {
    setOffered(null);
    toEnd.current = true;
    setWindows((prev) => changeWindow(prev, key, "open", layout.capacity));
  });
  useEffect(() => {
    if (!offeredKey) return;
    const timer = setTimeout(() => openOffered(offeredKey));
    return () => clearTimeout(timer);
  }, [offeredKey]);
  if (!available) return props.places?.(null, false) ?? null;
  const lookup = (keys: string[]) =>
    keys.flatMap((key) => entries.find((e) => e.key === key) ?? []);
  const active = lookup(windows.open);
  const minimized = lookup(windows.minimized);
  const warmed = lookup(
    warm.filter((key) => !windows.open.includes(key) && !windows.minimized.includes(key)),
  );
  // Every open chat stays on screen beside the rail, the panel open or not. A narrow pane has room
  // for one surface at a time: the panel puts the chat away for as long as it is open, leaving its
  // draft and scroll intact, and the chat takes the rail's place.
  const visible = layout.narrow && open ? [] : active;
  const showRail = !layout.narrow || open || !visible.length;
  // The bot whose full chat this page is (on Teams) is not in the launcher or the panel as well;
  // when it is the only bot, the launcher waits until the person leaves its chat. A channel, or
  // messages with a person, is a room too, but a page like any other: chats float over it.
  const rooms = (place.solo ? soloData : data).data?.rooms;
  const botPage =
    place.section === "agent-bot" ||
    (place.section === "room" &&
      !!rooms?.some((r) => r.id === place.room && r.kind === "dm" && r.bots.length === 1));
  const fullChat = props.onTeams && botPage ? place.room : undefined;
  // Nor is a bot whose floating chat is open: the rail and the panel are the bots not on screen.
  const stacked = entries.filter(
    (entry) =>
      !(fullChat && entry.draft?.room === fullChat) &&
      (compact || !windows.open.includes(entry.key)),
  );
  // Even on the only bot's full page, the default launcher still offers New bot.
  const onlyOnPage =
    !canCreatePersonal &&
    !canCreateTeam &&
    !!fullChat &&
    !!entries.length &&
    entries.every((entry) => entry.draft?.room === fullChat);
  // Beside chats the rail is always there (under the panel's shell as it closes, and pressable);
  // in a narrow pane it waits for whatever shrinks into it.
  const showLauncher = !open && !onlyOnPage && (!layout.narrow || (!visible.length && !shrinking));
  const stack = clusterFaces(stacked, clusterLimitFor(compact, row));
  const faces = props.single ? [] : stack;
  // The dot is about the first bot in the list needing the person whose chat is not on screen:
  // on the launcher that is its front face (the list puts attention first, and no chat is on
  // screen with it); on a chat's back arrow it is another bot.
  const overflow = stacked.find(
    (entry) => (entry.needsYou || entry.unread) && !visible.includes(entry),
  );
  const more = stacked.length - stack.length;
  const pill = !props.single && (stack.length > 1 || more > 0);
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1);
  const scopeOf = (entry: BotEntry) => (counts.get(entry.name) === 1 ? "" : entry.scope);
  const nameOf = (entry: BotEntry) =>
    scopeOf(entry) ? `${entry.name} (${entry.scope})` : entry.name;
  // Names the faces, then how many more: "Bots: pm, engineer and 3 more".
  const named = stack.map(nameOf);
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
    if (from && !compact) {
      // The rail becomes the panel: its faces fade as its shape opens out, while the row slides
      // left to the panel's edge. In a narrow pane it opens out of the launcher's shape, or out of
      // the chat that asked for it.
      const shell = closing.current;
      if (from === launcherRef.current && shell?.isConnected && !layout.narrow) {
        // Caught closing: the panel opens again from where its shell had got to.
        // The rail that showed through it fades as when it opens.
        const rail = leaveRail();
        if (rail) dissolve(rail);
        hold(shell);
        closing.current = null;
        held.current = shell;
        morphFrom.current = shell;
      } else if (from === launcherRef.current && (layout.narrow || reducedMotion()))
        morphFrom.current = boxOf(from);
      else if (from === launcherRef.current) morphFrom.current = leaveRail();
      else handOver(from);
    }
    capture();
    toEnd.current = true;
    setOpen(true);
  };
  const close = () => {
    opening.current = false;
    if (open) capture();
    setOpen(false);
  };
  // A chat goes only by its own X, and its bot is back in the rail. It stays mounted, hidden, so
  // its draft and scroll are there next time. In a narrow pane it shrinks into the launcher.
  const hideChat = (entry: BotEntry) => {
    const change = () =>
      setWindows((prev) => changeWindow(prev, entry.key, "minimize", layout.capacity));
    const element = chatRefs.current.get(entry.key);
    // Inside the row's fade, so the row's edges clip and fade its shell as they do the chat.
    const layer = rowRef.current?.parentElement ?? dock.current;
    // It narrows away toward the rail as the chats before it slide right into its room.
    if (!layout.narrow && element && layer) {
      capture();
      // Focus goes to the rail, where its bot is back, before the chat it was in goes: left in a
      // hidden chat, React would put it back there and scroll the row to where it read it.
      if (element.contains(document.activeElement))
        launcherRef.current?.focus({ preventScroll: true });
      return shrinkAway(element, layer, change);
    }
    if (open || !element || visible.length !== 1 || visible[0] !== entry) return change();
    shrinkInto(element, change);
  };
  const openChat = async (entry: BotEntry) => {
    opening.current = true;
    setBusy(true);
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
      const fit = dockLayout(width);
      // The panel goes back into the rail as the chat grows out beside it. In a narrow pane the
      // panel turns into the chat in its place.
      const panel = panelRef.current;
      const launcher = launcherRef.current;
      if (fit.narrow) {
        if (panel) handOver(panel);
        else if (launcher) morphFrom.current = boxOf(launcher);
      } else {
        // The panel goes back onto the rail as the chat grows out beside it at the row's edge, which
        // moves back right with it, and the chats before it slide left: one movement.
        capture();
        if (panel) closePanel(panel);
      }
      toEnd.current = true;
      setWindows((prev) => changeWindow(prev, entry.key, "open", fit.capacity));
      setOpen(false);
    } catch (err) {
      if (!opening.current) return;
      setOpen(true);
      fail(describeAuthError(err));
    } finally {
      opening.current = false;
      setBusy(false);
    }
  };
  // Until the person has a bot, the launcher says what it is for and opens Add a bot; it lists
  // nothing yet. Not before their bots have loaded, so it never says so and then takes it back.
  const settled = (resource: { data: unknown; error: unknown }) =>
    !!resource.data || !!resource.error;
  const loaded =
    !user ||
    (settled(state.home) && (!solo || settled(soloData)) && (!activeTeam || settled(data)));
  const firstBot = !compact && canCreate && loaded && !entries.length;
  // Reading width plus two of the labelled launcher's gutters (768 + 2 × 144): the composer keeps
  // the foot of the page, so below that the label goes rather than the composer rising over it.
  const labelled = firstBot && (panelWidth || Infinity) >= 1056;
  // The project chat on screen: what the launcher's offer is about.
  const selection = props.onChat ? props.workspace?.selection : undefined;
  const chatProject = props.workspace?.projects.find((p) => p.id === selection?.projectId);
  const chatSessions = chatProject?.tabs
    .find((tab) => tab.id === selection?.tabId)
    ?.nodes.flatMap((node) => (node.kind === "pane" && node.sessionId ? [node.sessionId] : []));
  // A tab split into several chats has no one chat to follow up on, so it offers nothing.
  const chatAgent =
    chatSessions?.length === 1
      ? agents.find(
          (agent) => agent.id === chatSessions[0] && agent.status === "done" && !agent.personalBot,
        )
      : undefined;
  const offer = !compact &&
    canCreatePersonal &&
    loaded &&
    !open &&
    (offerHeld || (!entries.length && !!chatAgent)) && (
      <BotOfferBubble
        personal={props}
        connection={local.connection}
        agent={chatAgent}
        project={chatProject?.name ?? ""}
        user={user}
        taken={entries.map((entry) => entry.name)}
        onHold={setOfferHeld}
        onCreated={setOffered}
      />
    );
  // Keep the underlying page mounted so Cancel preserves its thread, scroll and draft.
  const createBot = () => {
    dismiss();
    setCreating(true);
  };
  // With no bot yet, the panel's middle offers the first one, so its header does not as well.
  const create = canCreate && !!entries.length && <NewBot busy={busy} onCreate={createBot} />;
  const creator = creating && (
    <ConversationDialog
      mode="bot"
      {...(canCreatePersonal ? { personalBot: props } : {})}
      onClose={() => setCreating(false)}
    />
  );
  // The panel lists what the stack stands for: its faces and "+N", never the bot already full size.
  const directory = (
    <BotDirectory
      entries={stacked}
      total={entries.length}
      busy={busy}
      error={error}
      openChat={(entry) => void openChat(entry)}
      scopeOf={scopeOf}
      onCreate={canCreate ? createBot : undefined}
      connects={connects}
    />
  );
  const launcher = (
    <button
      ref={launcherRef}
      type="button"
      data-bot-launcher=""
      onPointerDown={() => {
        inside.current = true;
      }}
      // A mouse arriving over the stack makes each face play its expression once.
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setGlance((count) => count + 1);
      }}
      // A circle for one bot or none; with several, on the phone a pill of the same height that grows
      // sideways, on the desktop a rail of the same width that grows upward from the corner.
      className={cn(
        props.places
          ? // The pill is the surface, and marks the place on screen itself.
            "mobile-place relative"
          : compact
            ? // The sheet is the surface there: the launcher fades out under it and back after.
              cn(
                "mobile-glass mobile-tap-target pointer-events-auto relative flex h-(--ds-size-control-xl) shrink-0 items-center justify-center rounded-ds-pill text-fg-primary transition-opacity duration-(--ds-motion-duration-slow) ease-ds-out outline-none [--glass-cover:var(--ds-surface)] hover:bg-fill-hover hover:[--glass-cover:color-mix(in_srgb,var(--foreground)_6%,var(--ds-surface))] focus-visible:ring-1 focus-visible:ring-focus active:[--glass-cover:color-mix(in_srgb,var(--foreground)_6%,var(--ds-surface))] motion-reduce:duration-(--ds-motion-duration-fast)",
                open && "opacity-0 duration-(--ds-motion-duration-slow-out) ease-ds-in",
              )
            : launcherClass,
        props.places
          ? ""
          : firstBot
            ? // In a page too narrow to give the label a gutter beside the composer, the circle it was.
              labelled
              ? "w-auto gap-ds-2 pr-ds-4 pl-ds-2 text-ui font-medium"
              : "w-(--ds-size-touch)"
            : pill
              ? compact
                ? "w-auto gap-ds-1 px-ds-2"
                : // A rail: as narrow as the circle, as tall as its faces.
                  "h-auto w-(--ds-size-touch) py-ds-2"
              : compact
                ? "w-(--ds-size-control-xl)"
                : "w-(--ds-size-touch)",
      )}
      aria-label={firstBot ? "New bot" : launcherLabel}
      aria-description={attention || undefined}
      title={firstBot ? undefined : "Bots"}
      disabled={busy}
      // On desktop the launcher is gone while what it opens is there; the phone's stays under its
      // sheet.
      aria-expanded={compact ? open : undefined}
      onClick={(event) =>
        firstBot ? createBot() : open ? dismiss() : openList(event.currentTarget)
      }
    >
      {faces.length ? (
        <BotCluster faces={faces} more={more} glance={glance} compact={compact} />
      ) : (
        // Keep the default face independent of the lazy 3D renderer and the user's bot roster.
        <img
          data-bot-launcher-mark=""
          src={botLauncher}
          width={28}
          height={28}
          alt=""
          draggable={false}
        />
      )}
      {labelled && "New bot"}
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
        {props.places ? props.places(launcher, false) : !onlyOnPage && launcher}
        {creator}
        <Dialog open={open} onOpenChange={close}>
          <DialogContent
            size="fullscreen"
            showCloseButton={false}
            aria-describedby={undefined}
            className="bg-surface pt-[var(--mobile-safe-top)] pr-[var(--mobile-safe-right)] pb-[var(--mobile-safe-bottom)] pl-[var(--mobile-safe-left)]"
            // Among places the sheet's own pill takes the focus the launcher under it had, so the
            // keyboard stays in the sheet instead of walking the page it covers.
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              placeRef.current?.focus();
            }}
          >
            <div className="mobile-bots-head flex min-h-ds-header shrink-0 items-center gap-ds-2 px-ds-3">
              <DialogTitle className="min-w-0 flex-1 truncate">Bots</DialogTitle>
              {create}
              <Button variant="ghost" size="icon-xl" aria-label="Close bot chats" onClick={close}>
                <X />
              </Button>
            </div>
            {directory}
            {props.places?.(
              <button ref={placeRef} type="button" className="mobile-place" aria-label="Bots">
                <img src={botLauncher} width={28} height={28} alt="" draggable={false} />
              </button>,
              true,
            )}
          </DialogContent>
        </Dialog>
      </aside>
    );
  const paneClass =
    "pointer-events-auto flex max-h-[min(720px,90dvh)] min-h-0 max-w-full flex-col overflow-hidden rounded-t-ds-lg border border-b-0 border-border-default bg-surface shadow-(--ds-shadow-floating) outline-none";
  // The dock covers the pane under its header without taking a press: the rail or the panel in the
  // bottom-right corner, over everything, and the row of chats on the bottom edge beside it, just
  // left of the rail (or of the panel, while it is open). In a narrow pane the chat takes the rail's place.
  return (
    <aside
      ref={dock}
      data-bot-dock="float"
      className="pointer-events-none absolute inset-x-0 top-(--ds-layout-header) bottom-0 z-20"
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
      {creator}
      {/* Its right end is a hard edge; past its left one it scrolls (a swipe, shift and the wheel,
          or focus moving into a chat), by exactly the chats, with no bounce past either end. At an
          edge where chats go on past it, they dissolve into the page, which does not show through
          them there (over the row's full height, its tallest chat's). */}
      <EdgeFade
        scroller={rowRef}
        axis="x"
        size="large"
        cover
        // What is on its way out of the row (a chat closing) stops at its edges too.
        className="absolute bottom-0 left-ds-4 max-h-full overflow-x-clip"
        // The cover stays off the room under a chat in the rail's place, for its shadow; chats on
        // the bottom edge have none.
        style={
          {
            right: layout.narrow ? railRight : rowRight(open),
            "--edge-cover-end": layout.narrow ? primitive.space[4] : "0px",
          } as CSSProperties
        }
      >
        <div
          ref={rowRef}
          data-bot-row=""
          dir="rtl"
          className={cn(
            "flex max-h-full min-w-0 flex-1 items-end overflow-x-auto overflow-y-hidden overscroll-x-contain",
            HIDE_NATIVE_SCROLLBAR,
          )}
        >
          {/* Against the right end while they fit; oldest on the left, the newest beside the rail. */}
          <div dir="ltr" className="flex shrink-0 items-end gap-ds-3">
            {[...active, ...minimized, ...warmed].map((current) => (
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
                    if (layout.narrow && !open && e.key === "Escape" && !e.defaultPrevented) {
                      e.stopPropagation();
                      hideChat(current);
                    }
                  }}
                  // Floats like the bot list, its corners and gap matching the launcher's, two thirds of
                  // the reading width: room to read a reply as in a full chat. Never over the page header.
                  // Resized, it keeps the person's size in its corner, as much of it as the pane has
                  // room for (narrower, the dock's row shrinks it, down to the minimum).
                  data-sized={sizeOf(current.key) ? "" : undefined}
                  style={sizeStyle(sizeOf(current.key), chatPane, layout.narrow)}
                  className={cn(
                    paneClass,
                    // Narrow, it is in the rail's place, off the foot as the rail is.
                    "relative h-[min(720px,90dvh)] w-[calc(var(--ds-layout-reading)*2/3)] shrink-0",
                    layout.narrow && "mb-ds-4 rounded-b-ds-lg border-b",
                  )}
                >
                  {/* Pointer only: the chat works the same at its own size. */}
                  {!compact &&
                    resizeEdges.map(([edge, place]) => (
                      <div
                        key={edge}
                        aria-hidden="true"
                        data-resize={edge}
                        className={cn("absolute z-10 touch-none select-none", place)}
                        onPointerDown={(event) => beginResize(event, current.key, edge)}
                        onPointerMove={moveResize}
                        onPointerUp={endResize}
                        onPointerCancel={endResize}
                        onLostPointerCapture={endResize}
                      />
                    ))}
                  {/* A double-click on the header (not its buttons) puts the chat back to its own size. */}
                  <div
                    data-chat-header=""
                    className="flex h-ds-header shrink-0 items-center gap-ds-1 px-ds-2 text-ui"
                    onDoubleClick={(event) => {
                      const target = event.target as Element;
                      // Not the dialogs its buttons open, whose events reach it through React.
                      if (!event.currentTarget.contains(target)) return;
                      if (target.closest("button, a, input, textarea, [contenteditable]")) return;
                      capture();
                      sizeChat(current.key, null);
                    }}
                  >
                    {!showRail && (
                      // A narrow pane's chat stands in for the rail, so it has the way back to every
                      // bot, with the rail's dot: another bot needing the person still shows there.
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="All bots"
                        aria-description={attention || undefined}
                        className="relative"
                        onClick={() => openList(chatRefs.current.get(current.key))}
                      >
                        <ChevronLeft />
                        {overflow && (
                          <BotDot needsYou={overflow.needsYou} place="top-0.5 right-0.5" />
                        )}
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
                        // The row stays as it is, for Collapse to put back.
                        if (room && !current.away)
                          rememberWayBack(
                            room,
                            props.returnHere ??
                              (() =>
                                (place.solo ? goSolo : go)(place.section, place.room, place.item)),
                            { open: windows.open, minimized: windows.minimized, chat: current.key },
                          );
                        current.expand();
                      }}
                    />
                    {/* One way to put the chat away: it keeps its draft and scroll for next time. */}
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Close bot chats"
                      title="Hide chat and reopen it from Bots"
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
            ))}
          </div>
        </div>
      </EdgeFade>
      {showRail && (
        <div className="absolute inset-y-0 right-ds-4 left-ds-4 flex min-w-0 flex-col items-end justify-end pt-ds-4 pb-ds-4">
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
          {/* Kept while it is hidden (under the panel), so its faces are drawn when it is back. */}
          {/* Before the launcher, so the keyboard reaches its button first. */}
          {showLauncher && offer}
          {!onlyOnPage && <div className={showLauncher ? "contents" : "hidden"}>{launcher}</div>}
        </div>
      )}
    </aside>
  );
}

// One face fills the circle. Several, up to three (two on a narrow phone), in the Bots panel's
// order, overlap a third, each on a solid circle that reads apart from the launcher in both themes
// (sunken on the desktop's glass, raised on the phone's darker one), the face about three quarters
// of it, each circle over the one before it: on the phone in a row, left to right; on the desktop
// in the rail, top to bottom. The bots past them are one more such circle at the end, "+N",
// neutral (attention is only ever the dot). Each circle has a 2px border, in the pill's own colour
// on the side that lies over the one before it and clear all round else, so the ring shows only
// where two meet and the pill's glass is untouched beside them. (A circle's quarter is just what the
// overlap takes.) The negative margin keeps every size and place the circle's own, and it is
// positioned so each stays over the one before it while they move. Hover moves nothing: the pill
// takes the hover fill and each face plays its expression once (BotAvatar's glance).
const stackCircle =
  "relative box-content flex size-(--ds-size-control) shrink-0 items-center justify-center rounded-full border-2 border-transparent bg-clip-padding -m-[2px]";
const rowCircle = "not-first:-ml-[calc(var(--ds-space-2)+2px)] not-first:border-l-(--glass-cover)";
// The rail's circles also hold the gap the next one leaves in them, out of sight: while a new face
// fades in over one that is moving, the gap goes with it (`moveFaces`).
const railCircle =
  "overflow-hidden not-first:-mt-[calc(var(--ds-space-2)+2px)] not-first:border-t-(--glass-cover) not-last:after:absolute not-last:after:-inset-x-[2px] not-last:after:top-[calc(var(--ds-size-control)-var(--ds-space-2)-2px)] not-last:after:h-[calc(var(--ds-size-control)+4px)] not-last:after:rounded-full not-last:after:bg-(--glass-cover) not-last:after:opacity-0 not-last:after:content-['']";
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
  const circle = cn(
    stackCircle,
    compact ? cn(rowCircle, "bg-surface-raised") : cn(railCircle, "bg-surface-sunken"),
  );
  const list = useRef<HTMLSpanElement>(null);
  const places = useRef<FacePlaces | null>(null);
  useLayoutEffect(() => {
    if (!compact && list.current) places.current = moveFaces(list.current, places.current);
  });
  return (
    <span
      ref={list}
      aria-hidden="true"
      className={cn("pointer-events-none flex items-center", !compact && "flex-col")}
    >
      {one
        ? faces.map((entry) => (
            <span key={entry.key} data-face={entry.key} className="flex">
              {entry.face(28, glance)}
            </span>
          ))
        : faces.map((entry) => (
            <span key={entry.key} data-face={entry.key} className={circle}>
              {entry.face(STACK_FACE, glance)}
            </span>
          ))}
      {!one && more > 0 && (
        // Drawn, not text: the label says how many more there are.
        <span
          data-face="+"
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
