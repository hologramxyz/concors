import {
  Activity,
  Network,
  Users,
  Clock,
  Webhook,
  FolderKanban,
  GitPullRequest,
  Settings,
  type LucideIcon,
} from "lucide-react";

export type View =
  | "teams"
  | "supervisor"
  | "projects"
  | "resources"
  | "schedules"
  | "webhooks"
  | "pull-requests"
  | "settings";

export interface NavItem {
  readonly view: View;
  readonly label: string;
  readonly icon: LucideIcon;
  /** Sections that exist in the navigation but have no UI yet. */
  readonly comingSoon?: boolean;
}

// Agents in the team took over from Supervisor, so it is no longer offered anywhere in the app;
// `?view=supervisor` still opens it. Schedules and Webhooks open inside Settings.
export const PRIMARY_NAV: readonly NavItem[] = [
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
  if (view === "teams") return { view, label: "Teams", icon: Users };
  if (view === "supervisor") return { view, label: "Supervisor", icon: Network };
  return ALL_NAV.find((item) => item.view === view) ?? SETTINGS_NAV;
}
