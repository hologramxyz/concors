import {
  Activity,
  Clock,
  ListChecks,
  Webhook,
  FolderKanban,
  GitPullRequest,
  MessageCircle,
  Settings,
  type LucideIcon,
} from "lucide-react";
import type { ComponentType } from "react";

export type View =
  | "overview"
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
  readonly icon: LucideIcon | ComponentType<{ className?: string }>;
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

/** The Supervisor's own page: its sidebar row sits under Overview's. */
export const SUPERVISOR_NAV: NavItem = {
  view: "supervisor",
  label: "Supervisor",
  icon: MessageCircle,
};

export const ALL_NAV: readonly NavItem[] = [...PRIMARY_NAV, SUPERVISOR_NAV, SETTINGS_NAV];

export function navItemFor(view: View): NavItem {
  return ALL_NAV.find((item) => item.view === view) ?? SETTINGS_NAV;
}
