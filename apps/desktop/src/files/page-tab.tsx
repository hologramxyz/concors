import { useEffect, useMemo, useRef, useState } from "react";
import { Globe, X } from "lucide-react";

import {
  DEMO_POLICY,
  DEMO_SANDBOX,
  PAGE_BLOCKED,
  PAGE_BLOCKED_NOTICE,
  PAGE_ESCAPE,
  demoDocument,
  staticDemo,
} from "@/agents/static-demo";
import { useSave } from "@/agents/use-save";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { canFrameMcpApps, openMcpAppPage } from "@/tauri";
import { canOpenPages, openDemo } from "@/tauri/open-page";
import { useFiles, type OpenPage, type PageToOpen } from "./context";
import { FileTypeIcon } from "./file-type-icon";
import { useFilePrompts } from "./prompts";

/**
 * A web page an agent attached, in a tab like a file's: named after the file, closed like one, with
 * Open in browser and Download above it.
 *
 * The page runs from the saved file, so it opens with every server stopped. Its scripts run in a
 * sandboxed frame that can reach neither Concors nor the network (see agents/static-demo.ts), and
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
  return (
    <section
      aria-label={`Page ${page.name}`}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-t"
    >
      <PageBody page={page} />
    </section>
  );
}

/** The page under its toolbar, for a page tab and for the panel beside a chat. */
export function PageBody({ page, onEscape }: { page: PageToOpen; onEscape?: () => void }) {
  const prompts = useFilePrompts();
  const save = useSave({ name: page.name, mime: page.mime, data: page.data });
  const [opening, setOpening] = useState(false);
  const preview = useMemo(() => {
    try {
      // The desktop app serves the page itself and its own policy keeps the frame from leaving
      // it. A browser has neither, so there the page sits one frame down, where a link or a
      // script cannot send the frame anywhere else.
      return { html: canFrameMcpApps() ? demoDocument(page.data) : staticDemo(page.data) };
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
    <>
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
      {preview.html ? (
        <PageFrame key={page.id} name={page.name} html={preview.html} onEscape={onEscape} />
      ) : (
        <p role="alert" className="p-4 text-sm text-muted-foreground">
          {preview.error}
        </p>
      )}
    </>
  );
}

/**
 * The framed page itself. `inline` is the page in a chat reply: the same frame at a fixed height,
 * built from spans so it can sit in the reply's paragraph.
 */
export function PageFrame({
  name,
  html,
  inline = false,
  onEscape,
}: {
  name: string;
  html: string;
  inline?: boolean;
  /** Escape pressed inside the page, which the page itself did not use. */
  onEscape?: (() => void) | undefined;
}) {
  const Note = inline ? "span" : "p";
  const served = canFrameMcpApps();
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!served) return;
    let held: { close: () => void } | null = null;
    let gone = false;
    openMcpAppPage(html, DEMO_POLICY).then(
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
  // The page can say two things to the app: that its policy stopped it loading from the internet,
  // and that Escape was pressed in it.
  const frame = useRef<HTMLIFrameElement>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const heard = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      if (event.data === PAGE_BLOCKED) setBlocked(true);
      else if (event.data === PAGE_ESCAPE) onEscape?.();
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, [onEscape]);
  if (error)
    return (
      <Note role="alert" className="block p-4 text-sm text-muted-foreground">
        {error}
      </Note>
    );
  if (served && !src)
    return (
      <Note role="status" className="block p-4 text-sm text-muted-foreground">
        Opening page…
      </Note>
    );
  return (
    <>
      {blocked && (
        <Note role="status" className="block border-b px-3 py-2 text-sm text-muted-foreground">
          {PAGE_BLOCKED_NOTICE}
        </Note>
      )}
      {/* A page is drawn on white, as a browser draws one, whatever the app's theme. */}
      <iframe
        ref={frame}
        title={name}
        src={served ? (src ?? undefined) : undefined}
        srcDoc={served ? undefined : html}
        sandbox={DEMO_SANDBOX}
        referrerPolicy="no-referrer"
        className={`w-full border-0 bg-white [color-scheme:light] ${inline ? "block h-96" : "min-h-0 flex-1"}`}
      />
    </>
  );
}
