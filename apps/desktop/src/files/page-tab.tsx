import { useEffect, useState } from "react";
import { Globe, X } from "lucide-react";

import { DEMO_POLICY, DEMO_SANDBOX, demoDataUrl, demoText, staticDemo } from "@/agents/static-demo";
import { useSave } from "@/agents/use-save";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { canFrameMcpApps, openMcpAppPage } from "@/tauri";
import { canOpenPages, openPage } from "@/tauri/open-page";
import { useFiles, type OpenPage } from "./context";
import { FileTypeIcon } from "./file-type-icon";
import { useFilePrompts } from "./prompts";

/**
 * A web page an agent attached, in a tab like a file's: named after the file, closed like one, with
 * Open in browser and Download above it.
 *
 * The page runs its own scripts, so it never runs in the app's document. In the desktop app it is
 * served from the `mcpapp:` scheme under `DEMO_POLICY`, as an MCP App card is; in a browser it is a
 * `data:` page carrying that policy. Either way its frame is sandboxed without `allow-same-origin`,
 * popups or top navigation, so it runs in an opaque origin that can reach neither the app, its
 * storage nor the IPC bridge, and loads nothing from the network.
 */
export function PageTabLabel({ page }: { page: OpenPage }) {
  const files = useFiles();
  const active = files.active[page.scope] === page.id;
  return (
    <div
      data-active-tab={active ? "" : undefined}
      className={`group flex h-(--ds-size-tab) shrink-0 items-center rounded-ds-sm ${active ? "ds-tab-selected" : "hover:bg-sidebar-row-hover"}`}
    >
      <SidebarTooltip place="title-bar" content={page.name}>
        <button
          type="button"
          aria-pressed={active}
          onClick={() => files.select(page.scope, page.id)}
          className="flex max-w-52 items-center gap-1.5 px-2 py-1 text-ui"
        >
          <FileTypeIcon path={page.name} className="size-[18px]" />
          <span className="truncate">{page.name}</span>
        </button>
      </SidebarTooltip>
      <SidebarTooltip place="title-bar" content="Close page">
        <button
          type="button"
          aria-label={`Close ${page.name} page`}
          onClick={() => files.closePage(page)}
          className="flex items-center justify-center px-1.5 text-muted-foreground hover:text-foreground"
        >
          <X className="size-ds-icon-xs" />
        </button>
      </SidebarTooltip>
    </div>
  );
}

export function PageTab({ page }: { page: OpenPage }) {
  const prompts = useFilePrompts();
  const save = useSave({ name: page.name, mime: page.mime, data: page.data });
  const [opening, setOpening] = useState(false);
  const openInBrowser = () => {
    setOpening(true);
    openPage(page.name, Promise.resolve(staticDemo(page.data)))
      .catch((cause: unknown) =>
        prompts.notify(
          cause instanceof Error ? cause.message : "Could not open this page in your browser.",
        ),
      )
      .finally(() => setOpening(false));
  };
  return (
    <section
      aria-label={`Page ${page.name}`}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-t"
    >
      <div
        data-file-toolbar
        className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-3 py-2"
      >
        <span
          title={page.name}
          className="min-w-20 flex-1 truncate font-mono text-ui text-muted-foreground"
        >
          {page.name}
        </span>
        {canOpenPages && (
          <Button size="md" variant="ghost" disabled={opening} onClick={openInBrowser}>
            <Globe />
            {opening ? "Opening…" : "Open in browser"}
          </Button>
        )}
        {save.button}
      </div>
      {save.error && (
        <p role="alert" className="border-b px-3 py-2 text-sm text-destructive">
          {save.error}
        </p>
      )}
      <PageFrame page={page} />
    </section>
  );
}

function PageFrame({ page }: { page: OpenPage }) {
  const served = canFrameMcpApps();
  const [src, setSrc] = useState<string | null>(served ? null : demoDataUrl(page.data));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!served) return;
    let held: { close: () => void } | null = null;
    let gone = false;
    openMcpAppPage(demoText(page.data), DEMO_POLICY).then(
      (opened) => {
        if (gone) return opened.close();
        held = opened;
        setSrc(opened.url);
      },
      (cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "The page could not open."),
    );
    return () => {
      gone = true;
      held?.close();
    };
  }, [served, page.data]);
  if (error)
    return (
      <p role="alert" className="p-4 text-sm text-muted-foreground">
        {error}
      </p>
    );
  if (!src)
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Opening page…
      </p>
    );
  return (
    // A page is drawn on white, as a browser draws one, whatever the app's theme.
    <iframe
      title={page.name}
      src={src}
      sandbox={DEMO_SANDBOX}
      referrerPolicy="no-referrer"
      className="min-h-0 w-full flex-1 border-0 bg-white [color-scheme:light]"
    />
  );
}
