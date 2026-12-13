import { useEffect, useMemo } from "react";
import { api } from "@/auth/api";

// Send the leading edge immediately. Only a person editing the field renews the status.
// Serialize writes so a delayed start cannot arrive after the corresponding stop.
export function typingReporter(report: (active: boolean) => Promise<unknown>) {
  let last: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = Promise.resolve();
  function send(active: boolean) {
    pending = pending
      .then(async () => {
        await report(active);
      })
      .catch(() => {
        // Presence is optional. A missed stop expires on the server.
      });
  }
  function stop() {
    clearTimeout(timer);
    if (last !== null) send(false);
    last = null;
  }
  function edit(text: string) {
    if (!text.trim()) return stop();
    const now = Date.now();
    if (last === null || now - last >= 2000) {
      last = now;
      send(true);
    }
    clearTimeout(timer);
    timer = setTimeout(stop, 3500);
  }
  return { edit, stop };
}

export function useTyping(
  teamId: string,
  roomId: string,
  threadId: string | null,
  enabled: boolean,
) {
  const reporter = useMemo(
    () =>
      enabled
        ? typingReporter((active) =>
            api.teamCommand(teamId, { kind: "typing", roomId, threadId, active }),
          )
        : null,
    [teamId, roomId, threadId, enabled],
  );
  useEffect(() => {
    if (!reporter) return;
    const hide = () => {
      if (document.hidden) reporter.stop();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      reporter.stop();
    };
  }, [reporter]);
  return reporter;
}
