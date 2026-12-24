import { useCommand } from "@/shortcuts/context";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { MenuShortcutKeys } from "@/shortcuts/shortcut-keys";
import { RowMenuGroup, RowMenuSeparator } from "@/components/row-menu-sheet";
import { paneProfiles } from "./tab-profiles";
import { useTerminalProfiles } from "@/terminal/profiles-context";
import { Fragment, useContext, useRef, useState, type ReactNode } from "react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { ChevronDown, Globe, History, Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import type { PaneProfile } from "@concors/protocol";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { SplitButton, SplitButtonAction, SplitButtonMenu } from "@/components/ui/split-button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** "+" and its ⌄, as the empty project's one primary button or as quiet icons in the tab strip. */
const CreateTab = ({ children }: { children: ReactNode }) => (
  <SplitButton variant="default" size="xl">
    {children}
  </SplitButton>
);
const TabStripHalves = ({ children }: { children: ReactNode }) => (
  <div className="flex shrink-0 items-center">{children}</div>
);

// Off only for the moment a tab takes to be made, so it keeps its colours and dims as the rest do
// (styles.css holds it steady then).
const steady = "disabled:bg-action! disabled:text-on-action! disabled:opacity-40";

/**
 * The tab strip and sidebar share chat and terminal actions. The native browser belongs
 * to the project on screen, so only its tab strip can open one.
 */
