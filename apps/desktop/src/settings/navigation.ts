import {
  Bell,
  ChartNoAxesColumn,
  Info,
  CreditCard,
  KeyRound,
  Keyboard,
  Palette,
  UserRound,
  UsersRound,
  Cloud,
  Users,
  Plug,
  Puzzle,
  Clock,
  Webhook,
  type LucideIcon,
} from "lucide-react";

export type SettingsPage =
  | "account"
  | "appearance"
  | "shortcuts"
  | "notifications"
  | "providers"
  | "mcp-servers"
  | "plugins"
  | "subscriptions"
  | "machines"
  | "billing"
  | "team"
  | "usage"
  | "schedules"
  | "webhooks"
  | "ssh-keys"
  | "about";

export interface SettingsNavItem {
  readonly page: SettingsPage;
  readonly label: string;
  readonly icon: LucideIcon;
}

export interface SettingsNavGroup {
  readonly label: string;
  readonly items: readonly SettingsNavItem[];
}

// Keep the phone's section picker independent of the desktop sidebar.
const pages = {
  account: ["Concors account", UserRound],
  appearance: ["Appearance", Palette],
  notifications: ["Notifications", Bell],
  shortcuts: ["Keyboard shortcuts", Keyboard],
  machines: ["Machines", Cloud],
  subscriptions: ["Agent accounts", Users],
  plugins: ["Plugins", Puzzle],
  "mcp-servers": ["Connected tools (MCP)", Plug],
  schedules: ["Schedules", Clock],
  webhooks: ["Webhooks", Webhook],
  team: ["Team", UsersRound],
  usage: ["Bot credits", ChartNoAxesColumn],
  billing: ["Billing & usage", CreditCard],
  "ssh-keys": ["SSH keys", KeyRound],
  about: ["About Concors", Info],
} as const satisfies Record<Exclude<SettingsPage, "providers">, readonly [string, LucideIcon]>;

function item(page: keyof typeof pages, label: string = pages[page][0]): SettingsNavItem {
  return { page, label, icon: pages[page][1] };
}

// Providers stays hidden while its installs and updates diverge from machine setup.
export function settingsNavItemFor(page: SettingsPage) {
  return item(page === "providers" ? "account" : page);
}

export const SETTINGS_NAV_GROUPS: readonly SettingsNavGroup[] = [
  { label: "Preferences", items: [item("appearance"), item("notifications"), item("shortcuts")] },
  {
    label: "Agents & tools",
    items: [item("machines"), item("subscriptions"), item("plugins"), item("mcp-servers")],
  },
  { label: "Automation", items: [item("schedules"), item("webhooks")] },
  {
    label: "Account & team",
    items: [item("account"), item("team"), item("billing"), item("ssh-keys")],
  },
];

export const MOBILE_SETTINGS_NAV_GROUPS: readonly SettingsNavGroup[] = [
  {
    label: "Personal",
    items: [
      item("account", "Account"),
      item("usage", "Usage"),
      item("appearance"),
      item("shortcuts", "Shortcuts"),
      item("notifications"),
    ],
  },
  {
    label: "Project",
    items: [
      item("machines"),
      item("team"),
      item("schedules"),
      item("webhooks"),
      item("subscriptions", "Subscriptions"),
      item("mcp-servers", "MCP servers"),
      item("plugins"),
      item("billing"),
      item("ssh-keys"),
    ],
  },
  { label: "App", items: [item("about", "About")] },
];

const keywords: Partial<Record<SettingsPage, string>> = {
  appearance: "theme dark light colors corners",
  shortcuts: "keybindings hotkeys",
  notifications: "alerts sounds",
  machines: "cloud local computer server",
  subscriptions: "subscriptions provider chatgpt claude codex",
  "mcp-servers": "mcp servers integrations",
  usage: "usage balance spending",
  billing: "bot credits balance spending payments invoices",
  account: "profile github sign in",
  about: "version updates",
};

export function matchesSetting({ page, label }: SettingsNavItem, query: string) {
  return [label, keywords[page]].some((text) => text?.toLowerCase().includes(query));
}
