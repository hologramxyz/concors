import type { ComponentProps } from "react";
import { Check } from "lucide-react";
import { cn } from "cn";

/**
 * A checkbox or a radio: the native input, 16px, drawn by the design system so that unchecked it
 * has the field outline (3:1 on any surface, as a field's) and checked it fills with the action
 * colour (ink, white in dark) around a check or a dot in the on-action colour. Still the native
 * input, so its role, label and keyboard behaviour are the browser's.
 */
const box =
  "peer size-ds-4 shrink-0 cursor-pointer appearance-none border border-border-field bg-fill-control transition-colors duration-(--ds-motion-duration-hover) outline-none checked:border-action checked:bg-action hover:not-checked:bg-fill-active focus-visible:ring-1 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed";
const wrap =
  "relative inline-grid size-ds-4 shrink-0 place-items-center has-disabled:opacity-(--ds-opacity-40) *:col-start-1 *:row-start-1";

function Checkbox({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <span data-slot="checkbox" className={cn(wrap, className)}>
      <input type="checkbox" className={cn(box, "rounded-ds-xs")} {...props} />
      <Check
        aria-hidden="true"
        className="pointer-events-none invisible size-ds-icon-xs text-on-action peer-checked:visible"
      />
    </span>
  );
}

function Radio({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <span data-slot="radio" className={cn(wrap, className)}>
      <input type="radio" className={cn(box, "rounded-full")} {...props} />
      <span
        aria-hidden="true"
        className="pointer-events-none invisible size-ds-2 rounded-full bg-on-action peer-checked:visible"
      />
    </span>
  );
}

export { Checkbox, Radio };
