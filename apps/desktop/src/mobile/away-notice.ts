import { connectionRefusal, type MobileState } from "@concors/client-core";
import type { ConnectionNotice } from "@/daemon/connection-notice";

/** How long a machine in use has been away: too short to mention, worth a word, or out of reach. */
export type Away = "briefly" | "reconnecting" | "unreachable";

/**
 * The one thing the phone says about a machine that is away, or null while there is nothing to.
 * `refusal` is what stopped the connection for good; `asked` is that something was just asked of
 * the machine, when even a short drop is worth mentioning.
 */
export function awayNotice(
  label: string,
  {
    phase,
    refusal,
    away,
    asked,
  }: { phase: MobileState["phase"]; refusal: string | null; away: Away; asked: boolean },
): ConnectionNotice | null {
  if (phase === "ready") return null;
  if (refusal !== null) return { kind: "revoked", text: refusal };
  if (away === "briefly" && !asked) return null;
  if (phase === "paused")
    return { kind: "offline", text: "This device is offline. Concors reconnects by itself." };
  return away === "unreachable"
    ? { kind: "unreachable", text: `Can't reach ${label}. Concors keeps retrying.` }
    : { kind: "reconnecting", text: `Reconnecting to ${label}…` };
}

/** What has stopped the connection until someone acts. A machine that is off is still awaited. */
export function lastingRefusal(
  host: Pick<MobileState, "phase" | "message" | "waitingForMachine">,
): string | null {
  return host.waitingForMachine ? null : connectionRefusal(host);
}
