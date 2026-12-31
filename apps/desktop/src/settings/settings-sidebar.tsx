import { useLayoutEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { ArrowLeft, Search } from "lucide-react";
import { cn } from "cn";
import { NAV_ROW } from "@/components/ui/nav-row";
import { useWindowChrome } from "@/window/context";
import { SidebarList } from "@/components/ui/sidebar-card";
import { SidebarNotice } from "@/notifications/provider";

import {
  SETTINGS_NAV_GROUPS,
  matchesSetting,
  settingsNavItemFor,
  type SettingsNavItem,
  type SettingsPage,
} from "./navigation";

interface SettingsSidebarProps {
  readonly page: SettingsPage;
  readonly onBack: () => void;
  readonly onNavigate: (page: SettingsPage) => void;
  /** Pages with nothing to show for this organization, e.g. Billing when nothing is charged. */
  readonly hidden?: ReadonlySet<SettingsPage>;
}

export function SettingsSidebar({ page, onBack, onNavigate, hidden }: SettingsSidebarProps) {
  const windowChrome = useWindowChrome();
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const selected = useRef<HTMLButtonElement>(null);
  // A search result can move below the fold when the unfiltered list returns.
  useLayoutEffect(() => {
    if (!query) selected.current?.scrollIntoView({ block: "nearest" });
  }, [page, query]);
  const visible = (item: SettingsNavItem) => !hidden?.has(item.page) && matchesSetting(item, query);
  const groups = SETTINGS_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(visible),
  })).filter((group) => group.items.length);
  const about = settingsNavItemFor("about");
  const first = groups[0]?.items[0] ?? (visible(about) ? about : undefined);
  const navigate = (target: SettingsPage) => {
    onNavigate(target);
    setSearch("");
  };
  const row = ({ page: target, icon: Icon, label }: SettingsNavItem) => (
    <button
      type="button"
      ref={target === page ? selected : undefined}
      aria-current={target === page ? "page" : undefined}
      onClick={() => navigate(target)}
      className={cn(
        NAV_ROW,
        "w-full text-left",
        target === page
          ? "ds-row-selected font-medium"
          : "hover:bg-sidebar-row-hover hover:text-sidebar-accent-foreground",
      )}
    >
      <Icon aria-hidden="true" />
      <span className="truncate">{label}</span>
    </button>
  );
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

        <h1 className="sr-only">Settings</h1>
        <div className="relative mx-ds-3 my-ds-2">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-ds-2 size-ds-icon-sm -translate-y-1/2 text-fg-secondary"
          />
          <Input
            type="search"
            size="lg"
            className="pl-ds-8"
            aria-label="Search settings"
            placeholder="Search settings"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape" && search) {
                event.stopPropagation();
                setSearch("");
              }
              if (event.key === "Enter" && query && first) navigate(first.page);
            }}
          />
        </div>
        <SidebarList className="space-y-ds-4 pt-ds-2" cards={<SidebarNotice />}>
          {!first && <EmptyState compact role="status" title="No matching settings" />}
          {groups.map((group) => (
            <section key={group.label} aria-label={group.label}>
              <h2 className="mb-ds-1 px-ds-2 text-xs font-medium text-fg-secondary">
                {group.label}
              </h2>
              <ul>
                {group.items.map((item) => (
                  <li key={item.page}>{row(item)}</li>
                ))}
              </ul>
            </section>
          ))}
        </SidebarList>
        {visible(about) && <div className="shrink-0 p-ds-2">{row(about)}</div>}
      </nav>
    </div>
  );
}
