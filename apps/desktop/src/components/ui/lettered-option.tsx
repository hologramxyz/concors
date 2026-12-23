import { cn } from "cn";

export const letteredOptionRow =
  "flex w-full min-w-0 items-start gap-ds-3 rounded-ds-sm p-ds-3 text-left outline-none transition-colors duration-(--ds-motion-duration-fast) focus-visible:border-focus disabled:pointer-events-none disabled:opacity-(--ds-opacity-40)";

export function OptionLetter({ index, selected }: { index: number; selected: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-[18px] shrink-0 items-center justify-center rounded-[4px] text-xs tabular-nums transition-colors duration-(--ds-motion-duration-fast)",
        selected ? "bg-action text-on-action" : "bg-fill-control text-fg-secondary",
      )}
    >
      {String.fromCharCode(65 + index)}
    </span>
  );
}
