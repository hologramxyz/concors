import { ArrowLeft, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";

export function ToolButton({
  label,
  icon: Icon,
  pressed,
  disabled,
  why,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  pressed?: boolean;
  /** Set for a button that can be unavailable, with what to do about it in `why`. */
  disabled?: boolean;
  why?: string;
  onClick(): void;
}) {
  return (
    <SidebarTooltip place="title-bar" disabled={disabled} content={disabled && why ? why : label}>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        className={pressed ? "bg-muted text-foreground" : undefined}
        onClick={onClick}
      >
        <Icon className="size-4" />
      </Button>
    </SidebarTooltip>
  );
}

/** All of the project's files, or only those git says changed. */
export function FilesSwitch({
  ready,
  changed,
  count,
  onChange,
}: {
  /** Until git has answered its place is kept, so that the tree does not move down then. */
  ready: boolean | null;
  changed: boolean;
  count: string;
  onChange(changed: boolean): void;
}) {
  return (
    <div
      role="group"
      aria-label="Files shown"
      className={cn(
        "mx-2 mb-2 flex shrink-0 gap-0.5 rounded-md bg-foreground/6 p-0.5 text-ui",
        !ready && "invisible",
      )}
    >
      {[false, true].map((value) => (
        <button
          key={String(value)}
          type="button"
          aria-pressed={changed === value}
          onClick={() => onChange(value)}
          className={cn(
            "flex h-[24px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
            changed === value && "bg-background text-foreground shadow-xs",
          )}
        >
          {value ? "Changed" : "All files"}
          {value && count !== "0" && (
            <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** Where the tree starts after going into a folder, and the way back out. */
export function FolderCrumbs({
  folder,
  onEnter,
}: {
  folder: string;
  onEnter(folder: string): void;
}) {
  const names = folder.split("/");
  return (
    <nav
      aria-label="Folder shown"
      className="mx-2 mb-1 flex min-h-[28px] shrink-0 items-center gap-1 px-1 text-ui text-muted-foreground"
    >
      <button type="button" onClick={() => onEnter("")} className={cn(crumb, "shrink-0")}>
        <ArrowLeft aria-hidden className="size-3.5 shrink-0" />
        All folders
      </button>
      <ol className="m-0 flex min-w-0 list-none items-center gap-1 p-0">
        {names.map((name, index) => {
          const last = index === names.length - 1;
          return (
            <li key={index} className={cn("flex min-w-0 items-center gap-1", last && "shrink-0")}>
              <span aria-hidden>/</span>
              {last ? (
                <span aria-current="page" className="max-w-[140px] truncate text-foreground">
                  {name}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onEnter(names.slice(0, index + 1).join("/"))}
                  className={crumb}
                >
                  <span className="truncate">{name}</span>
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
const crumb =
  "flex min-w-0 cursor-pointer items-center gap-1 rounded-sm px-0.5 outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring";
