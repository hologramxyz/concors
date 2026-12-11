import { cn } from "cn";
import { pickLine } from "./explanation";
import { SupervisorMark } from "./supervisor-look";

/**
 * The Supervisor's pick, set apart from what the agent said: a line of its own, led by the
 * Supervisor's avatar as its composer shows it, "My pick" muted and the choice in full ink. The
 * same under a question or a request in the Needs you popup, under a Supervisor update, and in its
 * status message, at the size of the text around it.
 */
export function PickLine({ pick, className }: { pick: string; className?: string }) {
  const choice = pickLine(pick).replace(/^My pick: /, "");
  return (
    <p
      data-supervisor-pick=""
      className={cn("flex shrink-0 items-start gap-2 text-foreground", className)}
    >
      <span className="flex h-lh shrink-0 items-center">
        <SupervisorMark size={16} className="text-foreground" />
      </span>
      <span className="selectable min-w-0 break-words">
        <span className="text-muted-foreground">My pick:</span> {choice}
      </span>
    </p>
  );
}
