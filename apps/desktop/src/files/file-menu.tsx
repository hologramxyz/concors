import { useRef, type ReactElement } from "react";
import { ContextMenu } from "radix-ui";
import type { FileMenuItem } from "./file-menu-items";

/** One menu for the whole tree; `groups` are for the row that was pressed. */
export function FileMenu({
  groups,
  onOpening,
  onClosed,
  children,
}: {
  groups: FileMenuItem[][];
  /** Runs however the menu was opened, in time to set its groups. */
  onOpening(): void;
  /** Runs once the menu has let go of the focus, with the item that was chosen. */
  onClosed(chosen: (() => void) | null): void;
  children: ReactElement;
}) {
  const chosen = useRef<(() => void) | null>(null);
  return (
    <ContextMenu.Root onOpenChange={(open) => open && onOpening()}>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const run = chosen.current;
            chosen.current = null;
            onClosed(run);
          }}
          // The menu stays for its way out, so the key that shut it would go on to the panel.
          onKeyDown={(event) => {
            if (event.key === "Escape") event.stopPropagation();
          }}
          className="z-50 min-w-48 origin-(--radix-context-menu-content-transform-origin) rounded-ds-lg ds-glass p-ds-1 text-fg-primary duration-(--ds-motion-duration-quick) ease-ds-out motion-reduce:animate-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-98 data-closed:animate-out data-closed:duration-(--ds-motion-duration-quick-out) data-closed:fade-out-0 data-closed:zoom-out-98"
        >
          {groups
            .filter((group) => group.length)
            .map((group, index) => (
              <ContextMenu.Group key={index}>
                {index > 0 && (
                  <ContextMenu.Separator className="mx-0 my-ds-1 h-px bg-border-default" />
                )}
                {group.map(({ label, icon: Icon, keys, disabled, destructive, run }) => (
                  <ContextMenu.Item
                    key={label}
                    disabled={!!disabled}
                    // A name field opened now would lose the cursor as the menu closes.
                    onSelect={() => {
                      chosen.current = run;
                    }}
                    className={`flex min-h-(--ds-size-menu-item) cursor-pointer items-center gap-ds-2 rounded-ds-sm px-ds-2 py-[6px] text-sm leading-[20px] outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-(--ds-opacity-40) [&>svg]:size-ds-icon-sm ${destructive ? "text-status-danger focus:bg-status-danger-bg" : "focus:bg-accent focus:text-accent-foreground"}`}
                  >
                    <Icon aria-hidden />
                    <span className="flex-1">{label}</span>
                    {keys && (
                      <span aria-hidden className="pl-ds-4 text-xs text-fg-secondary">
                        {keys}
                      </span>
                    )}
                  </ContextMenu.Item>
                ))}
              </ContextMenu.Group>
            ))}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
