import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";
import { cn } from "cn";

import { fieldClass, fieldSize, type FieldSize } from "./field";

// Radix keeps "" for "nothing chosen", so an option whose value is "" (None, Automatic) goes
// through a stand-in and comes back as "".
const EMPTY = "\u0000empty";
const toItem = (value: string) => (value === "" ? EMPTY : value);
const fromItem = (value: string) => (value === EMPTY ? "" : value);

/**
 * A select: the field's look (field.ts: md 28, radius 8, the fill inside a faint 1px edge) with a 14px
 * chevron, and its options in the dropdown menu's glass panel. Radix draws it, so the keyboard
 * works as a native select's: Space, Enter or the arrows open it, the arrows move, typing jumps to
 * an option, Enter picks, Escape closes.
 */
function Select({
  value,
  defaultValue,
  onValueChange,
  disabled,
  required,
  name,
  open,
  defaultOpen,
  onOpenChange,
  size = "md",
  placeholder,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof SelectPrimitive.Trigger>, "value" | "defaultValue" | "dir"> & {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  required?: boolean;
  name?: string;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  size?: FieldSize;
  placeholder?: React.ReactNode;
}) {
  return (
    <SelectPrimitive.Root
      {...(value !== undefined && { value: toItem(value) })}
      {...(defaultValue !== undefined && { defaultValue: toItem(defaultValue) })}
      {...(onValueChange && { onValueChange: (next: string) => onValueChange(fromItem(next)) })}
      {...(open !== undefined && { open })}
      {...(defaultOpen !== undefined && { defaultOpen })}
      {...(onOpenChange && { onOpenChange })}
      {...(disabled !== undefined && { disabled })}
      {...(required !== undefined && { required })}
      {...(name !== undefined && { name })}
    >
      <SelectPrimitive.Trigger
        data-slot="select"
        className={cn(
          fieldClass,
          fieldSize[size],
          "inline-flex cursor-pointer items-center justify-between gap-ds-2 text-left data-placeholder:text-fg-tertiary data-[state=open]:border-focus [&>span]:min-w-0 [&>span]:truncate",
          className,
        )}
        {...props}
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon asChild>
          <ChevronDown className="size-ds-icon-sm shrink-0 text-fg-secondary" aria-hidden="true" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          data-slot="select-content"
          position="popper"
          sideOffset={4}
          className="z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) origin-(--radix-select-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-ds-lg ds-glass p-ds-1 text-fg-primary duration-(--ds-motion-duration-menu-in) ease-ds-standard motion-reduce:animate-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-98 data-closed:animate-out data-closed:duration-(--ds-motion-duration-menu-out) data-closed:fade-out-0 data-closed:zoom-out-98"
        >
          <SelectPrimitive.Viewport>{children}</SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

/** One option: a menu row (32 tall) with a check after the chosen one. */
function SelectOption({
  value,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof SelectPrimitive.Item>, "value"> & { value: string }) {
  return (
    <SelectPrimitive.Item
      data-slot="select-option"
      value={toItem(value)}
      className={cn(
        "relative flex min-h-(--ds-size-menu-item) w-full cursor-pointer items-center gap-ds-2 rounded-ds-sm px-ds-2 py-[6px] text-sm leading-[20px] outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-(--ds-opacity-40)",
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      {/* The check's room is kept on every row, so the menu doesn't change width. */}
      <span className="pointer-events-none ml-auto box-content flex w-ds-icon-sm shrink-0 pl-ds-4">
        <SelectPrimitive.ItemIndicator>
          <Check className="size-ds-icon-sm" aria-hidden="true" />
        </SelectPrimitive.ItemIndicator>
      </span>
    </SelectPrimitive.Item>
  );
}

export { Select, SelectOption };
