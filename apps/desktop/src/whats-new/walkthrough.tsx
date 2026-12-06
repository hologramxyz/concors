import { Check, Sparkles, X } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { Highlight } from "./model";
import { HighlightPreview } from "./previews";

export function Walkthrough({
  version,
  cards,
  onClose,
  returnFocus,
}: {
  version: string;
  cards: readonly Highlight[];
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}) {
  const [step, setStep] = useState(0);
  const primary = useRef<HTMLButtonElement>(null);
  const last = Math.max(0, cards.length - 1);
  const index = Math.min(step, last);
  const card = cards[index];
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
          event.preventDefault();
          primary.current?.focus();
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
          <Sparkles className="size-[18px] shrink-0 text-[color:var(--link)]" aria-hidden="true" />
          What’s new in v{version}
        </DialogTitle>
        {card && <HighlightPreview key={index} demo={card.demo} title={card.title} />}
        <div aria-live="polite" aria-atomic="true" className={card ? "min-h-[74px]" : undefined}>
          {card && (
            <>
              <span className="sr-only">
                Step {index + 1} of {cards.length}
              </span>
              <h2 className="mb-1 text-[24px] leading-tight font-semibold tracking-tight">
                {card.title}
              </h2>
            </>
          )}
          <DialogDescription className="text-sm leading-relaxed">
            {card?.body ?? "There are no featured changes for this release."}
          </DialogDescription>
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1 border-t pt-3">
          <div>
            {card && (
              <Button variant="ghost" className="text-muted-foreground" onClick={onClose}>
                Skip
              </Button>
            )}
          </div>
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
              <Button data-walkthrough-back="" variant="outline" onClick={() => move(index - 1)}>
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
  onOpen: () => void;
  onDismiss: () => void;
}) {
  return (
    <aside
      aria-label="Concors update"
      className="fixed right-4 bottom-4 z-40 flex max-w-[calc(100%-2rem)] items-center gap-1.5 rounded-xl border border-input bg-popover py-2 pr-2 pl-3 text-ui text-popover-foreground shadow-lg sm:right-6 sm:bottom-6"
    >
      <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
      <span role="status" className="font-medium">
        Updated to v{version}
      </span>
      <span className="text-muted-foreground" aria-hidden="true">
        ·
      </span>
      <Button variant="ghost" onClick={onOpen}>
        What’s new
      </Button>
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
