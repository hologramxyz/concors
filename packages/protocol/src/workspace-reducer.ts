import {
  ARTIFACT_PIN_LIMIT,
  folderName,
  WorkspaceSnapshotSchema,
  type WorkspaceOperation,
  type WorkspaceSnapshot,
  type WorkspaceTab,
} from "./workspace.ts";
import { DEFAULT_TERMINAL_PROFILES, terminalProfileKind } from "./terminal-profiles.ts";
import { nextWorkspaceTabName } from "./tab-names.ts";

export class WorkspaceOperationError extends Error {
  override readonly name = "WorkspaceOperationError";
  readonly code: "CONFLICT" | "NOT_FOUND" | "INVALID_OPERATION" | "LIMIT_EXCEEDED";
  constructor(code: WorkspaceOperationError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

function requireValue<T>(value: T | undefined, label: string): T {
  if (value === undefined)
    throw new WorkspaceOperationError("NOT_FOUND", `${label} no longer exists`);
  return value;
}

/** A pane showing another machine's chat is a plain chat pane: no terminal, no CLI. */
function remoteChatPane(op: {
  profile: string;
  terminalProfileId?: string | undefined;
  remote?: unknown;
}): void {
  if (op.remote && (op.profile !== "chat" || op.terminalProfileId))
    throw new WorkspaceOperationError(
      "INVALID_OPERATION",
      "A chat from another machine opens in a chat pane",
    );
}

function closeTab(state: WorkspaceSnapshot, projectId: string, tabId: string): void {
  const project = requireValue(
    state.projects.find((p) => p.id === projectId),
    "Project",
  );
  const index = project.tabs.findIndex((tab) => tab.id === tabId);
  project.tabs = project.tabs.filter((tab) => tab.id !== tabId);
  if (state.selection?.tabId === tabId) {
    state.selection = {
      projectId,
      tabId: (project.tabs[index] ?? project.tabs[index - 1])?.id ?? null,
    };
  }
}

/** Validate the whole tree, including unreachable nodes, shared children, and cycles. */
export function validateLayout(tab: WorkspaceTab): void {
  const byId = new Map(tab.nodes.map((node) => [node.id, node]));
  const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visited.has(id))
      throw new WorkspaceOperationError(
        "INVALID_OPERATION",
        "Layout contains a cycle or shared child",
      );
    visited.add(id);
    const node = requireValue(byId.get(id), "Layout node");
    if (node.kind === "split") {
      visit(node.first);
      visit(node.second);
    }
  };
  visit(tab.root);
  if (visited.size !== tab.nodes.length)
    throw new WorkspaceOperationError(
      "INVALID_OPERATION",
      "Layout contains duplicate or unreachable nodes",
    );
}

