import { EmptyState } from "@/components/ui/empty-state";
import * as React from "react";
import { Command as CommandPrimitive } from "cmdk";
import { cn } from "cn";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { SearchIcon, CheckIcon } from "lucide-react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { EdgeFade } from "./edge-fade";

function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-hidden bg-popover text-popover-foreground",
        className,
      )}
      {...props}
    />
  );
}

function CommandDialog({
  title = "Command Palette",
  children,
  className,
  showCloseButton = true,
  skipExitAnimation = false,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof Dialog> & {
  title?: string;
  className?: string;
  showCloseButton?: boolean;
  skipExitAnimation?: boolean;
  onOpenAutoFocus?: React.ComponentProps<typeof DialogContent>["onOpenAutoFocus"];
  onCloseAutoFocus?: React.ComponentProps<typeof DialogContent>["onCloseAutoFocus"];
}) {
  const compact = React.useContext(CompactLayoutContext);
  return (
    <Dialog {...props}>
      <DialogContent
        className={cn("overflow-hidden", compact && "mobile-search-drawer", className)}
        showCloseButton={compact || showCloseButton}
        skipExitAnimation={skipExitAnimation}
        aria-describedby={undefined}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function CommandInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <div data-slot="command-input-wrapper" className="shrink-0 pb-2">
      <InputGroup className="h-11! rounded-ds-sm! shadow-none! *:data-[slot=input-group-addon]:pl-3!">
        <CommandPrimitive.Input
          data-slot="command-input"
          className={cn(
            "w-full text-base outline-hidden disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
          {...props}
        />
        <InputGroupAddon>
          <SearchIcon className="size-ds-icon-md shrink-0 opacity-60" />
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
}

function CommandList({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.List>) {
  const scroller = React.useRef<HTMLDivElement>(null);
  return (
    <EdgeFade scroller={scroller}>
      <CommandPrimitive.List
        ref={scroller}
        data-slot="command-list"
        className={cn(
          "chat-scroll max-h-[min(60dvh,32rem)] min-h-0 scroll-py-1 overflow-x-hidden overflow-y-auto overscroll-contain outline-none",
          className,
        )}
        {...props}
      />
    </EdgeFade>
  );
}

function CommandEmpty({ title }: { title: string }) {
  return (
    <CommandPrimitive.Empty data-slot="command-empty">
      <EmptyState compact title={title} />
    </CommandPrimitive.Empty>
  );
}

/**
 * A group of results, set apart from the one above by the menus' divider (a 1px line at the faint
 * border token, 4px above and below, above the group's label). Drawn by the group itself: a
 * separator is not allowed inside a listbox.
 */
function CommandGroup({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        "overflow-hidden p-ds-1 text-foreground **:[[cmdk-group-heading]]:px-ds-2 **:[[cmdk-group-heading]]:py-[6px] **:[[cmdk-group-heading]]:text-sm **:[[cmdk-group-heading]]:leading-[20px] **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground [[data-slot=command-group]:not([hidden])~&]:pt-0 [[data-slot=command-group]:not([hidden])~&]:before:mb-ds-1 [[data-slot=command-group]:not([hidden])~&]:before:block [[data-slot=command-group]:not([hidden])~&]:before:h-px [[data-slot=command-group]:not([hidden])~&]:before:bg-border-default",
        className,
      )}
      {...props}
    />
  );
}

function CommandSeparator({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Separator>) {
  return (
    <CommandPrimitive.Separator
      data-slot="command-separator"
      className={cn("my-ds-1 h-px bg-border-default", className)}
      {...props}
    />
  );
}

function CommandItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        "group/command-item relative flex min-h-(--ds-size-menu-item) cursor-pointer flex-wrap items-center gap-3 rounded-ds-sm px-ds-2 py-[6px] text-sm leading-[20px] outline-hidden select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-[selected=true]:bg-muted data-selected:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-ds-icon-sm data-selected:*:[svg]:text-foreground",
        className,
      )}
      {...props}
    >
      {children}
      <CheckIcon className="ml-auto opacity-0 group-has-data-[slot=command-shortcut]/command-item:hidden group-data-[checked=true]/command-item:opacity-100" />
    </CommandPrimitive.Item>
  );
}

function CommandShortcut({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="command-shortcut"
      className={cn(
        "ml-auto text-sm tracking-normal text-muted-foreground group-data-selected/command-item:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
};
