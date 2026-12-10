import type { OverviewGroup } from "./overview-model";

/**
 * What an empty Overview group says, in its List section or its Board column; with no chats at
 * all, Needs you says so for the whole page.
 */
export function groupEmptyWords(group: OverviewGroup, noChats: boolean): string {
  if (noChats && group === "Needs you") return "No chats yet";
  switch (group) {
    case "Needs you":
      return "Nothing needs you";
    case "Working":
      return "No chat is working";
    case "Ready for review":
      return "Nothing to review";
    default:
      return "Nothing finished yet";
  }
}
