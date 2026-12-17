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
          className="z-50 min-w-48 rounded-[calc(var(--radius)+(0.25rem+1px)*var(--concentric))] border bg-popover p-1 text-ui text-popover-foreground shadow-md"
        >
          {groups
            .filter((group) => group.length)
            .map((group, index) => (
              <ContextMenu.Group key={index}>
                {index > 0 && <ContextMenu.Separator className="-mx-1 my-1 h-px bg-border" />}
                {group.map(({ label, icon: Icon, keys, disabled, destructive, run }) => (
                  <ContextMenu.Item
                    key={label}
                    disabled={!!disabled}
                    // A name field opened now would lose the cursor as the menu closes.
                    onSelect={() => {
                      chosen.current = run;
                    }}
                    className={`flex items-center gap-2 rounded px-2 py-1.5 outline-none focus:bg-accent data-disabled:opacity-40 [&>svg]:size-4 ${destructive ? "text-destructive" : ""}`}
                  >
                    <Icon aria-hidden />
                    <span className="flex-1">{label}</span>
                    {keys && (
                      <span aria-hidden className="pl-4 text-xs text-muted-foreground">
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
