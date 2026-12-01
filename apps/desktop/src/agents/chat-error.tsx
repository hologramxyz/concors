import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Collapse } from "./collapse";
import { failureWords } from "./failure-words";

/**
 * A chat's error line under its timeline, in the plain words its cards and step rows use
 * ("Stopped unexpectedly" and so on), with the error as it was given behind the chevron.
 */
export function ChatError({ error }: { error: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div role="alert" data-chat-error="" className="text-xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex max-w-full min-w-0 items-center gap-2 rounded-sm py-0.5 text-left text-destructive outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span data-failure-words="" className="min-w-0 truncate">
          {failureWords(error)}
        </span>
        <ChevronRight
          aria-hidden="true"
          className={`size-3 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
      </button>
      <Collapse open={open}>
        <p className="pt-1 break-words whitespace-pre-line text-muted-foreground">{error}</p>
      </Collapse>
    </div>
  );
}
