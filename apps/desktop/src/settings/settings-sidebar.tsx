import { ArrowLeft } from "lucide-react";
import { cn } from "cn";
import { NAV_ROW } from "@/components/ui/nav-row";
import { useWindowChrome } from "@/window/context";
import { SidebarNotice } from "@/notifications/provider";

import { SETTINGS_NAV_GROUPS, type SettingsPage } from "./navigation";

interface SettingsSidebarProps {
  readonly page: SettingsPage;
  readonly onBack: () => void;
  readonly onNavigate: (page: SettingsPage) => void;
  /** Pages with nothing to show for this organization, e.g. Billing when nothing is charged. */
  readonly hidden?: ReadonlySet<SettingsPage>;
}

export function SettingsSidebar({ page, onBack, onNavigate, hidden }: SettingsSidebarProps) {
  const windowChrome = useWindowChrome();
  return (
    <div className="sidebar-shell">
      <nav
        id="app-sidebar"
        aria-label="Settings"
        className="flex h-full w-(--sidebar-width) flex-col bg-sidebar text-ui text-sidebar-foreground"
      >
        {windowChrome.inset && (
          <div data-tauri-drag-region className="box-content h-11 shrink-0 pt-2" />
        )}
        <div className={cn("mx-2 flex h-9 items-center gap-1", !windowChrome.inset && "my-2")}>
          <button
            type="button"
            onClick={onBack}
            className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left font-medium hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            <ArrowLeft className="size-ds-icon-sm shrink-0" aria-hidden="true" />
            <span className="truncate">Back to app</span>
          </button>
        </div>

        <div className="px-4 pt-4 pb-3">
          <h1 className="text-sm font-semibold text-sidebar-accent-foreground">Settings</h1>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2 py-2">
          {SETTINGS_NAV_GROUPS.map((group) => ({
            ...group,
            items: group.items.filter((item) => !hidden?.has(item.page)),
          })).map((group) => (
            <section key={group.label} aria-labelledby={`settings-group-${group.label}`}>
              <h2
                id={`settings-group-${group.label}`}
                className="mb-1 px-2 text-xs font-medium tracking-wide text-muted-foreground"
              >
                {group.label}
              </h2>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = item.page === page;
                  return (
                    <li key={item.page}>
                      <button
                        type="button"
                        aria-current={active ? "page" : undefined}
                        onClick={() => onNavigate(item.page)}
                        className={cn(
                          NAV_ROW,
                          "w-full text-left",
                          active
                            ? "ds-row-selected font-medium"
                            : "hover:bg-sidebar-row-hover hover:text-sidebar-accent-foreground",
                        )}
                      >
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        <div className="shrink-0 pb-1">
          <SidebarNotice />
        </div>
      </nav>
    </div>
  );
}
