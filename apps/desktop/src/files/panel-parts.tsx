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
        className={pressed ? "bg-fill-active text-fg-primary" : undefined}
        onClick={onClick}
      >
        <Icon className="size-ds-icon-sm" />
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
        "mx-ds-2 mb-ds-2 flex shrink-0 gap-0.5 rounded-ds-md bg-(--ds-segmented-track) p-0.5 text-ui",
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
            "flex h-(--ds-size-control-sm) flex-1 cursor-pointer items-center justify-center gap-ds-2 rounded-ds-pill outline-none focus-visible:ring-1 focus-visible:ring-focus",
            changed === value
              ? "bg-(--ds-segmented-thumb) text-(--ds-segmented-thumb-ink)"
              : "text-fg-secondary hover:text-fg-primary",
          )}
        >
          {value ? "Changed" : "All files"}
          {value && count !== "0" && (
            <span className="text-xs tabular-nums opacity-70">{count}</span>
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
      className="mx-ds-2 mb-ds-1 flex min-h-(--ds-size-control) shrink-0 items-center gap-ds-1 px-ds-1 text-ui text-fg-secondary"
    >
      <button type="button" onClick={() => onEnter("")} className={cn(crumb, "shrink-0")}>
        <ArrowLeft aria-hidden className="size-ds-icon-xs shrink-0" />
        All folders
      </button>
      <ol className="m-0 flex min-w-0 list-none items-center gap-1 p-0">
        {names.map((name, index) => {
          const last = index === names.length - 1;
          return (
            <li key={index} className={cn("flex min-w-0 items-center gap-1", last && "shrink-0")}>
              <span aria-hidden>/</span>
              {last ? (
                <span aria-current="page" className="max-w-[140px] truncate text-fg-primary">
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
  "flex min-w-0 cursor-pointer items-center gap-ds-1 rounded-ds-sm px-0.5 outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus";
