import { useEffect, useMemo, useState } from "react";
import { Globe, X } from "lucide-react";

import { useSave } from "@/agents/use-save";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { browserTab, canFrameMcpApps, openMcpAppPage } from "@/tauri";
import { canOpenPages, openDemo } from "@/tauri/open-page";
import { BrowserTab } from "./browser-tab";
import { useFiles, type OpenPage, type PageToOpen } from "./context";
import { FileTypeIcon } from "./file-type-icon";
import { HTML_PREVIEW_POLICY, htmlArtifactPreview } from "./html-artifact-preview";
import { useFilePrompts } from "./prompts";

/**
 * A web page an agent attached, in a tab like a file's: named after the file, closed like one, with
 * Open in browser and Download above it.
 *
 * Keep the tab static. The browser can run the demo in its own sandbox, and
 * Download always saves the original bytes.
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
          {page.kind === "browser" ? (
            <Globe className="size-ds-icon-md" />
          ) : (
            <FileTypeIcon path={page.name} className="size-[18px]" />
          )}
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
  if (page.kind === "browser") return browserTab && <BrowserTab command={browserTab} />;
  return <AttachmentTab page={page} />;
}

function AttachmentTab({ page }: { page: PageToOpen }) {
  const prompts = useFilePrompts();
  const save = useSave({ name: page.name, mime: page.mime, data: page.data });
  const [opening, setOpening] = useState(false);
  const preview = useMemo(() => {
    try {
      return { html: htmlArtifactPreview(page.data) };
    } catch (cause) {
      return { error: cause instanceof Error ? cause.message : "The page could not open." };
    }
  }, [page.data]);
  const openInBrowser = () => {
    setOpening(true);
    openDemo(page.name, Promise.resolve(page.data))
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
        {preview.html && <span className="text-xs text-muted-foreground">Static preview</span>}
        {canOpenPages && (
          <Button
            size="md"
            variant="ghost"
            title="Run the interactive demo in your browser"
            disabled={opening}
            onClick={openInBrowser}
          >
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
      {preview.html ? (
        <PageFrame key={page.id} name={page.name} html={preview.html} />
      ) : (
        <p role="alert" className="p-4 text-sm text-muted-foreground">
          {preview.error}
        </p>
      )}
    </section>
  );
}

function PageFrame({ name, html }: { name: string; html: string }) {
  const served = canFrameMcpApps();
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!served) return;
    let held: { close: () => void } | null = null;
    let gone = false;
    openMcpAppPage(html, HTML_PREVIEW_POLICY).then(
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
  }, [served, html]);
  if (error)
    return (
      <p role="alert" className="p-4 text-sm text-muted-foreground">
        {error}
      </p>
    );
  if (served && !src)
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Opening page…
      </p>
    );
  return (
    // A page is drawn on white, as a browser draws one, whatever the app's theme.
    <iframe
      title={name}
      src={served ? (src ?? undefined) : undefined}
      srcDoc={served ? undefined : html}
      sandbox=""
      referrerPolicy="no-referrer"
      className="min-h-0 w-full flex-1 border-0 bg-white [color-scheme:light]"
    />
  );
}
