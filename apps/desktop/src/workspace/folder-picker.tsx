import { Fragment, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, Clock, Eye, EyeOff, Folder, Home, Search } from "lucide-react";
import { folderName } from "@concors/protocol";
import type { ProjectResult } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PLATFORM } from "@/lib/platform";
import {
  breadcrumb,
  homeRelative,
  joinPath,
  pathParts,
  recentFolders,
  requestedPath,
  shortenPath,
  STANDARD_PLACES,
} from "./folder-path";

type Listing = Extract<ProjectResult["outcome"], { status: "listed" }>;
/** A listing that did not come back in time, told apart from an answer that was an error. */
const TIMED_OUT = Symbol("timed out");

let measuring: CanvasRenderingContext2D | null = null;

/**
 * "Open ~/Documents/…/agent-sandbox" on one line: whole folders are taken out of the middle until
 * it fits. A last folder name too long for the line on its own wraps instead of being cut.
 */
function TargetLine({ directory, home }: { directory: string; home: string | null }) {
  const path = homeRelative(directory, home);
  const line = useRef<HTMLParagraphElement>(null);
  const [drop, setDrop] = useState<number | null>(0);
  useLayoutEffect(() => {
    const element = line.current;
    if (!element) return;
    const fit = () => {
      measuring ??= document.createElement("canvas").getContext("2d");
      if (!measuring) return;
      const style = getComputedStyle(element);
      measuring.font = style.font;
      // The app's font features change some widths, which the canvas cannot apply; leave a margin.
      const room = element.clientWidth - 4;
      const most = Math.max(0, pathParts(path).length - 2);
      for (let next = 0; next <= most; next++)
        if (measuring.measureText(`Open ${shortenPath(path, next)}`).width <= room)
          return setDrop(next);
      setDrop(null);
    };
    fit();
    // Measured again once the web font has loaded, and whenever the line's width changes.
    void document.fonts?.ready.then(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [path]);
  const shown = shortenPath(path, drop ?? Number.MAX_SAFE_INTEGER);
  return (
    <p
      ref={line}
      title={shown === directory ? undefined : directory}
      className={`text-ui text-muted-foreground ${drop === null ? "wrap-break-word" : "overflow-hidden text-ellipsis whitespace-nowrap"}`}
    >
      Open {shown}
    </p>
  );
}

export function FolderPicker({
  disabled,
  local,
  onChange,
}: {
  disabled: boolean;
  /** Whether the machine browsed is the one this app runs on. */
  local: boolean;
  onChange: (directory: string) => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const compact = useContext(CompactLayoutContext);
  const [directory, setDirectory] = useState("~");
  const [path, setPath] = useState("~");
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState<string | typeof TIMED_OUT | null>(null);
  const [filter, setFilter] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [generation, setGeneration] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let cancelled = false;
    const workspace = connection?.workspace;
    if (!workspace) return;
    void connection
      .requestProject({ kind: "browse", epoch: workspace.epoch, directory }, crypto.randomUUID())
      .then(
        ({ outcome }) => {
          if (cancelled) return;
          if (outcome.status !== "listed")
            return setError("message" in outcome ? outcome.message : "Could not browse folders.");
          setListing(outcome);
          setPath(outcome.directory);
          onChange(outcome.directory);
          setError(null);
        },
        (cause: unknown) => {
          if (cancelled) return;
          // The request itself failed: the machine did not answer in time (often because it is
          // waiting on a permission prompt), or the connection went away. A timeout is told by its
          // message, from `requestProject` in packages/daemon-client/src/connection.ts.
          const message = cause instanceof Error ? cause.message : "";
          setError(/timed out/i.test(message) ? TIMED_OUT : message || "Could not browse folders.");
        },
      )
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connection, directory, generation, onChange]);
  // The home listing the places come from: Desktop, Documents and Downloads are offered only when
  // home has them, and none of them is read before it is chosen, so no permission prompt appears
  // by itself.
  const [homeEntries, setHomeEntries] = useState<readonly string[] | null>(null);
  if (listing && listing.directory === listing.home && homeEntries === null)
    setHomeEntries(listing.entries.map((entry) => entry.name));
  const [editing, setEditing] = useState(false);
  // The folder a click or the arrow keys picked in the list; Open opens it, else the current one.
  const [selected, setSelected] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  // Going into a folder from the list keeps the keyboard there: its first folder takes focus.
  const keepFocus = useRef(false);
  useEffect(() => {
    if (loading || !keepFocus.current) return;
    keepFocus.current = false;
    // An empty folder has no row to take it; the path field's button keeps it in the dialog.
    (list.current?.querySelector<HTMLElement>('[role="option"]') ?? typeButton.current)?.focus();
  }, [loading]);
  const root = useRef<HTMLDivElement>(null);
  const typeButton = useRef<HTMLButtonElement>(null);
  // Escape closes the path field before it closes the dialog. The dialog listens for Escape on the
  // document as the key goes down the tree, so the field has to hear it earlier, on the window.
  const shown = listing?.directory;
  useEffect(() => {
    if (!editing) return;
    const leave = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      if (shown) setPath(shown);
      setEditing(false);
      // Back where it was typed from, so the keyboard stays in the dialog.
      requestAnimationFrame(() => typeButton.current?.focus());
    };
    window.addEventListener("keydown", leave, true);
    return () => window.removeEventListener("keydown", leave, true);
  }, [editing, shown]);
  const browse = (next: string) => {
    onChange("");
    setLoading(true);
    setError(null);
    setFilter("");
    setEditing(false);
    setSelected(null);
    setDirectory(next);
    setGeneration((value) => value + 1);
  };
  // ⌘L (Ctrl+L elsewhere) types a path, as in a Mac's Open window and a browser, and ⌘↑ goes up:
  // from anywhere in this dialog but its text fields, including when nothing in it has focus.
  const up = listing?.parent ?? null;
  // Added again each render, so it always acts on the folder shown now.
  useEffect(() => {
    const type = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key !== "l" && key !== "arrowup") return;
      const dialog = root.current?.closest('[role="dialog"]');
      const target = event.target instanceof Node ? event.target : null;
      if (!dialog || (target !== document.body && !dialog.contains(target))) return;
      // Text fields keep their own keys: ⌘↑ and ⌘L move within what is typed there.
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      event.preventDefault();
      if (key === "l") setEditing(true);
      else if (up && !disabled && !loading) {
        keepFocus.current = !!list.current?.contains(document.activeElement);
        browse(up);
      }
    };
    window.addEventListener("keydown", type);
    return () => window.removeEventListener("keydown", type);
  });
  // Where macOS asks before a folder is read: a home under /Users, as the machine reports it; or,
  // before it has answered at all, this Mac itself when the desktop app is browsing it.
  const mac = listing ? /^\/Users\//.test(listing.home) : local && !compact && PLATFORM === "macos";
  const home = listing?.home ?? null;
  const places = [
    ...(home ? [{ label: "Home", directory: home, icon: Home }] : []),
    ...STANDARD_PLACES.filter((name) => homeEntries?.includes(name)).map((name) => ({
      label: name,
      directory: joinPath(home ?? "", name),
      icon: Folder,
    })),
  ];
  const recent = recentFolders(connection?.workspace ?? null, home);
  const place = (
    item: { label: string; directory: string; icon: typeof Folder },
    title?: string,
  ) => {
    const current = location === item.directory;
    return (
      <button
        key={item.directory}
        type="button"
        title={title}
        disabled={disabled}
        aria-current={current ? "location" : undefined}
        onClick={() => browse(item.directory)}
        className={`flex min-w-0 shrink-0 items-center gap-2 rounded-md px-2 text-left text-ui hover:bg-muted/70 focus-visible:bg-muted focus-visible:outline-none ${current ? "bg-muted" : ""} ${compact ? "min-h-11 border" : "py-1.5"}`}
      >
        <item.icon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate">{item.label}</span>
      </button>
    );
  };
  // While a folder loads, the breadcrumb already shows where it is going, not where it was.
  const location = (loading && requestedPath(directory, home)) || listing?.directory;
  const crumbs = location ? breadcrumb(location, home) : [];
  const visible =
    listing?.entries.filter(
      (entry) =>
        (showHidden || !entry.name.startsWith(".")) &&
        entry.name.toLowerCase().includes(filter.toLowerCase()),
    ) ?? [];
  const showsList = !loading && !error && visible.length > 0;
  /** No folder picked: Open opens the folder shown, as when a filter hides the one picked. */
  const unpick = () => {
    if (selected === null) return;
    setSelected(null);
    if (listing) onChange(listing.directory);
  };
  /** Picks `folder` for Open, and moves the keyboard to it when the arrow keys did. */
  const choose = (folder: string, focus = false) => {
    setSelected(folder);
    onChange(folder);
    if (focus)
      list.current
        ?.querySelector<HTMLElement>(`[data-folder="${CSS.escape(folder)}"]`)
        ?.focus({ preventScroll: false });
  };
  return (
    <div
      className={`flex min-h-0 min-w-0 flex-1 flex-col gap-3 ${compact ? "" : "px-6 py-4"}`}
      ref={root}
    >
      <div className="flex min-w-0 items-center gap-2">
        {editing ? (
          <Input
            ref={field}
            autoFocus
            aria-label="Folder path"
            value={path}
            maxLength={4096}
            disabled={disabled}
            onChange={(event) => setPath(event.target.value)}
            onBlur={() => {
              // Leaving the field drops what was typed there, as Escape does.
              if (shown) setPath(shown);
              setEditing(false);
            }}
            // The end of a long path is the folder it names: start there.
            onFocus={(event) => {
              const input = event.currentTarget;
              input.setSelectionRange(input.value.length, input.value.length);
              input.scrollLeft = input.scrollWidth;
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (path.trim()) {
                  browse(path);
                  requestAnimationFrame(() => typeButton.current?.focus());
                }
              }
            }}
            className="min-w-0 flex-1"
          />
        ) : (
          <nav
            aria-label="Folder path parts"
            className="flex min-h-8 min-w-0 flex-1 items-center overflow-x-auto rounded-md border"
          >
            {crumbs.map((crumb, index) => (
              <Fragment key={crumb.directory}>
                {index > 0 && (
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                )}
                <button
                  type="button"
                  disabled={disabled}
                  aria-current={index === crumbs.length - 1 ? "location" : undefined}
                  onClick={() => browse(crumb.directory)}
                  className={`mobile-tap-target shrink-0 rounded-md px-1.5 py-1 text-ui whitespace-nowrap ${compact ? "min-h-11" : ""} hover:bg-muted/70 focus-visible:bg-muted focus-visible:outline-none aria-[current=location]:font-medium`}
                >
                  {crumb.label}
                </button>
              </Fragment>
            ))}
            {/* The rest of the bar types a path instead. */}
            <button
              ref={typeButton}
              type="button"
              aria-label="Type a path"
              disabled={disabled}
              onClick={() => setEditing(true)}
              className={`min-h-8 flex-1 cursor-text self-stretch ${compact ? "min-w-11" : "min-w-6"} focus-visible:bg-muted focus-visible:outline-none`}
            />
          </nav>
        )}
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={showHidden ? "Hide hidden folders" : "Show hidden folders"}
          aria-pressed={showHidden}
          className={`mobile-tap-target ${showHidden ? "bg-muted text-foreground" : ""}`}
          onClick={() => {
            setShowHidden((value) => !value);
            unpick();
          }}
        >
          {showHidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
        </Button>
      </div>
      <div className="relative">
        <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
        <Input
          aria-label="Filter folders"
          placeholder="Filter folders"
          value={filter}
          disabled={disabled || loading}
          onChange={(event) => {
            setFilter(event.target.value);
            unpick();
          }}
          className="pl-9"
        />
      </div>
      <div className={`flex min-h-0 flex-1 gap-3 ${compact ? "flex-col" : ""}`}>
        <nav
          aria-label="Places"
          className={
            compact
              ? "flex shrink-0 gap-2 overflow-x-auto"
              : "flex w-44 shrink-0 flex-col gap-0.5 overflow-y-auto"
          }
        >
          {places.map((item) => place(item))}
          {recent.length > 0 && !compact && (
            <p className="mt-3 px-2 pb-1 text-xs text-muted-foreground">Recent</p>
          )}
          {recent.map((directory) =>
            place(
              { label: folderName(directory), directory, icon: Clock },
              homeRelative(directory, home),
            ),
          )}
        </nav>
        <div
          ref={list}
          role={showsList ? "listbox" : undefined}
          className={`overflow-auto rounded-md border ${compact ? "h-52" : "min-h-40 flex-1"}`}
          aria-label="Folders on this machine"
          aria-busy={loading}
          onKeyDown={(event) => {
            // Only the list's own rows: the filter field above keeps its arrow keys and Enter.
            if (!(event.target instanceof HTMLElement) || !event.target.dataset["folder"]) return;
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || disabled)
              return;
            const at = visible.findIndex((entry) => entry.directory === selected);
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : -1;
              const next = visible[Math.min(visible.length - 1, Math.max(0, at + step))];
              if (next) choose(next.directory, true);
            } else if (event.key === "Enter") {
              event.preventDefault();
              const target = selected ?? event.target.dataset["folder"];
              if (target && !disabled) {
                keepFocus.current = true;
                browse(target);
              }
            }
          }}
        >
          {loading ? (
            <p role="status" className="p-3 text-ui text-muted-foreground">
              Loading folders…
            </p>
          ) : error ? (
            <div className="space-y-2 p-3">
              <p role="alert" className="text-ui text-destructive">
                {error === TIMED_OUT
                  ? mac
                    ? "Couldn't read this folder. If macOS is asking for permission, allow it, then try again."
                    : "Couldn't read this folder."
                  : error}
              </p>
              <Button type="button" variant="outline" size="sm" onClick={() => browse(directory)}>
                Retry
              </Button>
            </div>
          ) : (
            <>
              {visible.map((entry) => {
                const chosen = selected === entry.directory;
                return (
                  <div
                    key={entry.directory}
                    role="option"
                    aria-selected={chosen}
                    aria-disabled={disabled || undefined}
                    data-folder={entry.directory}
                    // One stop in the tab order: the selected folder, else the first.
                    tabIndex={entry.directory === (selected ?? visible[0]?.directory) ? 0 : -1}
                    onClick={(event) => {
                      if (disabled) return;
                      // A tap goes in, as it always has; a click picks, and a second goes in.
                      const touch = (event.nativeEvent as PointerEvent).pointerType === "touch";
                      if (touch || compact) browse(entry.directory);
                      else choose(entry.directory);
                    }}
                    onDoubleClick={() => {
                      if (disabled || compact) return;
                      keepFocus.current = true;
                      browse(entry.directory);
                    }}
                    className={`flex w-full min-w-0 cursor-default items-center gap-2 px-3 text-left text-ui select-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset ${chosen ? "bg-muted text-foreground" : ""} ${compact ? "min-h-11" : "py-2"}`}
                  >
                    <Folder className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{entry.name}</span>
                  </div>
                );
              })}
              {!listing?.entries.some(
                (entry) =>
                  (showHidden || !entry.name.startsWith(".")) &&
                  entry.name.toLowerCase().includes(filter.toLowerCase()),
              ) && (
                <p className="p-3 text-ui text-muted-foreground">
                  {filter ? "No matching folders" : "No subfolders"}
                </p>
              )}
              {listing?.truncated && (
                <p className="p-3 text-ui text-muted-foreground">
                  Folder list is limited. Enter a path to open another folder.
                </p>
              )}
            </>
          )}
        </div>
      </div>
      {/* The folder Open would open: only once it is listed, never the one left behind. */}
      {listing && !loading && !error ? (
        <TargetLine directory={selected ?? listing.directory} home={listing.home} />
      ) : (
        <p aria-hidden="true" className="text-ui">
          &nbsp;
        </p>
      )}
    </div>
  );
}
