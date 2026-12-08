import type { ReactNode } from "react";
import { TeamContext, useTeamState } from "./state";
export function TeamProvider({
  user,
  onOpen,
  children,
}: {
  user: string | null;
  onOpen: () => void;
  children: ReactNode;
}) {
  return <TeamContext value={useTeamState(user, onOpen)}>{children}</TeamContext>;
}
