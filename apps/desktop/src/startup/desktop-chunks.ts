import {
  Component,
  createElement,
  use,
  type Attributes,
  type ComponentType,
  type ReactNode,
} from "react";
import type { WorkspaceSnapshot, WorkspaceTab } from "@concors/protocol";
import type { View } from "@/navigation";
import type { SettingsView } from "@/views/settings-view";
import { Button } from "@/components/ui/button";

class ChunkLoadError extends Error {}

class ChunkBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(error: unknown) {
    if (!(error instanceof ChunkLoadError)) throw error;
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return createElement(
      "div",
      { className: "flex items-center gap-2 p-3 text-sm", role: "alert" },
      "Could not load this feature.",
      createElement(
        Button,
        {
          variant: "outline",
          size: "sm",
          onClick: () => this.setState({ failed: false }),
        },
        "Retry",
      ),
    );
  }
}

export function chunk<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let pending: Promise<ComponentType<Props>> | undefined;
  let loaded: ComponentType<Props> | undefined;
  let settled = false;
  const listeners = new Set<() => void>();
  const settle = () => {
    settled = true;
    for (const listener of listeners) listener();
  };
  const loadOnce = () =>
    (pending ??= load().then(
      (component) => {
        loaded = component;
        settle();
        return component;
      },
      (error: unknown) => {
        pending = undefined;
        settle();
        throw new ChunkLoadError("Could not load desktop feature", { cause: error });
      },
    ));
  const RenderChunk = (props: Props & Attributes) =>
    createElement(loaded ?? use(loadOnce()), props);
  return {
    Component: (props: Props & Attributes) =>
      createElement(ChunkBoundary, { children: createElement(RenderChunk, props) }),
    ready: () => loaded !== undefined,
    settled: () => settled,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    preload: () =>
      loadOnce().then(
        () => undefined,
        () => undefined,
      ),
  };
}

export const settings: ReturnType<typeof chunk<Parameters<typeof SettingsView>[0]>> = chunk(() =>
  import("@/views/settings-view").then((m) => m.SettingsView),
);
export const schedules = chunk(() => import("@/schedules/page").then((m) => m.SchedulesPage));
export const webhooks = chunk(() => import("@/webhooks/page").then((m) => m.WebhooksPage));
export const pullRequests = chunk(() =>
  import("@/pull-requests/page").then((m) => m.PullRequestsPage),
);
export const terminalPane = chunk(() =>
  import("@/terminal/terminal-pane").then((m) => m.TerminalPane),
);
export const fileTree = chunk(() => import("@/files/tree").then((m) => m.FileTree));
export const fileTab = chunk(() => import("@/files/file-tab").then((m) => m.FileTab));
export const fileTabLabel = chunk(() => import("@/files/file-tab").then((m) => m.FileTabLabel));

const routes = {
  settings,
  schedules,
  webhooks,
  "pull-requests": pullRequests,
} satisfies Partial<Record<View, { preload(): void }>>;

export function preloadRoute(view: View) {
  const route = routes[view as keyof typeof routes];
  route?.preload();
  return route?.ready() ?? true;
}

export function preloadDesktopChunks() {
  for (const route of Object.values(routes)) route.preload();
  terminalPane.preload();
  fileTree.preload();
  fileTab.preload();
  fileTabLabel.preload();
}

export function tabHasTerminal(tab: WorkspaceTab | undefined) {
  return tab?.nodes.some((node) => node.kind === "pane" && node.profile !== "chat") ?? false;
}

export function selectedTabHasTerminal(workspace: WorkspaceSnapshot | null) {
  const selection = workspace?.selection;
  return tabHasTerminal(
    workspace?.projects
      .find((project) => project.id === selection?.projectId)
      ?.tabs.find((tab) => tab.id === selection?.tabId),
  );
}

const TERMINAL_RELOAD_HINT = "concors.selected-terminal";

export function preloadReloadedTerminal() {
  try {
    if (sessionStorage.getItem(TERMINAL_RELOAD_HINT)) terminalPane.preload();
  } catch {
    // The live workspace still determines whether a terminal is needed.
  }
}

export function rememberSelectedTerminal(hasTerminal: boolean) {
  try {
    if (hasTerminal) sessionStorage.setItem(TERMINAL_RELOAD_HINT, "1");
    else sessionStorage.removeItem(TERMINAL_RELOAD_HINT);
  } catch {
    // Storage is optional for preload hints.
  }
}
