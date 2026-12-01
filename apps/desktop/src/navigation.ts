import {
  Activity,
  Clock,
  Webhook,
  FolderKanban,
  GitPullRequest,
  Settings,
  type LucideIcon,
} from "lucide-react";
import type { ComponentType } from "react";
import { SupervisorIcon } from "@/supervisor/bot-icon";

export type View =
  "supervisor" | "projects" | "resources" | "schedules" | "webhooks" | "pull-requests" | "settings";

export interface NavItem {
  readonly view: View;
  readonly label: string;
  readonly icon: LucideIcon | ComponentType<{ className?: string }>;
  /** Sections that exist in the navigation but have no UI yet. */
  readonly comingSoon?: boolean;
}

export const PRIMARY_NAV: readonly NavItem[] = [
  { view: "supervisor", label: "Supervisor", icon: SupervisorIcon },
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
