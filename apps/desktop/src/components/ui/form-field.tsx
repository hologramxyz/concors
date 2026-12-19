import * as React from "react";
import { cn } from "cn";

/** A field's label, also for a legend or a label that cannot sit in a Field: 14, medium. */
export const fieldLabel = "text-ui font-medium text-fg-primary";

/** Help or a field's own error, under its control: 12, muted; an error keeps the danger colour. */
export const fieldHelp = "text-xs text-fg-secondary";

/** Fields one under the other, 16 apart. A form adds it to what it already is. */
export const fieldStack = "grid min-w-0 grid-cols-1 content-start gap-ds-4";

/** Fields side by side where there is room, 16 apart both ways. */
export const fieldColumns = "grid min-w-0 grid-cols-1 gap-ds-4 sm:grid-cols-2";

/**
 * One field of a form: its label, 8, the control, then 4 and any help or error. The form stacks
 * them 16 apart (`fieldStack`, `fieldColumns`). The label wraps the control, which names it; help
 * and errors sit outside the label, so they are not read as part of the name.
 *
 * `group` is for what is not one labelled control: a set of buttons, a control with its own name.
 */
export function Field({
  label,
  labelId,
  optional = false,
  help,
  error,
  group = false,
  className,
  children,
}: {
  label: React.ReactNode;
  /** The label's id, for a control that names itself by it. */
  labelId?: string;
  /** Says "(optional)" after the label, quieter. */
  optional?: boolean;
  help?: React.ReactNode;
  error?: React.ReactNode;
  group?: boolean;
  className?: string | undefined;
  children: React.ReactNode;
}) {
  const Wrap = group ? "div" : "label";
  return (
    <div data-slot="field" className={cn("min-w-0", className)}>
      <Wrap className="grid min-w-0 grid-cols-1 gap-ds-2 text-ui">
        <span id={labelId} data-slot="field-label" className={fieldLabel}>
          {label}
          {optional && (
            <span aria-hidden="true" className="font-normal text-fg-secondary">
              {" "}
              (optional)
            </span>
          )}
        </span>
        {children}
      </Wrap>
      {help && <div className={cn("mt-ds-1", fieldHelp)}>{help}</div>}
      {error && <div className="mt-ds-1 text-xs text-status-danger empty:hidden">{error}</div>}
    </div>
  );
}
