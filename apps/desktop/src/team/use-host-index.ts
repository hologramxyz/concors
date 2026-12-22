import { useCallback, useEffect, useRef, useState } from "react";

// A machine belongs to the signed-in user. A workspace switch must never hide
// its other audiences or make an older request win over a stop/update.
export function useHostIndex<T>(user: string, fetchIndex: () => Promise<T>) {
  const [state, set] = useState<{ user: string; data: T | null }>();
  const request = useRef({ generation: 0 });
  const refresh = useCallback(async () => {
    if (!user) return;
    const generation = ++request.current.generation;
    const data = await fetchIndex().catch(() => null);
    if (request.current.generation === generation) set({ user, data });
  }, [user, fetchIndex]);
  useEffect(() => {
    if (!user) return;
    const control = request.current;
    let alive = true;
    let timer: number;
    async function poll() {
      await refresh();
      if (alive) timer = window.setTimeout(() => void poll(), 5000);
    }
    void poll();
    window.addEventListener("focus", refresh);
    return () => {
      alive = false;
      control.generation++;
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh, user]);
  return { data: state?.user === user ? state.data : undefined, refresh };
}
