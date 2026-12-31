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

// Explore uses the dock's permissions and opens the same dialog in the current workspace.
export interface AddBotAction {
  open: () => void;
  /** Opens the list of bots, which also offers New bot. */
  list: () => void;
  connects: boolean;
}
