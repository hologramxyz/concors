import { Activity, Settings2, UserRound, Users } from "lucide-react";
import { workspaceScope } from "@/team/workspace-scope";
import { useTeam } from "@/team/state";
import { MobileSelect } from "./select";

export function MobileWorkspacePicker({
  onOpenResources,
  onManageMachines,
}: {
  onOpenResources: () => void;
  onManageMachines: () => void;
}) {
  const { activeTeam, home, user, switchWorkspace, openSettings } = useTeam();
  return (
    <MobileSelect
      label="Workspace"
      sheetDescription={home.data?.teams.length ? workspaceScope : undefined}
      className="mobile-glass"
      nativeIcon="chevron"
      presentation="sheet"
      value={activeTeam?.id ?? "personal"}
      placeholder="Personal"
      onValueChange={(value) => {
        if (value !== (activeTeam?.id ?? "personal"))
          switchWorkspace(value === "personal" ? null : value);
      }}
      groups={[
        {
          options: [
            { value: "personal", label: "Personal", icon: <UserRound /> },
            ...(user ? (home.data?.teams ?? []) : []).map((t) => ({
              value: t.id,
              label: t.name,
              icon: <Users />,
            })),
          ],
        },
      ]}
      actions={[
        ...(user ? [{ label: "Manage teams", icon: <Users />, onSelect: openSettings }] : []),
        { label: "Resources", icon: <Activity />, onSelect: onOpenResources },
        { label: "Manage machines", icon: <Settings2 />, onSelect: onManageMachines },
      ]}
    />
  );
}
