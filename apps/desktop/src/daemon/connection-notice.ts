import type { DaemonConnectionHandle } from "./use-daemon-connection";

export interface ConnectionNotice {
  /** "offline" is this device having no network, which asking the machine again cannot mend. */
  readonly kind: "reconnecting" | "unreachable" | "revoked" | "offline";
  readonly text: string;
}

/**
 * The one thing to say about a machine that is away, or null while there is nothing to. `refused`
 * is that something was just asked of it: a drop too short to mention is worth mentioning then.
 */
export function connectionNotice(
  label: string,
  { link, error, failed }: Pick<DaemonConnectionHandle, "link" | "error" | "failed">,
  refused: boolean,
): ConnectionNotice | null {
  if (error === "Access revoked") return { kind: "revoked", text: error };
  if (error !== null || (link === "offline" && failed))
    return { kind: "unreachable", text: `Can't reach ${label}. Concors keeps retrying.` };
  if (link === "reconnecting" || refused)
    return { kind: "reconnecting", text: `Reconnecting to ${label}…` };
  return null;
}
