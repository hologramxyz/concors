import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Popover } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import type { NativeIcon } from "@concors/client-core";
import { useNativeSurface } from "@/components/native-surface";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export interface MobileSelectOption {
  value: string;
  label: ReactNode;
  /** Plain text for typeahead and native controls when the visible label contains markup. */
  textValue?: string;
  icon?: ReactNode;
  /** A short tag right after the label, as a neutral badge: "Personal". */
  tag?: string;
  description?: string;
  /** A status dot or short muted label at the end of the row, before the check mark. */
  trailing?: ReactNode;
  /** The name screen readers hear, when the row shows less than that in words. */
  accessibleName?: string;
  disabled?: boolean;
}

const optionText = (option: MobileSelectOption) =>
  option.textValue ??
  (typeof option.label === "string" ? option.label : (option.accessibleName ?? ""));

/** Shared selection behavior for phone drawers and compact inline popovers. */
export function MobileSelect({
  label,
  sheetDescription,
  value,
  onValueChange,
  groups,
  placeholder,
  className = "",
  selectedLabel,
  hierarchy = false,
  presentation = "popover",
  disabled = false,
  actions = [],
  nativeIcon,
  nativeMark,
}: {
  label: string;
  sheetDescription?: string | undefined;
  value: string;
  onValueChange(value: string): void;
  groups: { label?: string; options: MobileSelectOption[] }[];
  placeholder?: string;
  className?: string;
  selectedLabel?: ReactNode;
  hierarchy?: boolean;
  presentation?: "popover" | "sheet";
  disabled?: boolean;
  actions?: { label: string; icon?: ReactNode; onSelect: () => void }[];
  nativeIcon?: NativeIcon;
  nativeMark?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const content = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const typeahead = useRef({ text: "", time: 0 });
  const selected = groups.flatMap((group) => group.options).find((item) => item.value === value);
  const native = useNativeSurface(
    trigger,
    {
      kind: "button",
      icon: nativeIcon ?? "chevron",
      label,
      title: (selected ? optionText(selected) : undefined) ?? placeholder ?? label,
      mark: nativeMark,
      disabled,
    },
    (event) => {
      if (event.kind === "press" && event.control === "activate" && !disabled)
        trigger.current?.click();
    },
    !!nativeIcon,
  );
  const focusSelection = (event: Event) => {
    const current = content.current;
    const option =
      current?.querySelector<HTMLElement>('[aria-selected="true"]:not(:disabled)') ??
      current?.querySelector<HTMLElement>('[role="option"]:not(:disabled)');
    if (option) {
      event.preventDefault();
      option.focus({ preventScroll: true });
      option.scrollIntoView({ block: "nearest" });
    }
  };
  const navigate = (event: KeyboardEvent<HTMLElement>) => {
    const options = [
      ...(content.current?.querySelectorAll<HTMLElement>('[role="option"]:not(:disabled)') ?? []),
    ];
    const index = options.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    if (event.key === "ArrowDown") next = options[(index + 1) % options.length];
    else if (event.key === "ArrowUp") next = options[(index - 1 + options.length) % options.length];
    else if (event.key === "Home") next = options[0];
    else if (event.key === "End") next = options.at(-1);
    else if (
      event.key.length === 1 &&
      event.key !== " " &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const now = Date.now();
      typeahead.current = {
        text:
          (now - typeahead.current.time < 700 ? typeahead.current.text : "") +
          event.key.toLowerCase(),
        time: now,
      };
      next = [...options.slice(index + 1), ...options.slice(0, index + 1)].find((option) =>
        option.dataset["label"]?.toLowerCase().startsWith(typeahead.current.text),
      );
    }
    if (next) {
      event.preventDefault();
      next.focus();
    }
  };
  const button = (
    <button
      ref={trigger}
      type="button"
      disabled={disabled}
      role="combobox"
      aria-haspopup={presentation === "sheet" ? "dialog" : "listbox"}
      aria-label={label}
      aria-controls={id}
      aria-expanded={open}
      data-value={value}
      data-native-surface={native || undefined}
      aria-hidden={native || undefined}
      tabIndex={native ? -1 : undefined}
      className={`mobile-select-trigger ${className}`}
      onKeyDown={(event) => {
        if (disabled) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          setOpen(true);
        }
      }}
    >
      {!selectedLabel && selected?.icon && (
        <span className="mobile-select-icon">{selected.icon}</span>
      )}
      <span className="min-w-0 truncate">{selectedLabel ?? selected?.label ?? placeholder}</span>
      <span className="mobile-select-chevron">
        <ChevronDown />
      </span>
    </button>
  );
  const items = groups.map((group, index) => (
    <div
      key={index}
      role="group"
      aria-labelledby={group.label ? `${id}-group-${index}` : undefined}
      className="mobile-select-group"
    >
      {group.label && (
        <div id={`${id}-group-${index}`} className="mobile-select-label">
          <span>{group.label}</span>
          {hierarchy && (
            <span className="mobile-pane-count">
              {group.options.length} {group.options.length === 1 ? "pane" : "panes"}
            </span>
          )}
        </div>
      )}
      {group.options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="option"
          disabled={option.disabled}
          aria-disabled={option.disabled || undefined}
          aria-label={option.accessibleName}
          aria-selected={value === option.value}
          tabIndex={value === option.value ? 0 : -1}
          data-value={option.value}
          data-label={optionText(option)}
          className="mobile-select-option disabled:opacity-50"
          onClick={() => {
            setOpen(false);
            onValueChange(option.value);
          }}
        >
          {option.icon && <span className="mobile-select-icon">{option.icon}</span>}
          <span className="min-w-0 flex-1">
            {option.label}
            {option.tag && (
              <Badge variant="secondary" className="ml-2 align-middle">
                {option.tag}
              </Badge>
            )}
            {option.description && (
              <span className="mobile-select-description">{option.description}</span>
            )}
          </span>
          {option.trailing && (
            <span className="flex shrink-0 items-center text-xs text-muted-foreground">
              {option.trailing}
            </span>
          )}
          {value === option.value ? (
            <Check className="size-ds-icon-sm shrink-0" />
          ) : (
            // Keeps what trails each row in one column, whichever row has the check mark.
            option.trailing && <span className="size-4 shrink-0" />
          )}
        </button>
      ))}
    </div>
  ));
  if (presentation === "sheet")
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>{button}</DialogTrigger>
        <DialogContent
          id={id}
          aria-describedby={undefined}
          className={`mobile-select-sheet ${hierarchy ? "mobile-workspace-sheet" : ""}`}
          onOpenAutoFocus={focusSelection}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            requestAnimationFrame(() => {
              const parent = document.querySelector(
                '[data-slot="dialog-content"][data-state="open"]',
              );
              const target = trigger.current;
              if (target && !target.closest("[inert]") && (!parent || parent.contains(target)))
                target.focus({ preventScroll: true });
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            {sheetDescription && <DialogDescription>{sheetDescription}</DialogDescription>}
          </DialogHeader>
          <div
            ref={content}
            role="listbox"
            aria-label={label}
            onKeyDown={navigate}
            className={`mobile-select-sheet-list ${hierarchy ? "mobile-pane-picker" : ""}`}
          >
            {items}
            {!groups.some((group) => group.options.length) && (
              <EmptyState compact title="No options" />
            )}
          </div>
          {actions.length > 0 && (
            <div className="mobile-account-actions border-t pt-3">
              {actions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    action.onSelect();
                  }}
                >
                  {action.icon}
                  {action.label}
                </button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    );
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{button}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={content}
          id={id}
          role="listbox"
          aria-label={label}
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className={`mobile-select-content ${hierarchy ? "mobile-pane-picker" : ""}`}
          onEscapeKeyDown={(event) => event.stopPropagation()}
          onOpenAutoFocus={focusSelection}
          onKeyDown={navigate}
        >
          {items}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
