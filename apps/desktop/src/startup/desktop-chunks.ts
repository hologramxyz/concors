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

class ChunkBoundary extends Component<
  { children: ReactNode; retry: () => void },
  { failed: boolean }
> {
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
          onClick: () => {
            this.props.retry();
            this.setState({ failed: false });
          },
        },
        "Retry",
      ),
    );
  }
}

export function chunk<Props extends object>(
  load: (attempt: number) => Promise<ComponentType<Props>>,
) {
  let pending: Promise<ComponentType<Props>> | undefined;
  let loaded: ComponentType<Props> | undefined;
  let settled = false;
  let failed = false;
  let attempt = 0;
  const listeners = new Set<() => void>();
  const settle = () => {
    settled = true;
    for (const listener of listeners) listener();
  };
  const loadOnce = () =>
    (pending ??= load(attempt++).then(
      (component) => {
        loaded = component;
        settle();
        return component;
      },
      (error: unknown) => {
        failed = true;
        settle();
        throw new ChunkLoadError("Could not load desktop feature", { cause: error });
      },
    ));
  function preload() {
    // Suspense must see the same rejection when React replays a suspended render.
    if (failed) {
      failed = false;
      pending = undefined;
    }
    return loadOnce().then(
      () => undefined,
      () => undefined,
    );
  }
  const RenderChunk = (props: Props & Attributes) =>
    createElement(loaded ?? use(loadOnce()), props);
  return {
    Component: (props: Props & Attributes) =>
      createElement(ChunkBoundary, { children: createElement(RenderChunk, props), retry: preload }),
    ready: () => loaded !== undefined,
    settled: () => settled,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    preload,
  };
}

// A native import failure is memoized by URL for the life of the document.
async function importRetry<Module>(source: string, attempt: number): Promise<Module> {
  let path = source;
  if (import.meta.env.PROD) {
    const response = await fetch(`${import.meta.env.BASE_URL}assets/desktop-manifest.json`);
    if (!response.ok) throw new Error("Could not load desktop manifest");
    const manifest = (await response.json()) as Record<string, { file: string }>;
    const file = manifest[source]?.file;
    if (!file) throw new Error(`Missing desktop chunk: ${source}`);
    path = file;
  }
  return import(
    /* @vite-ignore */ `${import.meta.env.BASE_URL}${path}?retry=${attempt}`
  ) as Promise<Module>;
}

function feature<Module, Props extends object>(
  source: string,
  load: () => Promise<Module>,
  select: (module: Module) => ComponentType<Props>,
) {
  return chunk((attempt) => (attempt ? importRetry<Module>(source, attempt) : load()).then(select));
}

export const settings: ReturnType<typeof chunk<Parameters<typeof SettingsView>[0]>> = feature(
  "src/views/settings-view.tsx",
  () => import("@/views/settings-view"),
  (m) => m.SettingsView,
);
export const schedules = feature(
  "src/schedules/page.tsx",
  () => import("@/schedules/page"),
  (m) => m.SchedulesPage,
);
export const webhooks = feature(
  "src/webhooks/page.tsx",
  () => import("@/webhooks/page"),
  (m) => m.WebhooksPage,
);
export const pullRequests = feature(
  "src/pull-requests/page.tsx",
  () => import("@/pull-requests/page"),
  (m) => m.PullRequestsPage,
);
export const terminalPane = feature(
  "src/terminal/terminal-pane.tsx",
  () => import("@/terminal/terminal-pane"),
  (m) => m.TerminalPane,
);
export const fileTree = feature(
  "src/files/tree.tsx",
  () => import("@/files/tree"),
  (m) => m.FileTree,
);
const fileTabModule = () => import("@/files/file-tab");
export const fileTab = feature("src/files/file-tab.tsx", fileTabModule, (m) => m.FileTab);
export const fileTabLabel = feature("src/files/file-tab.tsx", fileTabModule, (m) => m.FileTabLabel);
const pageTabModule = () => import("@/files/page-tab");
export const pageTab = feature("src/files/page-tab.tsx", pageTabModule, (m) => m.PageTab);
export const pageTabLabel = feature("src/files/page-tab.tsx", pageTabModule, (m) => m.PageTabLabel);

export const teamPage = feature(
  "src/team/page.tsx",
  () => import("@/team/page"),
  (m) => m.TeamPage,
);

export const workspaceBotDock = feature(
  "src/team/page.tsx",
  () => import("@/team/page"),
  (m) => m.WorkspaceBotDock,
);

const routes = {
  teams: teamPage,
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
  // A page tab appears from a click in a chat: loading it then would suspend the workspace and
  // bring the chat back in front of the new tab.
  pageTab.preload();
  pageTabLabel.preload();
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
