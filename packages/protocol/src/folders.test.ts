let sequence = 0;
const id = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
import { expect, it } from "vitest";
import { applyWorkspaceOperation } from "./workspace-reducer.ts";
import { WorkspaceSnapshotSchema, type WorkspaceOperation } from "./workspace.ts";

function fixture(follow = true, profile: "shell" | "chat" = "shell") {
  let state = WorkspaceSnapshotSchema.parse({
    schemaVersion: 1,
    machineId: id(),
    epoch: id(),
    revision: 0,
    projects: [],
    selection: null,
  });
  const projectId = id(),
    tabId = id(),
    paneId = id();
  const run = (op: WorkspaceOperation) => (state = applyWorkspaceOperation(state, op));
  run({
    kind: "project.add",
    projectId,
    name: "Workspace",
    directory: "/home/dev",
    ...(follow ? { directoryMode: "follow" as const } : {}),
  });
  run({
    kind: "tab.create",
    projectId,
    expectedVersion: 0,
    tabId,
    paneId,
    name: "Terminal",
    profile,
  });
  return { run, state: () => state, projectId, tabId, paneId };
}
it("keeps existing projects pinned and anchors fresh workspaces to their original pane", () => {
  expect(fixture(false).state().projects[0]?.directoryMode).not.toBe("follow");
  const f = fixture();
  expect(f.state().projects[0]?.followPaneId).toBe(f.paneId);
  const newPaneId = id();
  f.run({
    kind: "pane.split",
    projectId: f.projectId,
    expectedVersion: 1,
    tabId: f.tabId,
    paneId: f.paneId,
    newPaneId,
    splitId: id(),
    axis: "horizontal",
    before: true,
    profile: "shell",
  });
  expect(f.state().projects[0]?.followPaneId).toBe(f.paneId);
  f.run({
    kind: "pane.close",
    projectId: f.projectId,
    expectedVersion: 2,
    tabId: f.tabId,
    paneId: f.paneId,
  });
  expect(f.state().projects[0]?.directoryMode).toBe("pinned");
  expect(f.state().projects[0]?.followPaneId).toBeUndefined();
});
it("anchors a workspace that opens to the start screen until the pane leaves the shell", () => {
  const f = fixture(true, "chat");
  expect(f.state().projects[0]?.followPaneId).toBe(f.paneId);
  const target = { projectId: f.projectId, tabId: f.tabId, paneId: f.paneId };
  f.run({ kind: "pane.configure", ...target, expectedVersion: 1, profile: "shell" });
  expect(f.state().projects[0]).toMatchObject({ directoryMode: "follow", followPaneId: f.paneId });
  f.run({ kind: "pane.configure", ...target, expectedVersion: 2, profile: "codex" });
  expect(f.state().projects[0]?.directoryMode).toBe("pinned");
});
it("inherits the source pane directory without retargeting other panes", () => {
  const f = fixture();
  const source = f.state().projects[0]!.tabs[0]!.nodes[0]!;
  if (source.kind !== "pane") throw new Error();
  source.directory = "/home/dev/repo/src";
  f.run({
    kind: "tab.create",
    projectId: f.projectId,
    expectedVersion: 1,
    sourcePaneId: f.paneId,
    tabId: id(),
    paneId: id(),
    name: "Agent",
    profile: "chat",
  });
  expect(f.state().projects[0]?.tabs[1]?.nodes[0]).toMatchObject({
    directory: "/home/dev/repo/src",
  });
  expect(f.state().projects[0]?.directory).toBe("/home/dev");
});
it("opens new panes in the project's folder beside a chat begun above it", () => {
  const f = fixture(false, "chat");
  const state = WorkspaceSnapshotSchema.parse(f.state());
  const project = state.projects[0];
  if (!project) throw new Error("No project");
  // As after the project is given its folder: the chat's CLI is still in home.
  project.directory = "/home/dev/app";
  const open = (from: string, profile: "chat" | "shell") => {
    const source = project.tabs[0]?.nodes[0];
    if (source?.kind !== "pane") throw new Error("No pane");
    Object.assign(source, { directory: from, profile });
    const paneId = id();
    const next = applyWorkspaceOperation(state, {
      kind: "tab.create",
      projectId: f.projectId,
      expectedVersion: project.version,
      tabId: id(),
      paneId,
      sourcePaneId: f.paneId,
      name: "Next",
      profile: "shell",
    });
    const pane = next.projects[0]?.tabs.at(-1)?.nodes[0];
    return pane?.kind === "pane" ? pane.directory : undefined;
  };
  expect(open("/home/dev", "chat")).toBe("/home/dev/app");
  expect(open("/", "chat")).toBe("/home/dev/app");
  // A worktree, a sibling whose name only starts the same, and a shell keep their own folder.
  expect(open("/home/dev/app-worktree", "chat")).toBe("/home/dev/app-worktree");
  expect(open("/home/dev/ap", "chat")).toBe("/home/dev/ap");
  expect(open("/home/dev", "shell")).toBe("/home/dev");
});
