import { lazy, Suspense, useEffect, useRef } from "react";
import { FileCode } from "lucide-react";

import { SidePanel, SidePanelClose, SidePanelTitle } from "@/components/ui/side-panel";
import type { PageToOpen } from "@/files/context";

// The page's toolbar and frame come with the page tab's chunk, as the page in a reply does.
const PageBody = lazy(() => import("@/files/page-tab").then((tab) => ({ default: tab.PageBody })));

function toOpen(id: string) {
  document
    .querySelector<HTMLElement>(`[data-page-open="${CSS.escape(id)}"]`)
    ?.focus({ preventScroll: true });
}

/**
 * A page an agent made, open beside the chat it was sent in: a side panel like Changes, with the
 * page tab's toolbar and sandboxed frame below its header. In a narrow pane it covers the chat.
 */
export function PagePanel({ page, onClose }: { page: PageToOpen; onClose: () => void }) {
  // Focus comes to the panel, so Escape closes it straight away, and goes back to the page's Open
  // button. A click does not focus a button in the Mac app, so the button is found, not remembered.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = body.current;
    node?.focus({ preventScroll: true });
    return () => {
      const held = document.activeElement;
      if (held && held !== document.body && !node?.contains(held)) return;
      toOpen(page.id);
    };
  }, [page.id]);
  // Closed by hand, focus goes back before the panel has slid shut and taken it anywhere else.
  const close = () => {
    toOpen(page.id);
    onClose();
  };
  return (
    <SidePanel
      label={`Page ${page.name}`}
      className="page-panel min-h-0 min-w-0 bg-background"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          close();
        }
      }}
      header={
        <>
          <SidePanelTitle icon={<FileCode />}>{page.title ?? page.name}</SidePanelTitle>
          <SidePanelClose label="Close page" keys="Esc" onClick={close} />
        </>
      }
    >
      <div ref={body} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
        <Suspense
          fallback={
            <p role="status" className="p-4 text-sm text-muted-foreground">
              Opening page…
            </p>
          }
        >
          <PageBody key={page.id} page={page} onEscape={close} />
        </Suspense>
      </div>
    </SidePanel>
  );
}
