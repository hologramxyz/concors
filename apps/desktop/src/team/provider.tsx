import type { ReactNode } from "react";
import { TeamContext, useTeamState } from "./state";
export function TeamProvider({
  user,
  onOpen,
  onOpenSettings,
  allowCheckout = true,
  children,
}: {
  user: string | null;
  onOpen: () => void;
  onOpenSettings: () => void;
  allowCheckout?: boolean;
  children: ReactNode;
}) {
  return (
    <TeamContext
      value={useTeamState({ user, open: onOpen, openSettings: onOpenSettings, allowCheckout })}
    >
      {children}
    </TeamContext>
  );
}
