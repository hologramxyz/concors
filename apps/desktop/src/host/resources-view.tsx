import { useContext, useState } from "react";
import { ChevronDown, Cpu, RefreshCw } from "lucide-react";
import { RESOURCES_CAPABILITY, type MachineProcess } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { openPreview as openDetectedPreview } from "@/tauri/open-external";
import { useProcesses } from "./use-processes";
import { canInspectProcesses, isInspectionWarning, processStore } from "./process-store";
import { CompactLayoutContext } from "@/components/compact-layout";
import { ResourceProcessRow } from "./process-row";
import { StopProcessDialog } from "./stop-process-dialog";
import { Select, SelectOption } from "@/components/ui/select";
import { Notice } from "@/components/ui/notice";

export function ResourcesView() {
  const connection = useContext(TerminalConnectionContext);
  // Discard confirmations when the selected machine changes.
  return <ResourceContent key={connection ? processStore(connection).scope : "offline"} />;
}

function ResourceContent() {
  const compact = useContext(CompactLayoutContext);
  const { connection, snapshot, error: processError, loading, refresh } = useProcesses();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("memory");
  const [processLimit, setProcessLimit] = useState(100);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<MachineProcess | null>(null);
  const supported =
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes(RESOURCES_CAPABILITY);
  // Nothing to filter or list on this machine, and no way to know that until it first answers.
  const uninspected = !!snapshot && !canInspectProcesses(snapshot);
  const firstLoad = loading && !snapshot;
  const showControls = !uninspected && !firstLoad;
  const filtered = (snapshot?.processes ?? [])
    .filter((item) =>
      [item.name, item.pid, item.directory ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "cpu"
        ? (b.cpuPercent ?? -1) - (a.cpuPercent ?? -1)
        : sort === "name"
          ? a.name.localeCompare(b.name)
          : (b.memoryBytes ?? -1) - (a.memoryBytes ?? -1),
    );
  const openPreview = (item: MachineProcess) => {
    const preview = item.previews[0];
    if (!connection || !preview) return;
    const link = connection.previewUrl(preview);
    if (!link) {
      setError("This machine connection does not support browser preview routing.");
      return;
    }
    void openDetectedPreview(preview, link).catch((cause: unknown) => setError(String(cause)));
  };
  return (
    <div
      className={
        compact
          ? "space-y-4 py-2"
          : // Only the empty state fills the page, to centre as Schedules' and Pull requests' do.
            `mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-8 sm:py-8 ${uninspected ? "flex min-h-full flex-col" : ""}`
      }
    >
      {!compact && (
        <div>
          <h2 data-page-title className="text-xl font-semibold">
            Resources
          </h2>
          {!firstLoad && (
            <p className="mt-1 text-ui text-muted-foreground">
              See what&rsquo;s using a machine&rsquo;s CPU and memory.
            </p>
          )}
        </div>
      )}
      {uninspected && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 py-20 text-center">
          <div className="flex size-14 items-center justify-center rounded-xl border bg-muted/50">
            <Cpu className="size-ds-icon-lg text-fg-secondary" />
          </div>
          <div className="flex max-w-xl flex-col items-center">
            <h3 className="text-xl font-medium">
              Process details aren&rsquo;t available on this computer
            </h3>
            <p className="mt-2 text-ui leading-relaxed text-muted-foreground">
              They&rsquo;re available on Linux machines, such as cloud machines.
            </p>
          </div>
        </div>
      )}
      {showControls && (
        <div data-resource-controls className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Filter resources"
            placeholder="Filter by process, PID, or folder…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            // A phone gives the filter its own row, so its hint is not cut short.
            className={`min-w-0 flex-1 ${compact ? "basis-full" : ""}`}
          />
          <Select
            aria-label="Sort processes"
            value={sort}
            onValueChange={setSort}
            className={compact ? "flex-1" : ""}
          >
            <SelectOption value="memory">RAM usage</SelectOption>
            <SelectOption value="cpu">CPU usage</SelectOption>
            <SelectOption value="name">Name</SelectOption>
          </Select>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Refresh"
            disabled={!supported || loading}
            onClick={() => void refresh()}
          >
            <RefreshCw className={loading ? "animate-spin" : ""} />
          </Button>
        </div>
      )}
      {(error || processError) && (
        <p role="alert" className="text-sm text-destructive">
          {error ?? processError}
        </p>
      )}
      {message && (
        <Notice role="status" icon={null}>
          {message}
        </Notice>
      )}
      {snapshot?.warnings
        .filter((warning) => !isInspectionWarning(warning))
        .map((warning) => (
          <p key={warning} className="text-xs text-muted-foreground">
            {warning}
          </p>
        ))}
      {!uninspected && (
        <ul className="space-y-0.5" aria-label="Running processes">
          {filtered.slice(0, processLimit).map((item) => (
            <ResourceProcessRow
              key={item.id}
              item={item}
              compact={compact}
              canStop={!!supported}
              onPreview={() => openPreview(item)}
              onStop={() => {
                setAction(item);
                setError(null);
              }}
            />
          ))}
          {!filtered.length && (
            <li className="p-6 text-center text-sm text-muted-foreground">
              {loading
                ? "Discovering processes…"
                : query
                  ? "No matching processes."
                  : "No processes to show."}
            </li>
          )}
        </ul>
      )}
      {filtered.length > processLimit && (
        <Button variant="ghost" onClick={() => setProcessLimit((limit) => limit + 100)}>
          Show more processes ({processLimit} of {filtered.length})
        </Button>
      )}
      {!uninspected && (
        <details className="group rounded-lg border">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm text-muted-foreground transition-colors select-none hover:bg-muted/70 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
            About resource usage
            <ChevronDown
              className="size-ds-icon-sm shrink-0 transition-transform duration-150 group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <p className="border-t px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            Processes visible to the daemon’s OS user. CPU is a share of the whole machine; RAM is
            resident memory and may include shared pages. Sleeping does not mean safe to stop.
            Container and other-user usage may not be fully attributed.
          </p>
        </details>
      )}
      <StopProcessDialog
        connection={connection}
        process={action}
        supported={!!supported}
        onClose={() => setAction(null)}
        onStopped={(stopped) => {
          setMessage(stopped);
          setAction(null);
        }}
      />
    </div>
  );
}
