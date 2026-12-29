import { buttonVariants } from "./ui/button";
import { AccountAvatar } from "./account-avatar";
import { useAccountImage } from "./use-account-image";
import { MobileAppDialog } from "./mobile-app";
import {
  ChevronsUpDown,
  ArrowRightLeft,
  LogIn,
  LogOut,
  MapIcon,
  UserRound,
  Settings,
  Smartphone,
  Sparkles,
  UserPlus,
  UsersRound,
} from "lucide-react";
import { useContext, useRef, useState, type ReactNode } from "react";
import { useNativeSurface } from "@/components/native-surface";
import { CompactLayoutContext } from "@/components/compact-layout";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

import { initialOf, type SignedInAuth } from "@/auth/auth-state";
import { WorkspaceChoices } from "@/team/workspace-switcher";
import { TeamContext } from "@/team/state";
import { MenuShortcutKeys } from "@/shortcuts/shortcut-keys";
import { startSetup } from "@/setup/store";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface AccountMenuProps {
  /** Null for a guest using this computer without an account. */
  readonly auth: SignedInAuth | null;
  readonly onSignOut: () => void;
  readonly onSignIn: () => void;
  readonly onOpenSettings: () => void;
  readonly onSettingsIntent?: () => void;
  readonly collapsed?: boolean;
  /** Setup works on the live workspace, so it cannot open while that is not loaded. */
  readonly canSetup?: boolean;
  readonly whatsNew?: { unread: boolean; open: (trigger: HTMLElement | null) => void } | undefined;
}

