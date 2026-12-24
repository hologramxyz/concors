/** Why a machine cannot be asked for an account's usage. */
export type UsageBlock = "offline" | "outdated";

/**
 * Says why no machine could be asked for an account's usage. A machine set up with the account
 * explains it; otherwise the account needs connecting somewhere that can answer.
 */
export function missingUsageReason(
  machines: readonly { name: string; holds: boolean; block: UsageBlock | null }[],
): string {
  const holders = machines.filter((machine) => machine.holds && machine.block);
  const outdated = holders.find((machine) => machine.block === "outdated");
  if (outdated) return `Update Concors on ${outdated.name} to see usage`;
  const offline = holders.find((machine) => machine.block === "offline");
  if (offline) return `${offline.name} is offline, so usage can't be read`;
  return "Connect this account to see session and weekly usage";
}
