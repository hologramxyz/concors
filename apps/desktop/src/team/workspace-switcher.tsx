import { TeamLogo } from "./team-profile";
import { useFleet } from "@/machines/fleet-context";
import { Check, ChevronsUpDown, Monitor, Settings2, UserRound, Users } from "lucide-react";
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
  const { user, home, activeTeam, switchWorkspace, openSettings } = useTeam();
  const fleet = useFleet();
  const name = activeTeam?.name ?? "Personal";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-ui font-semibold hover:bg-sidebar-accent"
        aria-label={`Workspace: ${name}`}
      >
        {activeTeam ? <TeamLogo team={activeTeam} /> : <UserRound className="size-4 shrink-0" />}
        <span className="truncate">{name}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuItem onSelect={() => switchWorkspace(null)}>
          <UserRound /> Personal {!activeTeam && <Check className="ml-auto" />}
        </DropdownMenuItem>
        {user &&
          home.data?.teams.map((t) => (
            <DropdownMenuItem key={t.id} onSelect={() => switchWorkspace(t.id)}>
              <TeamLogo team={t} />
              <span className="truncate">{t.name}</span>
              {activeTeam?.id === t.id && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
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
