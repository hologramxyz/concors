import { cn } from "cn";
import { pickLine } from "./explanation";
import { SupervisorMark } from "./supervisor-look";

/**
 * The Supervisor's pick, set apart from what the agent said: a line of its own, "My pick" muted and
 * the choice in full ink, at the size of the text around it. Under a Supervisor update it is led by
 * the Supervisor's avatar; the Needs you popup leaves that out (`avatar={false}`), since its
 * composer already shows the avatar just below.
 */
export function PickLine({
  pick,
  avatar = true,
  className,
}: {
  pick: string;
  avatar?: boolean;
  className?: string;
}) {
  const choice = pickLine(pick).replace(/^My pick: /, "");
  return (
    <p
      data-supervisor-pick=""
      className={cn("flex shrink-0 items-start gap-2 text-foreground", className)}
    >
      {avatar && (
        <span className="flex h-lh shrink-0 items-center">
          <SupervisorMark size={16} className="text-foreground" />
        </span>
      )}
      <span className="selectable min-w-0 break-words">
        <span className="text-muted-foreground">My pick:</span> {choice}
      </span>
    </p>
  );
}
