import type { ComponentProps } from "react";
import { cn } from "cn";

import { fieldClass } from "./field";

/**
 * A checkbox or a radio: the native control at 16px in the action colour (ink, white in dark), with
 * the design system's focus ring. Native, so the system draws its shape and keyboard behaviour.
 */
const choiceClass =
  "size-ds-4 shrink-0 cursor-pointer accent-(--ds-action) outline-none focus-visible:ring-1 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50";

function Checkbox({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <input type="checkbox" data-slot="checkbox" className={cn(choiceClass, className)} {...props} />
  );
}

function Radio({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return <input type="radio" data-slot="radio" className={cn(choiceClass, className)} {...props} />;
}

/** A native select with the field's look (field.ts), 28 tall. */
function Select({ className, ...props }: ComponentProps<"select">) {
  return <select data-slot="select" className={cn(fieldClass, className)} {...props} />;
}

export { Checkbox, Radio, Select };
