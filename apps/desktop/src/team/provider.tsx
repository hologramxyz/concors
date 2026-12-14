import type { ReactNode } from "react";
import { TeamContext, useTeamState } from "./state";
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
  onOpenSettings: () => void;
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