export function NewTabItems({
  disabled = false,
  resumeDisabled = disabled,
  shortcuts = true,
  onCreate,
  onBrowser,
  onResume,
}: {
  disabled?: boolean;
  resumeDisabled?: boolean;
  /** Off for a project that is not on screen: the keys act on the one that is. */
  shortcuts?: boolean;
  onCreate: (profile: PaneProfile, terminalProfileId?: string) => void;
  onBrowser?: (() => void) | undefined;
  onResume?: (() => void) | undefined;
}) {
  const profiles = useTerminalProfiles();
  return (
    <>
      {paneProfiles(profiles.profiles).map(
        ({ id, profile, label, icon: Icon, terminalProfileId }) => (
          <Fragment key={id}>
            <DropdownMenuItem
              disabled={disabled}
              onSelect={() => onCreate(profile, profiles.supported ? terminalProfileId : undefined)}
            >
              <Icon className="size-ds-icon-md shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
              {shortcuts && profile === "chat" && <MenuShortcutKeys id="new-tab" />}
            </DropdownMenuItem>
            {profile === "chat" && <DropdownMenuSeparator />}
          </Fragment>
        ),
      )}
      {onBrowser && (
        <DropdownMenuItem disabled={disabled} onSelect={onBrowser}>
          <Globe className="size-ds-icon-md shrink-0" aria-hidden="true" />
          <span>Browser</span>
        </DropdownMenuItem>
      )}
      {onResume && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={resumeDisabled} onSelect={onResume}>
            <History className="size-ds-icon-md shrink-0" aria-hidden="true" />
            <span className="truncate">Resume a chat</span>
            {shortcuts && <MenuShortcutKeys id="resume-chat" />}
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}

export function NewTabMenu({
  disabled,
  onCreate,
  onBrowser,
  onResume,
  empty = false,
  keyboard = false,
  tabLimitReached = false,
  renderTrigger,
}: {
  disabled: boolean;
  onCreate: (profile: PaneProfile, terminalProfileId?: string) => void;
  onBrowser?: (() => void) | undefined;
  /** Offers the closed chats of this workspace next to the new ones. */
  onResume?: () => void;
  empty?: boolean;
  keyboard?: boolean;
  tabLimitReached?: boolean;
  renderTrigger?: (open: () => void) => ReactNode;
}) {
  const compact = useContext(CompactLayoutContext);
  const profiles = useTerminalProfiles();
  const triggerContainer = useRef<HTMLSpanElement>(null);
  const menuTransfersFocus = useRef(false);
  const createDisabled = disabled || tabLimitReached;
  const create = (profile: PaneProfile, terminalProfileId?: string) => {
    const id = profiles.supported ? terminalProfileId : undefined;
    onCreate(profile, id);
  };
  const [open, setOpen] = useState(false);
  // Like "+", the shortcut opens a tab on the start screen; small screens still choose first.
  useCommand("new-tab", keyboard && !disabled, () => {
    if (compact) setOpen(true);
    else if (!createDisabled) create("chat");
  });
  const restoreTriggerFocus = (event: Event) => {
    if (!compact || !renderTrigger) return;
    event.preventDefault();
    requestAnimationFrame(() => {
      if (!document.querySelector('[data-slot="dialog-content"][data-state="open"]'))
        // A trigger made of several buttons (the phone's tab strip) marks the one that opens it.
        (
          triggerContainer.current?.querySelector<HTMLElement>("[data-new-tab-trigger]") ??
          triggerContainer.current?.querySelector("button")
        )?.focus({ preventScroll: true });
    });
  };
  const Halves = empty ? CreateTab : TabStripHalves;
  return (
    <>
      {compact ? (
        <>
          {renderTrigger ? (
            <span ref={triggerContainer} className="contents">
              {renderTrigger(() => setOpen(true))}
            </span>
          ) : (
            <button
              className={empty ? buttonVariants({ size: "xl" }) : "mobile-icon"}
              aria-label={empty ? "Create a tab" : "New tab"}
              disabled={disabled}
              onClick={() => {
                setOpen(true);
              }}
            >
              <Plus className={empty ? undefined : "size-ds-icon-md"} />
              {empty && "Create a tab"}
            </button>
          )}
          <Dialog open={open} onOpenChange={setOpen}>
            {/* Desktop's "+" menu as a sheet: the chat, then everything that runs in a terminal,
                each under the label the phone's other sheets use, then resuming one. */}
            <DialogContent
              className="mobile-select-sheet mobile-row-sheet"
              aria-describedby={undefined}
              onCloseAutoFocus={restoreTriggerFocus}
            >
              <DialogHeader>
                <DialogTitle>New tab</DialogTitle>
              </DialogHeader>
              {createDisabled && !disabled && (
                <p role="status" className="text-sm text-muted-foreground">
                  This project has reached its 32-tab limit.
                </p>
              )}
              <div className="mobile-select-sheet-list">
                {(["Chat", "In a terminal"] as const).map((group) => (
                  <RowMenuGroup key={group} label={group}>
                    {paneProfiles(profiles.profiles)
                      .filter((item) => (item.profile === "chat") === (group === "Chat"))
                      .map(({ id, profile, label, icon: Icon, terminalProfileId }) => (
                        <button
                          key={id}
                          type="button"
                          aria-label={label}
                          disabled={createDisabled}
                          className="mobile-select-option disabled:opacity-50"
                          onClick={() => {
                            setOpen(false);
                            create(profile, terminalProfileId);
                          }}
                        >
                          <span className="mobile-select-icon">
                            <Icon aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1 truncate">{label}</span>
                        </button>
                      ))}
                  </RowMenuGroup>
                ))}
                {onBrowser && (
                  <button
                    type="button"
                    className="mobile-select-option"
                    disabled={disabled}
                    onClick={() => {
                      setOpen(false);
                      onBrowser();
                    }}
                  >
                    <span className="mobile-select-icon">
                      <Globe aria-hidden="true" />
                    </span>
                    <span>Browser</span>
                  </button>
                )}
                {onResume && (
                  <>
                    <RowMenuSeparator />
                    <button
                      type="button"
                      aria-label="Resume a chat"
                      disabled={createDisabled}
                      className="mobile-select-option disabled:opacity-50"
                      onClick={() => {
                        setOpen(false);
                        onResume();
                      }}
                    >
                      <span className="mobile-select-icon">
                        <History aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">Resume a chat</span>
                    </button>
                  </>
                )}
              </div>
            </DialogContent>
          </Dialog>
        </>
      ) : (
        // A split button: "+" opens a new tab on the start screen, and the ⌄ beside it lists every
        // way to start one.
        <Halves>
          <SidebarTooltip place="title-bar" content="New tab" shortcut="new-tab">
            {empty ? (
              <SplitButtonAction
                type="button"
                data-steady-while-creating
                disabled={createDisabled}
                onClick={() => create("chat")}
                className={steady}
              >
                <Plus />
                Create a tab
              </SplitButtonAction>
            ) : (
              <button
                type="button"
                aria-label="New tab"
                data-steady-while-creating
                disabled={createDisabled}
                onClick={() => create("chat")}
                className="rounded-l p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
              >
                <Plus className="size-ds-icon-sm" />
              </button>
            )}
          </SidebarTooltip>
          <DropdownMenu open={open} onOpenChange={setOpen}>
            <SidebarTooltip place="title-bar" content="New tab options">
              {empty ? (
                <DropdownMenuTrigger asChild>
                  <SplitButtonMenu
                    aria-label="New tab options"
                    data-steady-while-creating
                    disabled={disabled}
                    className={steady}
                  >
                    <ChevronDown aria-hidden="true" />
                  </SplitButtonMenu>
                </DropdownMenuTrigger>
              ) : (
                <DropdownMenuTrigger
                  aria-label="New tab options"
                  data-steady-while-creating
                  disabled={disabled}
                  className="self-stretch rounded-r px-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 data-[state=open]:bg-muted"
                >
                  <ChevronDown className="size-ds-icon-xs" aria-hidden="true" />
                </DropdownMenuTrigger>
              )}
            </SidebarTooltip>
            <DropdownMenuContent
              className="w-max max-w-[min(24rem,calc(100vw-16px))] min-w-72"
              // Near the window's right edge the menu would sit flush with it, and its border
              // (a ring drawn just outside the box) would fall off the window.
              collisionPadding={8}
              onCloseAutoFocus={(event) => {
                // The selected pane owns focus after selection.
                if (menuTransfersFocus.current) event.preventDefault();
                menuTransfersFocus.current = false;
              }}
            >
              <NewTabItems
                disabled={disabled}
                resumeDisabled={createDisabled}
                onCreate={(profile, terminalProfileId) => {
                  menuTransfersFocus.current = true;
                  create(profile, terminalProfileId);
                }}
                onBrowser={
                  onBrowser &&
                  (() => {
                    menuTransfersFocus.current = true;
                    onBrowser();
                  })
                }
                onResume={
                  onResume &&
                  (() => {
                    menuTransfersFocus.current = true;
                    onResume();
                  })
                }
              />
            </DropdownMenuContent>
          </DropdownMenu>
        </Halves>
      )}
    </>
  );
}
