import type { ReactNode } from "react";
import { TeamContext, useTeamState, useTeam } from "./state";
export function TeamProvider({
  user,
  personalKey,
  onOpen,
  onOpenSettings,
  children,
}: {
  user: string | null;
  personalKey: string | null;
  onOpen: () => void;
  onOpenSettings: (page: "team" | "usage" | "machines") => void;
  children: ReactNode;
}) {
  return (
    <TeamContext
      value={useTeamState({ user, personalKey, open: onOpen, openSettings: onOpenSettings })}
    >
      {children}
    </TeamContext>
  );
}

// The shared conversation components use the active room's data and commands.
// The account menu, team selection and daemon board stay outside this provider.
export function PersonalSpace({ children }: { children: ReactNode }) {
  const state = useTeam();
  return (
    <TeamContext value={{ ...state, team: state.solo, data: state.soloData, go: state.goSolo }}>
      {children}
    </TeamContext>
  );
}
