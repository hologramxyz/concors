import { cn } from "cn";
import { useSupervisorName } from "./supervisor-identity";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { BotIcon } from "./bot-icon";
import { needsYouLine } from "./needs-you-rows";

/**
 * The round button with the Supervisor's avatar that opens its quick chat (its sheet on a phone),
 * on the elevated surface menus use. Its eyes blink, and glance while it works; a dot in the
 * Needs you colour says something waits on the person.
 */
export function SupervisorButton({
  ref,
  open,
  count,
  working,
  onClick,
  className,
}: {
  ref?: React.Ref<HTMLButtonElement>;
  open: boolean;
  count: number;
  working: boolean;
  onClick: () => void;
  /** Where it floats. */
  className: string;
}) {
  const name = useSupervisorName();
  return (
    <button
      ref={ref}
      type="button"
      aria-label={count ? `${name}, ${needsYouLine(count)}` : name}
      aria-expanded={open}
      data-supervisor-button=""
      onClick={onClick}
      className={cn(
        "z-30 flex size-14 items-center justify-center rounded-full bg-popover text-foreground shadow-lg ring-1 ring-foreground/10 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [@media(hover:none)]:hover:bg-popover",
        className,
      )}
    >
      <BotIcon
        shape="supervisor"
        animate
        working={working}
        className="size-[30px]"
        aria-hidden="true"
      />
      {count > 0 && (
        <span data-supervisor-button-dot="" className="absolute top-1 right-1 flex">
          <SidebarDot dot="attention" />
        </span>
      )}
    </button>
  );
}
