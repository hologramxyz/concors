import type { ReactNode } from "react";
import { TeamContext, useTeamState } from "./state";
export function TeamProvider({
  user,
  onOpen,
  onOpenSettings,
  children,
}: {
  user: string | null;
  onOpen: () => void;
  onOpenSettings: (page: "team" | "usage") => void;
  children: ReactNode;
}) {
  return (
    <TeamContext value={useTeamState({ user, open: onOpen, openSettings: onOpenSettings })}>
      {children}
    </TeamContext>
  );
}
