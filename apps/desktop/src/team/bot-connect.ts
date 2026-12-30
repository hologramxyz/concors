/**
 * Whether New bot offers "Connect your bots" here. The dialog and the Bots panel both ask, so the
 * panel never promises Devin or Grok Bot where the dialog only has templates (signed out, say).
 */
export function canConnectBot(
  home:
    | { externalBots?: boolean | undefined; externalSharing?: boolean | undefined }
    | null
    | undefined,
  place: { personal: boolean; activeTeam: boolean; team: boolean },
): boolean {
  // A connected bot lives where it is created: Personal, or the team it can be shared in.
  const teamConnect = place.activeTeam && place.team && !!home?.externalSharing;
  return !!home?.externalBots && (place.personal ? !place.activeTeam || teamConnect : teamConnect);
}

/**
 * Whether New bot has templates here, or only bots to connect. One of the person's own can run on
 * their computer; a team's runs on Concors Cloud, which needs a model.
 */
export function canUseTemplates(
  home: { models: readonly unknown[] } | null | undefined,
  place: { personal: boolean; team: boolean },
): boolean {
  return place.personal || (place.team && !!home?.models.length);
}

// Explore uses the dock's permissions and opens the same dialog in the current workspace.
export interface AddBotAction {
  open: () => void;
  connects: boolean;
}

/** The bots whose name has what was typed in Search bots. */
export function matchBots<T extends { name: string }>(entries: T[], query: string) {
  const term = query.trim().toLowerCase();
  return entries.filter((entry) => entry.name.toLowerCase().includes(term));
}