/** Pure commands; neither rendering nor process creation belongs in this reducer. */
export function applyWorkspaceOperation(
  current: WorkspaceSnapshot,
  op: WorkspaceOperation,
): WorkspaceSnapshot {
  const state = WorkspaceSnapshotSchema.parse(current);
  const profiles = state.terminalProfiles ?? DEFAULT_TERMINAL_PROFILES;
  const selectedProfile = (profile: string, id?: string) => {
    if (!id) return {};
    const saved = requireValue(
      profiles.find((item) => item.id === id),
      "Terminal profile",
    );
    if (terminalProfileKind(saved.command) !== profile)
      throw new WorkspaceOperationError(
        "INVALID_OPERATION",
        "Terminal profile does not match the pane type",
      );
    return { terminalProfile: { ...saved, args: [...saved.args] } };
  };
  const allIds = new Set(
    state.projects.flatMap((p) => [
      p.id,
      ...p.tabs.flatMap((t) => [t.id, ...t.nodes.map((n) => n.id)]),
    ]),
  );
  const claim = (id: string): void => {
    if (allIds.has(id)) throw new WorkspaceOperationError("INVALID_OPERATION", "ID already exists");
    allIds.add(id);
  };
  if (op.kind === "terminal-profile.save" || op.kind === "terminal-profile.remove") {
    const id = op.kind === "terminal-profile.save" ? op.profile.id : op.profileId;
    const existing = profiles.find((item) => item.id === id);
    if ((existing?.version ?? null) !== op.expectedVersion)
      throw new WorkspaceOperationError(
        "CONFLICT",
        "This terminal profile changed on another client. Reopen it and try again.",
      );
    if (op.kind === "terminal-profile.save") {
      if (!existing && profiles.length >= 64)
        throw new WorkspaceOperationError(
          "LIMIT_EXCEEDED",
          "Maximum of 64 terminal profiles reached",
        );
      const saved = { ...op.profile, version: (existing?.version ?? -1) + 1 };
      state.terminalProfiles = existing
        ? profiles.map((item) => (item.id === id ? saved : item))
        : [...profiles, saved];
    } else {
      state.terminalProfiles = profiles.filter((item) => item.id !== id);
    }
  } else if (op.kind === "project.add") {
    claim(op.projectId);
    if (op.directoryMode !== "follow" && state.projects.some((p) => p.directory === op.directory))
      throw new WorkspaceOperationError("INVALID_OPERATION", "Directory is already registered");
    state.projects.push({
      id: op.projectId,
      name: op.name,
      directory: op.directory,
      ...(op.directoryMode ? { directoryMode: op.directoryMode } : {}),
      version: 0,
      tabs: [],
    });
    state.selection = { projectId: op.projectId, tabId: null };
  } else if (op.kind === "project.reopen") {
    // The closed workspace's tabs live with the daemon, which restores them itself.
    throw new WorkspaceOperationError("INVALID_OPERATION", "Reopen the workspace on its machine");
  } else {
    const project = requireValue(
      state.projects.find((p) => p.id === op.projectId),
      "Project",
    );
    if (op.kind === "selection.set") {
      if (op.tabId !== null)
        requireValue(
          project.tabs.find((t) => t.id === op.tabId),
          "Tab",
        );
      state.selection = { projectId: project.id, tabId: op.tabId };
    } else {
      if (project.version !== op.expectedVersion)
        throw new WorkspaceOperationError(
          "CONFLICT",
          "Project changed on another client. Review the refreshed workspace and retry.",
        );
      project.version++;
      // The daemon keeps a closed workspace apart; here both leave the list alike.
      if (op.kind === "project.remove" || op.kind === "project.close") {
        state.projects = state.projects.filter((p) => p.id !== project.id);
        if (state.selection?.projectId === project.id) state.selection = null;
      } else if (op.kind === "project.rename") {
        if (op.name === null) {
          delete project.renamed;
          project.name = folderName(project.directory);
        } else {
          project.name = op.name;
          project.renamed = true;
        }
      } else if (op.kind === "artifact.pin") {
        const pins = project.pins ?? [];
        const { pin } = op;
        const same = pins.some((item) =>
          pin.kind === "file"
            ? item.kind === "file" && item.path === pin.path
            : item.kind === "preview" && item.port === pin.port,
        );
        if (!same) {
          if (pins.length >= ARTIFACT_PIN_LIMIT)
            throw new WorkspaceOperationError(
              "LIMIT_EXCEEDED",
              `Maximum of ${ARTIFACT_PIN_LIMIT} pinned artifacts reached. Unpin one first.`,
            );
          if (pins.some((item) => item.id === pin.id))
            throw new WorkspaceOperationError("INVALID_OPERATION", "ID already exists");
          project.pins = [pin, ...pins];
        }
      } else if (op.kind === "artifact.unpin") {
        requireValue(
          project.pins?.find((item) => item.id === op.pinId),
          "Pinned artifact",
        );
        const pins = (project.pins ?? []).filter((item) => item.id !== op.pinId);
        if (pins.length) project.pins = pins;
        else delete project.pins;
      } else if (op.kind === "tab.create") {
        claim(op.tabId);
        claim(op.paneId);
        const source = op.sourcePaneId
          ? requireValue(
              project.tabs
                .flatMap((tab) => tab.nodes)
                .find((node) => node.id === op.sourcePaneId && node.kind === "pane"),
              "Source pane",
            )
          : undefined;
        const directory =
          source?.kind === "pane" ? (source.directory ?? project.directory) : project.directory;
        if (
          project.directoryMode === "follow" &&
          !project.followPaneId &&
          !project.tabs.length &&
          (op.profile === "shell" || op.profile === "chat")
        )
          project.followPaneId = op.paneId;
        remoteChatPane(op);
        project.tabs.push({
          id: op.tabId,
          name: op.name,
          root: op.paneId,
          nodes: [
            {
              id: op.paneId,
              kind: "pane",
              profile: op.profile,
              ...selectedProfile(op.profile, op.terminalProfileId),
              sessionId: null,
              directory,
              ...(op.remote ? { remote: { ...op.remote } } : {}),
            },
          ],
        });
        state.selection = { projectId: project.id, tabId: op.tabId };
      } else {
        const tab = requireValue(
          project.tabs.find((t) => t.id === op.tabId),
          "Tab",
        );
        switch (op.kind) {
          case "tab.rename":
            tab.name = op.name;
            break;
          case "tab.move": {
            if (op.index >= project.tabs.length)
              throw new WorkspaceOperationError(
                "INVALID_OPERATION",
                "Tab position is out of range",
              );
            project.tabs.splice(project.tabs.indexOf(tab), 1);
            project.tabs.splice(op.index, 0, tab);
            break;
          }
          case "tab.close":
            closeTab(state, project.id, tab.id);
            break;
          case "tab.transfer": {
            const destination = requireValue(
              state.projects.find((p) => p.id === op.targetProjectId),
              "Workspace",
            );
            if (destination.id === project.id)
              throw new WorkspaceOperationError("INVALID_OPERATION", "Choose another workspace");
            // A terminal's session is tied to its workspace, which stops it when it closes.
            if (tab.nodes.some((node) => node.kind === "pane" && node.profile !== "chat"))
              throw new WorkspaceOperationError(
                "INVALID_OPERATION",
                "Only chats can move to another workspace",
              );
            // A CLI ties a conversation to its folder, so a chat under way stays in its own. One
            // not yet started has no conversation to lose, and starts where it now is.
            for (const node of tab.nodes)
              if (node.kind === "pane")
                node.directory = node.sessionId
                  ? (node.directory ?? project.directory)
                  : destination.directory;
            const selected = state.selection?.tabId === tab.id;
            closeTab(state, project.id, tab.id);
            destination.tabs.push(tab);
            destination.version++;
            // Moving the tab in view takes the view along; moving another leaves it where it is.
            if (selected) state.selection = { projectId: destination.id, tabId: tab.id };
            break;
          }
          case "pane.resize": {
            const split = requireValue(
              tab.nodes.find((n) => n.id === op.splitId),
              "Split",
            );
            if (split.kind !== "split")
              throw new WorkspaceOperationError("INVALID_OPERATION", "Target is not a split");
            split.ratio = op.ratio;
            break;
          }
          case "pane.move": {
            const source = requireValue(
              tab.nodes.find((n) => n.id === op.paneId),
              "Source pane",
            );
            const target = requireValue(
              tab.nodes.find((n) => n.id === op.targetPaneId),
              "Target pane",
            );
            if (source.kind !== "pane" || target.kind !== "pane" || source.id === target.id)
              throw new WorkspaceOperationError("INVALID_OPERATION", "Choose two different panes");
            if (op.placement === "center") {
              const swap = (id: string) =>
                id === source.id ? target.id : id === target.id ? source.id : id;
              for (const node of tab.nodes)
                if (node.kind === "split") {
                  node.first = swap(node.first);
                  node.second = swap(node.second);
                }
            } else {
              claim(op.splitId);
              const parent = requireValue(
                tab.nodes.find(
                  (n) => n.kind === "split" && (n.first === source.id || n.second === source.id),
                ),
                "Source parent",
              );
              if (parent.kind !== "split")
                throw new WorkspaceOperationError("INVALID_OPERATION", "Invalid source parent");
              const sibling = parent.first === source.id ? parent.second : parent.first;
              const replace = (from: string, to: string) => {
                if (tab.root === from) tab.root = to;
                for (const node of tab.nodes)
                  if (node.kind === "split") {
                    if (node.first === from) node.first = to;
                    if (node.second === from) node.second = to;
                  }
              };
              replace(parent.id, sibling);
              tab.nodes = tab.nodes.filter((n) => n.id !== parent.id);
              const destination = op.scope === "workspace" ? tab.root : target.id;
              replace(destination, op.splitId);
              const before = op.placement === "left" || op.placement === "top";
              tab.nodes.push({
                id: op.splitId,
                kind: "split",
                ratio: 0.5,
                axis:
                  op.placement === "left" || op.placement === "right" ? "horizontal" : "vertical",
                first: before ? source.id : destination,
                second: before ? destination : source.id,
              });
            }
            break;
          }
          case "pane.transfer": {
            const pane = requireValue(
              tab.nodes.find((n) => n.id === op.paneId),
              "Source pane",
            );
            const target = op.targetProjectId
              ? requireValue(
                  state.projects.find((p) => p.id === op.targetProjectId),
                  "Workspace",
                )
              : project;
            if (pane.kind !== "pane")
              throw new WorkspaceOperationError("INVALID_OPERATION", "Choose a pane");
            const crossing = target.id !== project.id;
            // A terminal's session is tied to its workspace, which stops it when it closes.
            if (crossing && pane.profile !== "chat")
              throw new WorkspaceOperationError(
                "INVALID_OPERATION",
                "Only chats can move to another workspace",
              );
            let destination: WorkspaceTab | undefined;
            if (op.newTab) {
              // Its own tab: a pane alone in this one already has it, unless it changes workspace.
              if (!crossing && tab.root === pane.id)
                throw new WorkspaceOperationError("INVALID_OPERATION", "Choose another workspace");
              if (target.tabs.length >= 32)
                throw new WorkspaceOperationError("LIMIT_EXCEEDED", "That workspace has 32 tabs");
              claim(op.targetTabId);
            } else {
              destination = requireValue(
                target.tabs.find((t) => t.id === op.targetTabId),
                "Target tab",
              );
              if (destination.id === tab.id)
                throw new WorkspaceOperationError(
                  "INVALID_OPERATION",
                  "Choose a pane and a different tab",
                );
              if (destination.nodes.length >= 62)
                throw new WorkspaceOperationError("LIMIT_EXCEEDED", "That tab is full");
              claim(op.splitId);
            }
            // The node itself moves, so its session stays bound and nothing restarts. A tab left
            // with no panes has nothing more to show.
            if (tab.root === pane.id) closeTab(state, project.id, tab.id);
            else {
              const parent = requireValue(
                tab.nodes.find(
                  (n) => n.kind === "split" && (n.first === pane.id || n.second === pane.id),
                ),
                "Source parent",
              );
              if (parent.kind !== "split")
                throw new WorkspaceOperationError("INVALID_OPERATION", "Invalid source parent");
              const sibling = parent.first === pane.id ? parent.second : parent.first;
              if (tab.root === parent.id) tab.root = sibling;
              for (const node of tab.nodes)
                if (node.kind === "split") {
                  if (node.first === parent.id) node.first = sibling;
                  if (node.second === parent.id) node.second = sibling;
                }
              tab.nodes = tab.nodes.filter((n) => n.id !== parent.id && n.id !== pane.id);
            }
            if (crossing) {
              // As with a whole tab: a CLI ties a conversation to its folder, so one under way
              // stays in its own; one not yet started starts where it now is.
              pane.directory = pane.sessionId
                ? (pane.directory ?? project.directory)
                : target.directory;
              target.version++;
            }
            if (!destination) {
              destination = {
                id: op.targetTabId,
                name: nextWorkspaceTabName(target.tabs),
                root: pane.id,
                nodes: [pane],
              };
              target.tabs.push(destination);
            } else {
              destination.nodes.push(pane, {
                id: op.splitId,
                kind: "split",
                axis: "horizontal",
                ratio: 0.5,
                first: destination.root,
                second: pane.id,
              });
              destination.root = op.splitId;
            }
            // Whoever moved it is looking at it, so it stays in view, where it landed.
            state.selection = { projectId: target.id, tabId: destination.id };
            break;
          }
          case "pane.rename": {
            const pane = requireValue(
              tab.nodes.find((n) => n.id === op.paneId),
              "Pane",
            );
            if (pane.kind !== "pane")
              throw new WorkspaceOperationError("INVALID_OPERATION", "Target is not a pane");
            if (op.name === null) delete pane.name;
            else pane.name = op.name;
            break;
          }
          case "pane.configure":
          case "pane.split":
          case "pane.close": {
            const pane = requireValue(
              tab.nodes.find((n) => n.id === op.paneId),
              "Pane",
            );
            if (pane.kind !== "pane")
              throw new WorkspaceOperationError("INVALID_OPERATION", "Target is not a pane");
            if (op.kind === "pane.configure") {
              // Changing the view detaches its binding; runtime sessions remain alive and discoverable.
              const next = selectedProfile(op.profile, op.terminalProfileId);
              if (
                pane.profile !== op.profile ||
                JSON.stringify(pane.terminalProfile) !== JSON.stringify(next.terminalProfile)
              )
                pane.sessionId = null;
              if (next.terminalProfile) pane.terminalProfile = next.terminalProfile;
              else delete pane.terminalProfile;
              pane.profile = op.profile;
              // Choosing what a pane shows makes it this machine's again.
              delete pane.remote;
            } else if (op.kind === "pane.split") {
              remoteChatPane(op);
              claim(op.newPaneId);
              claim(op.splitId);
              for (const node of tab.nodes)
                if (node.kind === "split") {
                  if (node.first === pane.id) node.first = op.splitId;
                  if (node.second === pane.id) node.second = op.splitId;
                }
              if (tab.root === pane.id) tab.root = op.splitId;
              tab.nodes.push(
                {
                  id: op.splitId,
                  kind: "split",
                  axis: op.axis,
                  ratio: 0.5,
                  first: op.before ? op.newPaneId : pane.id,
                  second: op.before ? pane.id : op.newPaneId,
                },
                {
                  id: op.newPaneId,
                  kind: "pane",
                  profile: op.profile,
                  ...(op.terminalProfileId
                    ? selectedProfile(op.profile, op.terminalProfileId)
                    : pane.profile === op.profile && pane.terminalProfile
                      ? {
                          terminalProfile: {
                            ...pane.terminalProfile,
                            args: [...pane.terminalProfile.args],
                          },
                        }
                      : {}),
                  sessionId: null,
                  directory: pane.directory ?? project.directory,
                  ...(op.remote ? { remote: { ...op.remote } } : {}),
                },
              );
            } else if (tab.root === pane.id) closeTab(state, project.id, tab.id);
            else {
              const parent = requireValue(
                tab.nodes.find(
                  (n) => n.kind === "split" && (n.first === pane.id || n.second === pane.id),
                ),
                "Parent split",
              );
              if (parent.kind !== "split")
                throw new WorkspaceOperationError("INVALID_OPERATION", "Invalid parent");
              const sibling = parent.first === pane.id ? parent.second : parent.first;
              for (const node of tab.nodes)
                if (node.kind === "split") {
                  if (node.first === parent.id) node.first = sibling;
                  if (node.second === parent.id) node.second = sibling;
                }
              if (tab.root === parent.id) tab.root = sibling;
              tab.nodes = tab.nodes.filter((n) => n.id !== parent.id && n.id !== pane.id);
            }
            break;
          }
        }
      }
    }
  }
  for (const project of state.projects) {
    if (project.directoryMode !== "follow" || !project.followPaneId) continue;
    const anchor = project.tabs
      .flatMap((tab) => tab.nodes)
      .find((node) => node.id === project.followPaneId);
    // A first pane that opens to the start screen keeps the role, and follows once it is a shell.
    if (
      !anchor ||
      anchor.kind !== "pane" ||
      (anchor.profile !== "shell" && anchor.profile !== "chat")
    ) {
      project.directoryMode = "pinned";
      delete project.followPaneId;
    }
  }
  state.revision++;
  const parsed = WorkspaceSnapshotSchema.safeParse(state);
  if (!parsed.success)
    throw new WorkspaceOperationError(
      "LIMIT_EXCEEDED",
      "Workspace limit reached (64 projects, 32 tabs per project, 32 panes per tab)",
    );
  for (const project of state.projects) for (const tab of project.tabs) validateLayout(tab);
  return state;
}
