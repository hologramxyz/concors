import { lazy, Suspense } from "react";
import { FileCode } from "lucide-react";

import { SidePanel, SidePanelClose, SidePanelTitle } from "@/components/ui/side-panel";
import type { PageToOpen } from "@/files/context";

// The page's toolbar and frame come with the page tab's chunk, as the page in a reply does.
const PageBody = lazy(() => import("@/files/page-tab").then((tab) => ({ default: tab.PageBody })));

/**
 * A page an agent made, open beside the chat it was sent in: a side panel like Changes, with the
 * page tab's toolbar and sandboxed frame below its header. In a narrow pane it covers the chat.
 */
export function PagePanel({ page, onClose }: { page: PageToOpen; onClose: () => void }) {
  return (
    <SidePanel
      label={`Page ${page.name}`}
      className="page-panel min-h-0 min-w-0 bg-background"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          onClose();
        }
      }}
      header={
        <>
          <SidePanelTitle icon={<FileCode />}>{page.title ?? page.name}</SidePanelTitle>
          <SidePanelClose label="Close page" keys="Esc" onClick={onClose} />
        </>
      }
    >
      <Suspense
        fallback={
          <p role="status" className="p-4 text-sm text-muted-foreground">
            Opening page…
          </p>
        }
      >
        <PageBody key={page.id} page={page} />
      </Suspense>
    </SidePanel>
  );
}
