import { Check, Sparkles, X } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ClipFrame } from "./clip";
import { findClip, type Clip } from "./clips";
import type { Highlight } from "./model";
import { HighlightPreview } from "./previews";

const cardTitle = "mb-1 text-[24px] leading-tight font-semibold tracking-tight";
const cardBody = "text-sm leading-relaxed";

export function Walkthrough({
  version,
  cards,
  onClose,
  returnFocus,
  clips,
}: {
  version: string;
  cards: readonly Highlight[];
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
  /** The clips to look scenarios up in; the bundled ones unless a story or test says otherwise. */
  clips?: Map<string, Clip>;
}) {
  const [step, setStep] = useState(0);
  const primary = useRef<HTMLButtonElement>(null);
  const last = Math.max(0, cards.length - 1);
  const index = Math.min(step, last);
  const card = cards[index];
  if (!card) return null;
  // One clip anywhere gives every page the frame, so the text never moves between pages.
  const framed = cards.some((other) => findClip(other.clip, clips));
  const move = (next: number) => {
    const to = Math.min(last, Math.max(0, next));
    if (to === 0 && index > 0 && document.activeElement?.hasAttribute("data-walkthrough-back"))
      primary.current?.focus();
    setStep(to);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-w-[560px] gap-5 p-6 sm:gap-[20px] sm:p-[24px]"
        closeLabel="Close What’s new"
        onOpenAutoFocus={(event) => {
          // The dialog itself, not a button: opening it is not a reason to draw a focus ring.
          event.preventDefault();
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
        }}
        onCloseAutoFocus={(event) => {
          const target = returnFocus();
          if (target?.isConnected && !target.closest("[inert]")) {
            event.preventDefault();
            target.focus();
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            event.stopPropagation();
            move(index + (event.key === "ArrowRight" ? 1 : -1));
          }
        }}
      >
        <DialogTitle className="flex items-center gap-2 pr-8 text-[17px] font-semibold text-foreground">
          <Sparkles className="size-ds-icon-lg shrink-0 text-fg-primary" aria-hidden="true" />
          What’s new in v{version}
        </DialogTitle>
        {framed && (
          <ClipFrame key={`clip-${index}`} clip={findClip(card.clip, clips)} label={card.title} />
        )}
        <HighlightPreview key={index} demo={card.demo} />
        {/* Every card takes the same grid cell, so the tallest sets the height on every page. */}
        <div className="grid">
          <div aria-live="polite" aria-atomic="true" className="[grid-area:1/1]">
            <span className="sr-only">
              Step {index + 1} of {cards.length}
            </span>
            <h2 className={cardTitle}>{card.title}</h2>
            <DialogDescription className={cardBody}>{card.body}</DialogDescription>
          </div>
          {cards.map((other, i) => (
            <div key={i} aria-hidden="true" className="invisible [grid-area:1/1]">
              <p className={cardTitle}>{other.title}</p>
              <p className={cardBody}>{other.body}</p>
            </div>
          ))}
        </div>
        {/* The close button is the only way out before the end, so the footer is pages and moves:
            dots on the left, Back and Next on the right. Next keeps its place, and Back appears
            beside it from the second page. */}
        <div className="flex items-center justify-between gap-ds-2 border-t pt-3">
          <div className="flex" role="group" aria-label="Walkthrough steps">
            {cards.length > 1 &&
              cards.map((highlight, i) => (
                <Button
                  key={i}
                  size="icon"
                  variant="ghost"
                  className="w-6"
                  aria-label={`Step ${i + 1}: ${highlight.title}`}
                  aria-current={i === index ? "step" : undefined}
                  onClick={() => move(i)}
                >
                  <span
                    className={
                      i === index
                        ? "h-1.5 w-3.5 rounded-full bg-foreground"
                        : "size-1.5 rounded-full bg-muted-foreground/55"
                    }
                  />
                </Button>
              ))}
          </div>
          <div className="flex justify-end gap-2">
            {index > 0 && (
              <Button data-walkthrough-back="" variant="ghost" onClick={() => move(index - 1)}>
                Back
              </Button>
            )}
            <Button ref={primary} onClick={() => (index === last ? onClose() : move(index + 1))}>
              {index === last ? "Done" : "Next"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function UpdatedToast({
  version,
  onOpen,
  onDismiss,
}: {
  version: string;
  onOpen?: () => void;
  onDismiss: () => void;
}) {
  return (
    <aside
      aria-label="Concors update"
      className="fixed right-4 bottom-4 z-40 flex max-w-[calc(100%-2rem)] items-center gap-1.5 rounded-xl ds-glass py-2 pr-2 pl-3 text-ui text-popover-foreground sm:right-6 sm:bottom-6"
    >
      <Check className="size-ds-icon-sm shrink-0 text-status-success-mark" aria-hidden="true" />
      <span role="status" className="font-medium">
        Updated to v{version}
      </span>
      {onOpen && (
        <Button variant="ghost" className="ml-ds-1" onClick={onOpen}>
          What’s new
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label="Dismiss update notification"
        onClick={onDismiss}
      >
        <X aria-hidden="true" />
      </Button>
    </aside>
  );
}
