import { useState } from "react";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { useTeam } from "./state";

/** Both setup and the sidebar open the same form, scoped to the current workspace. */
export function useCreateChannel() {
  const { user, activeTeam, home, solo, go, goSolo } = useTeam();
  const personal = !activeTeam && !!user && home.data?.personalSpaceId !== undefined;
  const available = !!activeTeam || personal;
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  async function createChannel() {
    if (!available || opening || !home.data) return false;
    setError("");
    if (activeTeam) {
      go("channel");
      return true;
    }
    if (!solo) {
      setOpening(true);
      try {
        const { id } = await api.ensurePersonalSpace();
        const current = home.resource.getSnapshot().data;
        if (!current) return false;
        home.resource.set({ ...current, personalSpaceId: id });
      } catch (err) {
        setError(describeAuthError(err));
        return false;
      } finally {
        setOpening(false);
      }
    }
    goSolo("channel");
    return true;
  }
  return { available, personal, opening, error, createChannel };
}
