import {
  Activity,
  Clock,
  Webhook,
  FolderKanban,
  GitPullRequest,
  ListChecks,
  Settings,
  type LucideIcon,
} from "lucide-react";

export type View =
  | "overview"
  | "projects"
  | "resources"
  | "schedules"
  | "webhooks"
  | "pull-requests"
  | "settings"
  /** A direct message conversation (direct-messages/), reached from its sidebar section. */
  | "messages"
  /** A channel (channels/), reached from its sidebar section. */
  | "channel"
  /** Browse channels: the team's public channels. */
  | "browse-channels"
  /** A chat opened from its watch link (team/open-watch-link.ts), outside a conversation. */
  | "watch";

export interface NavItem {
  readonly view: View;
  readonly label: string;
  readonly icon: LucideIcon;
  /** Sections that exist in the navigation but have no UI yet. */
  readonly comingSoon?: boolean;
}

export const PRIMARY_NAV: readonly NavItem[] = [
  { view: "overview", label: "Overview", icon: ListChecks },
  { view: "schedules", label: "Schedules", icon: Clock },
  { view: "webhooks", label: "Webhooks", icon: Webhook },
  { view: "pull-requests", label: "Pull requests", icon: GitPullRequest },
  { view: "projects", label: "Workspaces", icon: FolderKanban },
  { view: "resources", label: "Resources", icon: Activity },
];

export const SETTINGS_NAV: NavItem = {
  view: "settings",
  label: "Settings",
  icon: Settings,
};

export const ALL_NAV: readonly NavItem[] = [...PRIMARY_NAV, SETTINGS_NAV];

export function navItemFor(view: View): NavItem {
  return ALL_NAV.find((item) => item.view === view) ?? SETTINGS_NAV;
}
