import { workspaceScope } from "./workspace-scope";
import { TeamLogo } from "./team-profile";
import { useFleet } from "@/machines/fleet-context";
import { Check, ChevronDown, Monitor, Settings2, UserRound, Users } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTeam } from "./state";

export function WorkspaceSwitcher({
  machines,
  resources,
}: {
  machines: (id?: string) => void;
  resources: () => void;
}) {
  const { user, home, activeTeam, openSettings } = useTeam();
  const fleet = useFleet();
  const name = activeTeam?.name ?? "Personal";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex h-(--ds-sidebar-row-height) min-w-0 flex-1 items-center gap-ds-2 rounded-(--ds-sidebar-row-radius) px-ds-2 text-ui font-medium text-fg-primary transition-colors duration-(--ds-motion-duration-fast) outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus data-[state=open]:bg-fill-active"
        aria-label={`Workspace: ${name}`}
      >
        {activeTeam ? (
          <TeamLogo team={activeTeam} />
        ) : (
          <UserRound className="size-ds-icon-sm shrink-0" />
        )}
        <span className="truncate">{name}</span>
        <ChevronDown className="size-ds-icon-xs shrink-0 text-fg-secondary" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 max-w-[90vw]">
        <WorkspaceChoices />
        {!!home.data?.teams.length && (
          <p className="px-ds-2 py-ds-2 text-xs leading-relaxed text-fg-secondary">
            {workspaceScope}
          </p>
        )}
        <DropdownMenuSeparator />
        {user && (
          <DropdownMenuItem onSelect={openSettings}>
            <Users />
            Manage teams
          </DropdownMenuItem>
        )}
        {fleet?.unavailable.map((m) => (
          <DropdownMenuItem key={m.id} onSelect={() => machines(m.id)}>
            <Monitor />
            <span className="truncate">{m.label}</span>
            <span className="ml-auto shrink-0 ds-sidebar-meta text-fg-secondary">{m.status}</span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={() => machines()}>
          <Monitor />
          Manage machines
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={resources}>
          <Settings2 />
          Resources
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function WorkspaceChoices() {
  const { user, home, activeTeam, switchWorkspace } = useTeam();
  return (
    <>
      <DropdownMenuItem onSelect={() => switchWorkspace(null)}>
        {/* As wide as the teams' logos below, so the icons and the names line up. */}
        <span className="grid size-ds-4 shrink-0 place-items-center">
          <UserRound />
        </span>
        Personal
        {!activeTeam && <Check className="ml-auto" />}
      </DropdownMenuItem>
      {user &&
        home.data?.teams.map((t) => (
          <DropdownMenuItem key={t.id} onSelect={() => switchWorkspace(t.id)}>
            <TeamLogo team={t} size={16} />
            <span className="truncate">{t.name}</span>
            {activeTeam?.id === t.id && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
    </>
  );
}