/** Sidebar footer: who is signed in, with settings and sign out, or the way to sign in. */
export function AccountMenu({
  auth,
  onSignOut,
  onSignIn,
  onOpenSettings,
  onSettingsIntent,
  collapsed = false,
  canSetup = true,
  whatsNew,
}: AccountMenuProps) {
  const compact = useContext(CompactLayoutContext);
  const team = useContext(TeamContext);
  const members = team?.data.data?.members;
  const [mobileAppOpen, setMobileAppOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const openingWhatsNew = useRef(false);
  const openingSection = useRef(false);
  if (compact)
    return <MobileAccountMenu auth={auth} onSignOut={onSignOut} onOpenSettings={onOpenSettings} />;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={trigger}
          title={!auth ? "Settings and account" : undefined}
          data-whats-new-account={whatsNew ? "" : undefined}
          className={
            !collapsed && !auth
              ? buttonVariants({ variant: "ghost", size: "icon-lg" })
              : `flex items-center rounded-md outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus aria-expanded:bg-fill-hover ${collapsed ? "sidebar-rail-control" : "w-full gap-ds-2 p-ds-2 text-left"}`
          }
          aria-label={
            auth ? `Account: ${auth.user.name}` : "Using this computer without an account"
          }
        >
          {auth ? (
            <AccountAvatar user={auth.user} githubEnabled />
          ) : (
            <Settings className="size-ds-icon-md shrink-0 text-fg-secondary" aria-hidden="true" />
          )}
          {!collapsed && auth && (
            <>
              <span className="min-w-0 flex-1 truncate text-ui font-medium">
                {auth.user.name}
                {/* The workspace the switcher shows: none in Personal. */}
                {team?.activeTeam && (
                  <span className="ml-ds-1 font-normal text-fg-secondary">
                    {team.activeTeam.name}
                  </span>
                )}
              </span>
              <ChevronsUpDown
                className="size-ds-icon-xs shrink-0 text-fg-secondary"
                aria-hidden="true"
              />
            </>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side="top"
          className="w-[calc(var(--sidebar-width)-16px)] max-w-[calc(100vw-16px)]"
          onCloseAutoFocus={(event) => {
            if (mobileAppOpen || openingWhatsNew.current || openingSection.current)
              event.preventDefault();
            openingWhatsNew.current = false;
            openingSection.current = false;
          }}
        >
          {auth && (
            <>
              <DropdownMenuLabel className="px-ds-2 py-[6px] text-sm font-normal text-fg-secondary">
                <span className="block truncate text-foreground">{auth.user.name}</span>
                <span className="block truncate" title={auth.user.email}>
                  {auth.user.email}
                </span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
            </>
          )}
          {auth && team?.home.data?.teams.length ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <ArrowRightLeft aria-hidden="true" />
                Switch workspace
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-(--radix-dropdown-menu-content-available-height) w-56 overflow-y-auto">
                <WorkspaceChoices />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : null}
          {auth && team?.activeTeam && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="truncate text-xs text-fg-secondary">
                {team.activeTeam.name}
              </DropdownMenuLabel>
              <DropdownMenuItem
                onSelect={() => {
                  openingSection.current = true;
                  team.openTeamSection("members");
                }}
              >
                <UsersRound aria-hidden="true" />
                Members
                {members && <span className="ml-auto text-fg-secondary">{members.length}</span>}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  openingSection.current = true;
                  team.openTeamSection("invite");
                }}
              >
                <UserPlus aria-hidden="true" />
                Invite people
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={team.openSettings}>
                <Settings aria-hidden="true" />
                Team settings
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem
            onSelect={onOpenSettings}
            onPointerEnter={onSettingsIntent}
            onPointerDown={onSettingsIntent}
            onFocus={onSettingsIntent}
          >
            <Settings aria-hidden="true" />
            Settings
            <MenuShortcutKeys id="settings" />
          </DropdownMenuItem>
          {auth && team?.user && team.home.data && !team.team && (
            <DropdownMenuItem onSelect={team.openSettings}>
              <UserPlus aria-hidden="true" />
              Create a team
            </DropdownMenuItem>
          )}
          <DiscoveryItems
            canSetup={canSetup}
            whatsNew={whatsNew}
            onOpenNews={() => {
              openingWhatsNew.current = true;
              whatsNew?.open(trigger.current);
            }}
          />
          <DropdownMenuItem onSelect={() => setMobileAppOpen(true)}>
            <Smartphone aria-hidden="true" />
            Get the iOS app
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={auth ? onSignOut : onSignIn}>
            {auth ? <LogOut aria-hidden="true" /> : <LogIn aria-hidden="true" />}
            {auth ? "Sign out" : "Sign in"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <MobileAppDialog open={mobileAppOpen} onOpenChange={setMobileAppOpen} returnFocus={trigger} />
    </>
  );
}

export function DiscoveryItems({
  canSetup,
  hideSetup = false,
  whatsNew,
  onOpenNews,
}: Pick<AccountMenuProps, "whatsNew"> & {
  canSetup: boolean;
  hideSetup?: boolean;
  onOpenNews: () => void;
}) {
  return (
    <>
      {!hideSetup && (
        <DropdownMenuItem disabled={!canSetup} onSelect={startSetup}>
          <MapIcon aria-hidden="true" />
          Set up Concors
        </DropdownMenuItem>
      )}
      {whatsNew && (
        <DropdownMenuItem onSelect={onOpenNews}>
          <Sparkles aria-hidden="true" />
          What’s new
          {whatsNew.unread && (
            <>
              <span className="ml-auto size-1.5 rounded-full bg-[var(--link)]" aria-hidden="true" />
              <span className="sr-only">Unread</span>
            </>
          )}
        </DropdownMenuItem>
      )}
    </>
  );
}

export function MobileAccountMenu({
  auth,
  onSignOut,
  onOpenSettings,
  organizationPicker,
  profile,
  onOpenProfile,
}: Omit<AccountMenuProps, "auth" | "onSignIn"> & {
  auth: SignedInAuth | null;
  organizationPicker?: ReactNode;
  profile?: { name: string; email: string; image?: string | null } | null;
  onOpenProfile?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const team = useContext(TeamContext);
  const person = auth?.user ?? profile;
  const name = person?.name || person?.email || "Your profile";
  const { src } = useAccountImage(person, !!auth);
  const trigger = useRef<HTMLButtonElement>(null);
  const native = useNativeSurface(
    trigger,
    {
      kind: "button",
      icon: "account",
      title: name,
      label: `Account: ${name}`,
      mark: person ? initialOf(person) : undefined,
      avatarUrl: src?.startsWith("https://") && src.length <= 2048 ? src : undefined,
      disabled: false,
    },
    (event) => {
      if (event.kind === "press" && event.control === "activate") trigger.current?.click();
    },
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        ref={trigger}
        className="mobile-account-trigger mobile-glass"
        aria-label={`Account: ${name}`}
        data-native-surface={native || undefined}
        aria-hidden={native || undefined}
        tabIndex={native ? -1 : undefined}
      >
        <AccountAvatar user={person} githubEnabled={!!auth} className="mobile-account-avatar" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <ChevronsUpDown className="size-ds-icon-sm text-fg-secondary" aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="mobile-account-drawer">
        <DialogHeader>
          <DialogTitle>Account</DialogTitle>
          <DialogDescription className="sr-only">
            Choose an organization, manage settings or disconnect.
          </DialogDescription>
        </DialogHeader>
        <div className="mobile-account-identity">
          <AccountAvatar user={person} githubEnabled={!!auth} className="mobile-account-avatar" />
          <div className="min-w-0">
            <p className="truncate font-medium">{person ? name : "Not signed in"}</p>
            {person && <p className="truncate text-sm text-muted-foreground">{person.email}</p>}
          </div>
        </div>
        {organizationPicker}
        <div className="mobile-account-actions">
          {onOpenProfile && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenProfile();
              }}
            >
              <UserRound aria-hidden="true" />
              {person ? "Your profile" : "Sign in"}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenSettings();
            }}
          >
            <Settings aria-hidden="true" />
            Settings
          </button>
          {auth && team?.user && team.home.data && (team.activeTeam || !team.team) && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                if (team.activeTeam) team.openTeamSection("invite");
                else team.openSettings();
              }}
            >
              <UserPlus aria-hidden="true" />
              {team.team ? "Invite people" : "Create a team"}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
          >
            <LogOut aria-hidden="true" />
            {auth ? "Sign out" : "Disconnect desktop"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
