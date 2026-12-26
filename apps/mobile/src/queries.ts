import { useQuery } from "@tanstack/react-query";
import { useAuth } from "./auth/provider";
import { api } from "./auth/runtime";

/** How soon a list that failed to load is asked for again. */
export const RECOVER_MS = 5_000;

export function useMachines() {
  const { me } = useAuth();
  const organizationId = me?.session.activeOrganizationId;
  return useQuery({
    queryKey: ["machines", me?.user.id, organizationId],
    // Bind the request as well as its cache key; a concurrent organization switch
    // must not put the server's new active-organization list under the old key.
    queryFn: () => api.listMachines(organizationId ? { organizationId } : undefined),
    enabled: !!me,
    // A failed load is asked again sooner, so its notice clears soon after the network is back.
    refetchInterval: (query) => (query.state.status === "error" ? RECOVER_MS : 15_000),
  });
}
export function useCapabilities() {
  const { me } = useAuth();
  return useQuery({
    queryKey: ["mobile-capabilities", me?.user.id],
    queryFn: () => api.getMobileCapabilities(),
    enabled: !!me,
    staleTime: 60_000,
  });
}
