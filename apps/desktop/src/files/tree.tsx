import { WindowControls } from "@/window/controls";
import { cn } from "cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { useWindowChrome } from "@/window/context";
import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import {
  ChevronsDownUp,
  Eye,
  EyeOff,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  LocateFixed,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { FILE_SEARCH_CAPABILITY, type FileEntry, type WorkspaceProject } from "@concors/protocol";
import { chatToInsertInto } from "@/agents/chat-insert";
import { CompactLayoutContext } from "@/components/compact-layout";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";
import { PLATFORM } from "@/lib/platform";
import { BoundShortcutKeys } from "@/shortcuts/shortcut-keys";
import { canSaveFiles } from "@/tauri";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { carriesFiles } from "@/window/file-drops";
import { knownWorkspace, useFiles } from "./context";
import { carriesProjectFiles, DRAGGED_FILES, droppedFiles } from "./dropped-files";
import { FileMenu } from "./file-menu";
import { menuIcons, type FileMenuItem } from "./file-menu-items";
import { FoundFiles, SearchSummary } from "./find-results";
import { useFindList } from "./use-find-list";
import {
  ancestorsOf,
  baseName,
  checkNewEntry,
  isHiddenPath,
  isWithin,
  joinPath,
  parentOf,
  topmost,
} from "./paths";
import {
  isOpenable,
  MAX_PINNED,
  ROW_HEIGHT,
  TreeContext,
  type Naming,
  type TreeState,
} from "./tree-context";
import { TreeDirectory } from "./tree-directory";
import { FilesSwitch, FolderCrumbs, ToolButton } from "./panel-parts";
import { PanelBar } from "./panel-bar";
import { TreeRow } from "./tree-row";
import { useChanges } from "./use-changes";
import { useFolderPeek } from "./use-directory";
import { useFileActions } from "./use-file-actions";
import { useFileSearch } from "./use-file-search";

const MAC = PLATFORM === "macos";
const KEYS = MAC
  ? { copy: "⌥⌘C", rename: "F2", remove: "⌘⌫", enter: "⌘↓" }
  : { copy: "Ctrl+Alt+C", rename: "F2", remove: "Del", enter: "Ctrl+↓" };
/** How long a drag rests on a closed folder before it opens. */
const SPRING_MS = 600;
const TYPE_AHEAD_MS = 600;
const HIDDEN_KEY = "concors.files.show-hidden";

interface Row {
  element: HTMLElement;
  path: string;
  head: string;
  kind: FileEntry["kind"] | "deleted";
  depth: number;
}
function rowAt(target: EventTarget | null): Row | null {
  const element =
    target instanceof Element ? target.closest<HTMLElement>("[role=treeitem][data-path]") : null;
  return element && toRow(element);
}
function toRow(element: HTMLElement): Row {
  const { path = "", head = "", kind, depth } = element.dataset;
  return { element, path, head, kind: kind as Row["kind"], depth: Number(depth) };
}

export function FileTree({
  project,
  scope,
  open,
  onClose,
}: {
  project: WorkspaceProject;
  scope: string;
  open: boolean;
  onClose(): void;
}) {
  const compact = useContext(CompactLayoutContext);
  const files = useFiles();
  const windowChrome = useWindowChrome();
  const connection = useContext(TerminalConnectionContext);
  const store = files.tree(scope, project.directory);
  const root = useSyncExternalStore(store.subscribe, () => store.root);
  const dropsInRoot = useSyncExternalStore(store.subscribe, () => store.drop === store.root);
  const peek = useFolderPeek(project);
  const [generation, setGeneration] = useState(0);
  const refresh = () => {
    const workspace = knownWorkspace(connection);
    if (workspace)
      files.directories.invalidate({
        machineId: workspace.machineId,
        epoch: workspace.epoch,
        projectId: project.id,
        directory: project.directory,
      });
    setGeneration((value) => value + 1);
  };
  const actions = useFileActions(project, scope, store, refresh);
  const changes = useChanges(project, open, generation, refresh);
  const [showChanged, setShowChanged] = useState(false);
  const changedView = showChanged && changes.repository !== false;
  const [query, setQuery] = useState("");
  const [finding, setFinding] = useState(false);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [showHidden, setShowHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDDEN_KEY) === "true";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(HIDDEN_KEY, String(showHidden));
    } catch {
      /* Keep the current preference when storage is unavailable. */
    }
  }, [showHidden]);
  const searchable =
    connection?.state.status !== "ready" ||
    !!connection.state.daemon.capabilities?.includes(FILE_SEARCH_CAPABILITY);
  const search = useFileSearch(project, root, query, showHidden, generation);
  const active = files.files.find((file) => file.id === files.active[scope]);
  const activePath = active?.directory === project.directory ? active.path : null;

  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  const focusField = () => field.current?.focus({ preventScroll: true });
  useEffect(() => {
    if (open && !compact) focusField();
  }, [open, compact]);
  const { finding: asked, found: answered } = files.sidebar;
  const startFinding = useEffectEvent(() => {
    answered();
    setFinding(true);
    focusField();
    field.current?.select();
  });
  useEffect(() => {
    // Asked for outside this panel, by a shortcut, so there is no handler here to do it in.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open && asked) startFinding();
  }, [open, asked]);

  // Rows, in the order they are shown. The page is the one place that order is written down.
  const rows = useCallback(
    () =>
      Array.from(
        tree.current?.querySelectorAll<HTMLElement>("[role=treeitem][data-path]") ?? [],
      ).map(toRow),
    [],
  );
  const rowFor = (path: string) =>
    rows().find((row) => isWithin(row.head, path) && isWithin(path, row.path));
  /** Scrolls only when the row is out of view, counting the folders pinned above it. */
  const show = useCallback(
    (row: Row) => {
      const view = tree.current;
      const item = row.element.parentElement;
      if (!view || !item) return;
      const top = item.getBoundingClientRect().top - view.getBoundingClientRect().top;
      const pinned = compact ? 0 : Math.min(row.depth, MAX_PINNED) * ROW_HEIGHT;
      const bottom = top + row.element.offsetHeight;
      if (top < pinned) view.scrollTop += top - pinned;
      else if (bottom > view.clientHeight) view.scrollTop += bottom - view.clientHeight;
    },
    [compact],
  );
  const focusRow = (row: Row) => {
    row.element.focus({ preventScroll: true });
    show(row);
  };
  // A compact folder can already say "apps/web" while its children are in
  // flight. Preserve a second Right until they arrive or the user moves on.
  const pendingChild = useRef<{ parent: HTMLElement; extend: boolean } | null>(null);
  // Stable, because every folder calls it when its rows change.
  const settle = useCallback(() => {
    const pending = pendingChild.current;
    if (pending) {
      const { parent, extend } = pending;
      const group = parent.nextElementSibling;
      if (document.activeElement !== parent || !group) pendingChild.current = null;
      else if (group.getAttribute("aria-busy") !== "true") {
        pendingChild.current = null;
        const first = group.querySelector<HTMLElement>("[role=treeitem][data-path]");
        if (first) {
          const child = toRow(first);
          if (extend)
            store.selectTo(
              child.path,
              rows().map((row) => row.path),
            );
          else store.select(child.path);
          first.focus({ preventScroll: true });
          show(child);
        }
      }
    }
    for (const wanted of ["focus", "reveal"] as const) {
      const path = store[wanted];
      if (path === null) continue;
      const element = Array.from(
        tree.current?.querySelectorAll<HTMLElement>("[role=treeitem][data-path]") ?? [],
      ).find((item) => item.dataset.path === path);
      if (!element) continue;
      store.want(wanted, null);
      if (wanted === "focus") {
        store.select(path);
        element.focus({ preventScroll: true });
      }
      show(toRow(element));
    }
  }, [store, show, rows]);
  useEffect(() => {
    if (tree.current) tree.current.scrollTop = store.scrollTop;
  }, [store]);

  /** Opens the folders above a path, so that its row exists, and brings it into view. */
  const reveal = (path: string, focus: boolean) => {
    if (!isWithin(store.root, path)) store.enter("");
    store.want(focus ? "focus" : "reveal", path);
    store.expand(ancestorsOf(path).filter((folder) => folder !== store.root));
    settle();
  };
  const follow = useEffectEvent((path: string) => {
    if (!store.follow(path)) return;
    if (isWithin(store.root, path) && (showHidden || !isHiddenPath(path))) reveal(path, false);
  });
  useEffect(() => {
    if (open && activePath) follow(activePath);
  }, [open, activePath]);

  const clearSearch = () => {
    setQuery("");
    setFinding(false);
  };
  const openFile = (path: string, keepPanel = false) => {
    files.open(project, { path });
    if (!keepPanel && !compact && !files.sidebar.docked) onClose();
  };
  const enter = (folder: string) => {
    const left = store.root;
    store.enter(folder);
    store.scrolled(0);
    if (tree.current) tree.current.scrollTop = 0;
    if (left && isWithin(folder, left)) reveal(left, true);
    else requestAnimationFrame(() => tree.current?.focus({ preventScroll: true }));
  };
  const locate = () => {
    if (!activePath) return;
    clearSearch();
    setShowChanged(false);
    if (isHiddenPath(activePath)) setShowHidden(true);
    // The tree may only come back with the next render.
    requestAnimationFrame(() => reveal(activePath, true));
  };

  const kindOf = (path: string): Row["kind"] =>
    rows().find((row) => row.path === path)?.kind ??
    peek(parentOf(path))?.entries.find((entry) => entry.path === path)?.kind ??
    "file";
  const startNaming = (next: Naming) => {
    clearSearch();
    setShowChanged(false);
    if (next.kind === "create" && next.folder && next.folder !== store.root)
      store.expand([...ancestorsOf(next.folder), next.folder]);
    setNaming(next);
  };
  const create = (entryKind: "file" | "directory", folder?: string) => {
    const at = store.cursor;
    const here =
      folder ??
      (at !== null && isWithin(store.root, at) && !changedView
        ? kindOf(at) === "directory"
          ? at
          : parentOf(at)
        : store.root);
    startNaming({ kind: "create", entryKind, folder: here });
  };
  const addToChat = (paths: readonly string[]) => {
    const insert = chatToInsertInto(project.id);
    if (!insert) return;
    // An open file may be covering the chat being written in.
    files.select(scope, null);
    insert(project.directory, topmost(paths));
    if (compact || !files.sidebar.docked) onClose();
  };
  const copyPaths = (paths: readonly string[]) =>
    void copyText(paths.map((path) => fullPath(project.directory, path)).join("\n")).catch(() =>
      actions.say("Could not copy. Clipboard access is unavailable."),
    );
  const remove = (paths: readonly string[]) =>
    actions.remove(
      paths,
      paths.some((path) => kindOf(path) === "directory"),
    );
  const rename = (path: string) => {
    const kind = kindOf(path);
    if (kind === "file" || kind === "directory")
      startNaming({ kind: "rename", entryKind: kind, path });
  };

  const [menu, setMenu] = useState<FileMenuItem[][]>([]);
  const menuFor = (menu: readonly string[]): FileMenuItem[][] => {
    const only = menu.length === 1 ? menu[0] : undefined;
    const kinds = menu.map(kindOf);
    const folder = only !== undefined && kinds[0] === "directory" ? only : undefined;
    const file = only !== undefined && kinds[0] === "file" ? only : undefined;
    const exists = !kinds.includes("deleted");
    const manage = actions.canManage && menu.length > 0 && kinds.every(isOpenable);
    const item = (
      icon: keyof typeof menuIcons,
      label: string,
      run: () => void,
      more: Partial<FileMenuItem> = {},
    ): FileMenuItem => ({ icon: menuIcons[icon], label, run, ...more });
    const newIn = folder ?? (file !== undefined ? parentOf(file) : root);
    return [
      [
        ...(file !== undefined ? [item("open", "Open", () => openFile(file))] : []),
        ...(folder !== undefined
          ? [item("enter", "Go into folder", () => enter(folder), { keys: KEYS.enter })]
          : []),
      ],
      [
        ...(menu.length && exists
          ? [
              item("chat", "Add to chat", () => addToChat(menu), {
                disabled: !chatToInsertInto(project.id),
              }),
            ]
          : []),
        ...(menu.length
          ? [
              item("copy", menu.length === 1 ? "Copy path" : "Copy paths", () => copyPaths(menu), {
                keys: KEYS.copy,
              }),
            ]
          : []),
        ...(canSaveFiles && menu.length && kinds.every((kind) => kind === "file")
          ? [item("download", "Download", () => actions.download(menu))]
          : []),
      ],
      (folder !== undefined || file !== undefined || !menu.length) &&
      actions.canCreate &&
      !changedView
        ? [
            item("newFile", menu.length ? "New file here" : "New file", () =>
              create("file", newIn),
            ),
            item("newFolder", menu.length ? "New folder here" : "New folder", () =>
              create("directory", newIn),
            ),
          ]
        : [],
      manage
        ? [
            ...(only !== undefined
              ? [item("rename", "Rename", () => rename(only), { keys: KEYS.rename })]
              : []),
            item("remove", "Delete", () => remove(menu), {
              keys: KEYS.remove,
              destructive: true,
            }),
          ]
        : [],
    ];
  };

  // A long press opens the menu on a timer, with no contextmenu event to say where. So both ways
  // in note what was pressed, and the menu is made from that as it opens.
  const pressed = useRef<EventTarget | null>(null);
  const notePressed = (event: { target: EventTarget }) => {
    pressed.current = event.target;
  };
  const prepareMenu = () => {
    const row = rowAt(pressed.current);
    if (!row) store.select(null);
    else if (!store.selected.has(row.path)) store.select(row.path);
    setMenu(menuFor(row ? [...store.selected] : []));
  };
  const toggleFolder = (row: Row) => store.setOpen(row.head, !store.isOpen(row.head));
  const onClick = (event: MouseEvent) => {
    const row = rowAt(event.target);
    if (!row || (event.target as Element).closest("input, form")) return;
    const action = (event.target as Element).closest<HTMLElement>("[data-row-action]")?.dataset
      .rowAction;
    if (action === "enter") return enter(row.path);
    if (action === "menu") {
      const box = (event.target as Element).getBoundingClientRect();
      row.element.dispatchEvent(
        new window.MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: box.left,
          clientY: box.bottom,
        }),
      );
      return;
    }
    row.element.focus({ preventScroll: true });
    if (MAC ? event.metaKey : event.ctrlKey) return store.toggle(row.path);
    if (event.shiftKey)
      return store.selectTo(
        row.path,
        rows().map((each) => each.path),
      );
    store.select(row.path, row.kind === "directory");
    if (row.kind === "file") openFile(row.path);
    else if (row.kind === "directory") {
      const item = row.element.parentElement;
      // Pinned at the top with its rows scrolled past: go back to it rather than close it unseen.
      if (item && row.element.getBoundingClientRect().top - item.getBoundingClientRect().top > 1)
        show(row);
      else toggleFolder(row);
    }
  };

  const typed = useRef({ text: "", at: 0 });
  const onTreeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    pendingChild.current = null;
    const view = event.currentTarget;
    if (event.key === "Tab" && event.shiftKey && event.target !== view) {
      // The tree itself takes Tab so that rows need not; going back, it would take it again.
      view.tabIndex = -1;
      // Back as soon as the focus has moved, or a quick Tab would pass the tree by.
      view.addEventListener("focusout", () => (view.tabIndex = 0), { once: true });
      return;
    }
    const all = rows();
    const row = rowAt(event.target);
    const index = row ? all.findIndex((each) => each.element === row.element) : -1;
    const command = MAC ? event.metaKey : event.ctrlKey;
    const go = (next: Row | undefined) => {
      if (!next) return;
      if (event.shiftKey && event.key.startsWith("Arrow"))
        store.selectTo(
          next.path,
          all.map((each) => each.path),
        );
      else store.select(next.path);
      focusRow(next);
    };
    const chosen =
      row && store.selected.has(row.path) ? [...store.selected] : row ? [row.path] : [];
    const handle = (): boolean => {
      if (event.code === "KeyC" && command && event.altKey && chosen.length) {
        copyPaths(chosen);
        return true;
      }
      if (command && event.key === "ArrowUp") {
        if (store.root) enter(parentOf(store.root));
        return true;
      }
      if (command && event.key === "ArrowDown") {
        if (row?.kind === "directory") enter(row.path);
        return true;
      }
      if (MAC ? event.metaKey && event.key === "Backspace" : event.key === "Delete") {
        if (actions.canManage && chosen.length && chosen.every((path) => isOpenable(kindOf(path))))
          remove(chosen);
        return true;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return false;
      switch (event.key) {
        case "ArrowDown":
          go(all[index + 1]);
          return true;
        case "ArrowUp":
          if (index > 0) go(all[index - 1]);
          return true;
        case "Home":
          go(all[0]);
          return true;
        case "End":
          go(all.at(-1));
          return true;
        case "ArrowRight":
          if (row?.kind === "directory") {
            if (!store.isOpen(row.head)) toggleFolder(row);
            else if ((all[index + 1]?.depth ?? 0) > row.depth) go(all[index + 1]);
            else if (row.element.nextElementSibling?.getAttribute("aria-busy") === "true")
              pendingChild.current = { parent: row.element, extend: event.shiftKey };
          }
          return true;
        case "ArrowLeft":
          if (row?.kind === "directory" && store.isOpen(row.head)) toggleFolder(row);
          else if (row) go(all.slice(0, index).findLast((each) => each.depth < row.depth));
          return true;
        case "Enter":
          if (row?.kind === "file") openFile(row.path);
          else if (row?.kind === "directory") toggleFolder(row);
          return true;
        case "F2":
          if (row && actions.canManage) rename(row.path);
          return true;
        case "Escape":
          if (store.selected.size < 2) return false;
          store.select(row?.path ?? null);
          return true;
      }
      const again = event.timeStamp - typed.current.at < TYPE_AHEAD_MS ? typed.current.text : "";
      // A space is part of a name only where a name goes on with one.
      const names = (text: string) =>
        all.some((each) => baseName(each.path).toLowerCase().startsWith(text));
      if (event.key === " " && !(again && names(`${again} `))) {
        if (row?.kind === "file") openFile(row.path, true);
        else if (row?.kind === "directory") toggleFolder(row);
        return true;
      }
      if (event.key.length !== 1) return false;
      const text = again + event.key.toLowerCase();
      typed.current = { text, at: event.timeStamp };
      // One letter moves on to the next such row; more letters may still mean this one.
      const from = Math.max(index, 0) + (again ? 0 : 1);
      go(
        [...all.slice(from), ...all.slice(0, from)].find((each) =>
          baseName(each.path).toLowerCase().startsWith(text),
        ),
      );
      return true;
    };
    if (handle()) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const spring = useRef<{ path: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const endSpring = () => {
    if (spring.current) clearTimeout(spring.current.timer);
    spring.current = null;
  };
  const endDrag = () => {
    endSpring();
    store.setDrop(null);
  };
  useEffect(() => () => endSpring(), []);
  const onDragStart = (event: DragEvent) => {
    const row = rowAt(event.target);
    if (!row) return;
    const paths = topmost(store.selected.has(row.path) ? [...store.selected] : [row.path]);
    store.drag(paths);
    event.dataTransfer.effectAllowed = "copyMove";
    event.dataTransfer.setData(
      DRAGGED_FILES,
      JSON.stringify({ projectId: project.id, directory: project.directory, paths }),
    );
  };
  /** The folder under the pointer and what dropping there would do, or null where it would not. */
  const dropAt = (event: DragEvent) => {
    if (changedView) return null;
    const row = rowAt(event.target);
    const folder = row ? (row.kind === "directory" ? row.path : parentOf(row.path)) : store.root;
    const to = folder ? baseName(folder) : project.name;
    if (carriesProjectFiles(event.dataTransfer)) {
      const { dragged } = store;
      const [first] = dragged;
      if (!actions.canManage || first === undefined) return null;
      const copy = event.altKey;
      const going = dragged.filter((path) => parentOf(path) !== folder && !isWithin(path, folder));
      if (!going.length) return null;
      const what = dragged.length === 1 ? baseName(first) : `${dragged.length} items`;
      return { folder, copy, text: `${copy ? "Copy" : "Move"} ${what} to ${to}` };
    }
    if (!actions.canReceive || !carriesFiles(event.dataTransfer)) return null;
    const count = event.dataTransfer.items.length;
    return {
      folder,
      copy: true,
      text: `Copy ${count ? `${count} ${count === 1 ? "item" : "items"}` : "files"} to ${to}`,
    };
  };
  const onDragOver = (event: DragEvent) => {
    const row = rowAt(event.target);
    if (row?.kind === "directory" && !store.isOpen(row.head)) {
      if (spring.current?.path !== row.head) {
        endSpring();
        const path = row.head;
        spring.current = { path, timer: setTimeout(() => store.setOpen(path, true), SPRING_MS) };
      }
    } else endSpring();
    const drop = dropAt(event);
    store.setDrop(drop?.folder ?? null, drop?.text);
    if (!drop) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = drop.copy ? "copy" : "move";
  };
  const onDrop = (event: DragEvent) => {
    const drop = dropAt(event);
    endDrag();
    if (!drop) return;
    event.preventDefault();
    if (carriesFiles(event.dataTransfer))
      actions.receive(droppedFiles(event.dataTransfer), drop.folder);
    else if (drop.copy) actions.copy(store.dragged, drop.folder);
    else actions.move(store.dragged, drop.folder);
  };

  const searching = searchable && !!query.trim();
  const recent = (files.recent[scope] ?? []).filter((path) => isWithin(root, path));
  const recents = finding && !query.trim() && recent.length > 0;
  const listed = searching
    ? (search.found?.files ?? [])
    : recents
      ? recent.map((path) => ({ path, positions: [] }))
      : [];
  const list = useFindList(listed, searching ? `found ${query}` : "recent", (path) => {
    if (recents) setFinding(false);
    openFile(path);
  });
  const changed = changes.files.filter((file) => isWithin(root, file.path));

  const settleNaming = () => {
    setNaming(null);
    requestAnimationFrame(settle);
  };
  const state: TreeState = {
    project,
    store,
    showHidden,
    filter: searchable ? "" : query.trim().toLowerCase(),
    searchable,
    generation,
    activePath,
    changes,
    naming,
    compact,
    canCreate: actions.canCreate,
    peek,
    settle,
    checkName: (value) => {
      if (!naming || !value.trim()) return {};
      if (naming.kind === "rename") {
        const to = joinPath(parentOf(naming.path), value.trim());
        // Only the capitals changed: on many machines that is the same file.
        if (to.toLowerCase() === naming.path.toLowerCase()) return {};
        return peek(parentOf(naming.path))?.entries.some((entry) => entry.path === to)
          ? { error: `${value.trim()} already exists here.` }
          : {};
      }
      const checked = checkNewEntry(naming.folder, value, peek);
      if (!checked) return {};
      if (checked.exists) return { error: `${baseName(checked.path)} already exists here.` };
      if (!checked.creates.length) return {};
      return actions.canManage
        ? { hint: `Also creates ${checked.creates.join(" / ")}` }
        : { error: `There is no folder ${checked.creates[0] ?? ""} yet.` };
    },
    submitName: async (value) => {
      if (!naming) return;
      if (naming.kind === "rename") await actions.rename(naming.path, value);
      else {
        const checked = checkNewEntry(naming.folder, value, peek);
        if (!checked) return;
        const entry = await actions.create(checked.path, naming.entryKind);
        if (isHiddenPath(entry.path)) setShowHidden(true);
        reveal(entry.path, entry.kind === "directory");
        if (entry.kind === "file") {
          // The next one goes beside it.
          store.select(entry.path);
          openFile(entry.path);
        } else store.setOpen(entry.path, true);
      }
      settleNaming();
    },
    cancelName: () => {
      if (naming) store.want("focus", naming.kind === "rename" ? naming.path : store.cursor);
      settleNaming();
      if (naming?.kind === "create" && store.cursor === null && !compact) focusField();
    },
  };
  // What a name field does depends on this render; rows only need to know whether there is one.
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });
  const context = useMemo<TreeState>(
    () => ({
      project,
      store,
      showHidden,
      filter: state.filter,
      searchable,
      generation,
      activePath,
      changes,
      naming,
      compact,
      canCreate: state.canCreate,
      peek,
      settle,
      checkName: (value) => latest.current.checkName(value),
      submitName: (value) => latest.current.submitName(value),
      cancelName: () => latest.current.cancelName(),
    }),
    [
      project,
      store,
      showHidden,
      state.filter,
      searchable,
      generation,
      activePath,
      changes,
      naming,
      compact,
      state.canCreate,
      peek,
      settle,
    ],
  );

  return (
    <div
      ref={panel}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
      className="relative flex h-full min-h-0 flex-col"
    >
      {!compact && (
        <div
          data-tauri-drag-region={windowChrome.enabled || windowChrome.inset ? "deep" : undefined}
          className={cn(
            "flex shrink-0 items-center gap-2 px-1 select-none",
            windowChrome.inset ? "mx-2 box-content h-11 pt-2" : "m-2 h-9",
          )}
        >
          <FolderOpen className="size-ds-icon-sm" />
          <h2 className="min-w-0 flex-1 truncate text-ui font-medium">Files</h2>
          <SidebarTooltip place="title-bar" content="Close files">
            <Button size="icon-sm" variant="ghost" aria-label="Close files" onClick={onClose}>
              <X className="size-ds-icon-sm" />
            </Button>
          </SidebarTooltip>
          <WindowControls />
        </div>
      )}
      <div
        role="group"
        aria-label="File actions"
        className="mx-ds-2 flex shrink-0 items-center gap-ds-1 px-ds-1 text-fg-secondary"
      >
        <ToolButton
          label="New file"
          icon={FilePlus2}
          disabled={!actions.canCreate}
          why="Update or reconnect the machine to create files"
          onClick={() => create("file")}
        />
        <ToolButton
          label="New folder"
          icon={FolderPlus}
          disabled={!actions.canCreate}
          why="Update or reconnect the machine to create folders"
          onClick={() => create("directory")}
        />
        <ToolButton
          label={showHidden ? "Hide hidden files" : "Show hidden files"}
          icon={showHidden ? Eye : EyeOff}
          pressed={showHidden}
          onClick={() => setShowHidden((value) => !value)}
        />
        <ToolButton label="Refresh file tree" icon={RefreshCw} onClick={refresh} />
        <span className="flex-1" />
        <ToolButton
          label="Show open file"
          icon={LocateFixed}
          disabled={!activePath}
          why="Show open file (no file is open)"
          onClick={locate}
        />
        <ToolButton
          label="Collapse all"
          icon={ChevronsDownUp}
          onClick={() => {
            store.collapseAll();
            if (tree.current) tree.current.scrollTop = 0;
          }}
        />
      </div>
      <div className="shrink-0 p-ds-2">
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2 size-ds-icon-sm -translate-y-1/2 text-fg-secondary"
          />
          <Input
            ref={field}
            type="text"
            role={searchable ? "combobox" : undefined}
            aria-expanded={searchable ? listed.length > 0 : undefined}
            aria-controls={searchable ? list.id : undefined}
            aria-activedescendant={list.active}
            aria-label={searchable ? "Find a file" : "Filter loaded files"}
            placeholder={searchable ? "Find a file" : "Filter loaded files…"}
            value={query}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onBlur={() => setFinding(false)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || list.onKeyDown(event)) return;
              if (event.key === "Escape" && (query || finding)) {
                event.stopPropagation();
                clearSearch();
              } else if (event.key === "ArrowDown" && !searching) {
                event.preventDefault();
                tree.current?.focus({ preventScroll: true });
              }
            }}
            className="peer w-full pr-12 pl-7 text-ui"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                focusField();
              }}
              className="absolute inset-y-0 right-0 flex w-8 items-center justify-center rounded-ds-sm text-fg-secondary outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus"
            >
              <X className="size-ds-icon-sm" />
            </button>
          ) : (
            searchable &&
            !compact && (
              <span className="pointer-events-none absolute top-1/2 right-1.5 flex -translate-y-1/2">
                <BoundShortcutKeys id="find-file" />
              </span>
            )
          )}
        </div>
      </div>
      {changes.repository !== false && !searching && (
        <FilesSwitch
          ready={changes.repository}
          changed={changedView}
          count={`${changed.length}${changes.truncated ? "+" : ""}`}
          onChange={(value) => {
            setShowChanged(value);
            setNaming(null);
            store.select(null);
          }}
        />
      )}
      {root && <FolderCrumbs folder={root} onEnter={enter} />}
      {(searching || recents) && (
        <div data-file-directory className="min-h-0 flex-1 overflow-auto pb-3">
          {recents && (
            <p className="px-ds-3 pt-ds-1 pb-ds-2 text-xs text-fg-secondary">Recently opened</p>
          )}
          <FoundFiles
            list={list}
            label={recents ? "Recently opened" : "Files found"}
            files={listed}
            activePath={activePath}
          >
            {searching && (
              <SearchSummary
                query={query}
                search={search}
                showHidden={showHidden}
                onShowHidden={() => {
                  setShowHidden(true);
                  focusField();
                }}
              />
            )}
          </FoundFiles>
        </div>
      )}
      <FileMenu
        groups={menu}
        onOpening={prepareMenu}
        onClosed={(run) => {
          if (run) run();
          else {
            const row = store.cursor === null ? undefined : rowFor(store.cursor);
            if (row) focusRow(row);
          }
        }}
      >
        <div
          ref={tree}
          data-file-directory
          role="tree"
          aria-label={`${project.name} directory`}
          aria-multiselectable
          data-drop-root={dropsInRoot}
          // Kept while searching, so that clearing the search shows the tree as it was.
          hidden={searching || recents}
          tabIndex={0}
          onFocus={(event) => {
            if (event.target !== event.currentTarget) return;
            const at =
              (store.cursor === null ? undefined : rowFor(store.cursor)) ??
              (activePath ? rowFor(activePath) : undefined) ??
              rows()[0];
            if (!at) return;
            if (store.cursor === null) store.select(at.path);
            focusRow(at);
          }}
          onMouseDown={(event) => {
            // Empty space is not a row: clicking it clears the selection and keeps the place.
            if (event.target !== event.currentTarget || event.button !== 0) return;
            event.preventDefault();
            store.select(null);
          }}
          onScroll={(event) => {
            if (!event.currentTarget.hidden) store.scrolled(event.currentTarget.scrollTop);
          }}
          onClick={onClick}
          onKeyDown={onTreeKeyDown}
          onBlur={() => {
            pendingChild.current = null;
          }}
          onPointerDownCapture={notePressed}
          onContextMenuCapture={notePressed}
          onDragStart={onDragStart}
          // Accepted on entering a row too, or a file let go right then is the browser's to open.
          onDragEnter={onDragOver}
          onDragOver={onDragOver}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) endDrag();
          }}
          onDrop={onDrop}
          onDragEnd={() => {
            store.drag([]);
            endDrag();
          }}
          className="min-h-0 flex-1 overflow-auto pb-14 outline-none data-[drop-root=true]:ring-1 data-[drop-root=true]:ring-focus data-[drop-root=true]:ring-inset"
        >
          <TreeContext value={context}>
            {changedView ? (
              changed.length ? (
                <ul role="group" aria-label="Changed files" className="m-0 list-none p-0">
                  {changed.map(({ path, change }) => (
                    <li key={path} role="none">
                      <TreeRow
                        head={path}
                        path={path}
                        kind={change === "deleted" ? "deleted" : "file"}
                        depth={0}
                        named={baseName(path)}
                        detail={parentOf(path)}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState compact title="No changes since the last commit" />
              )
            ) : (
              <TreeDirectory key={root} path={root} depth={0} />
            )}
          </TreeContext>
        </div>
      </FileMenu>
      <PanelBar
        store={store}
        actions={actions}
        canDownload={(paths) => canSaveFiles && paths.every((path) => kindOf(path) === "file")}
        canAddToChat={() => !!chatToInsertInto(project.id)}
        onAddToChat={addToChat}
        onRemove={remove}
      />
    </div>
  );
}

/** As it is written on the machine, so that it can be pasted into a terminal there. */
function fullPath(directory: string, path: string) {
  const windows = /^[A-Za-z]:|^\\\\/.test(directory);
  const separator = windows ? "\\" : "/";
  return `${directory.replace(/[\\/]$/, "")}${separator}${windows ? path.replaceAll("/", "\\") : path}`;
}
