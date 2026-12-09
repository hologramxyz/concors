import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Folder, Home, Search } from "lucide-react";
import type { ProjectResult } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PLATFORM } from "@/lib/platform";
import { homeRelative, pathParts, shortenPath } from "./folder-path";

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
  // The end of a long path is the folder it names; show that end, unless someone is editing.
  useLayoutEffect(() => {
    const input = field.current;
    if (input && document.activeElement !== input) input.scrollLeft = input.scrollWidth;
  }, [path, loading]);
  const browse = (next: string) => {
    onChange("");
    setLoading(true);
    setError(null);
    setFilter("");
    setDirectory(next);
    setGeneration((value) => value + 1);
  };
  // Where macOS asks before a folder is read: a home under /Users, as the machine reports it; or,
  // before it has answered at all, this Mac itself when the desktop app is browsing it.
  const mac = listing ? /^\/Users\//.test(listing.home) : local && !compact && PLATFORM === "macos";
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex min-w-0 gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Home folder"
          disabled={disabled || loading}
          onClick={() => browse("~")}
        >
          <Home />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Parent folder"
          disabled={disabled || loading || !listing?.parent}
          onClick={() => listing?.parent && browse(listing.parent)}
        >
          <ArrowUp />
        </Button>
        <Input
          ref={field}
          aria-label="Folder path"
          value={path}
          maxLength={4096}
          disabled={disabled}
          onChange={(event) => setPath(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              browse(path);
            }
          }}
          className="min-w-0 flex-1"
        />
        <Button
          type="button"
          variant="outline"
          disabled={disabled || loading || !path.trim()}
          onClick={() => browse(path)}
        >
          Go
        </Button>
      </div>
      <div className="relative">
        <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
        <Input
          aria-label="Filter folders"
          placeholder="Filter folders"
          value={filter}
          disabled={disabled || loading}
          onChange={(event) => setFilter(event.target.value)}
          className="pl-9"
        />
      </div>
      <div
        className="h-52 overflow-auto rounded-md border"
        aria-label="Folders on this machine"
        aria-busy={loading}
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
            {listing?.entries
              .filter(
                (entry) =>
                  (showHidden || !entry.name.startsWith(".")) &&
                  entry.name.toLowerCase().includes(filter.toLowerCase()),
              )
              .map((entry) => (
                <button
                  key={entry.directory}
                  type="button"
                  disabled={disabled}
                  onClick={() => browse(entry.directory)}
                  className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-ui hover:bg-muted/70 focus-visible:bg-muted focus-visible:outline-none"
                >
                  <Folder className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{entry.name}</span>
                </button>
              ))}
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
      <label className="flex items-center gap-2 text-ui text-muted-foreground">
        <input
          type="checkbox"
          checked={showHidden}
          onChange={(event) => setShowHidden(event.target.checked)}
        />
        Show hidden folders
      </label>
      {/* The folder Open would open: only once it is listed, never the one left behind. */}
      {listing && !loading && !error ? (
        <TargetLine directory={listing.directory} home={listing.home} />
      ) : (
        <p aria-hidden="true" className="text-ui">
          &nbsp;
        </p>
      )}
    </div>
  );
}
