import { expect, it } from "vitest";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { LOCAL_HOST } from "@/workspace/machines";
import {
  agentReadiness,
  currentMachine,
  firstChatTarget,
  initialWhere,
  isUntouchedChat,
  ownedMachines,
} from "./model";

it("calls an agent ready once it is installed and signed in, and never blocks on what it cannot tell", () => {
  const installed = { installed: true, installStatus: "installed" as const };
  expect(agentReadiness({ installed: false, installStatus: "idle" }, undefined, true)).toBe(
    "missing",
  );
  expect(agentReadiness({ installed: false, installStatus: "installing" }, undefined, true)).toBe(
    "installing",
  );
  expect(agentReadiness(installed, undefined, true)).toBe("checking");
  expect(agentReadiness(installed, { status: "disconnected" }, true)).toBe("sign-in");
  expect(agentReadiness(installed, { status: "pending" }, true)).toBe("sign-in");
  expect(agentReadiness(installed, { status: "connected" }, true)).toBe("ready");
  // An account the machine cannot read, or a daemon without accounts, leaves sign-in to the agent.
  expect(agentReadiness(installed, { status: "unknown" }, true)).toBe("ready");
  expect(agentReadiness(installed, null, true)).toBe("ready");
  expect(agentReadiness(installed, undefined, false)).toBe("ready");
});

it("hands the first task to a chat nobody wrote in yet", () => {
  expect(isUntouchedChat({ status: "idle", turnId: null })).toBe(true);
  expect(isUntouchedChat({ status: "starting", turnId: null })).toBe(false);
  expect(isUntouchedChat({ status: "done", turnId: "t1" })).toBe(false);
  expect(isUntouchedChat(undefined)).toBe(false);
});

it("finds the selected workspace's open chat, or the first workspace's first tab", () => {
  const pane = (id: string, profile: "chat" | "shell", sessionId: string | null) => ({
    kind: "pane" as const,
    id,
    profile,
    sessionId,
  });
  const workspace = {
    epoch: "e",
    projects: [
      {
        id: "a",
        name: "alpha",
        directory: "/a",
        version: 1,
        tabs: [{ id: "a1", name: "Tab 1", root: "p1", nodes: [pane("p1", "shell", "s0")] }],
      },
      {
        id: "b",
        name: "beta",
        directory: "/b",
        version: 1,
        tabs: [
          { id: "b1", name: "Tab 1", root: "p2", nodes: [pane("p2", "chat", "s1")] },
          { id: "b2", name: "Tab 2", root: "p3", nodes: [pane("p3", "chat", "s2")] },
        ],
      },
    ],
    selection: { projectId: "b", tabId: "b2" },
  } as unknown as WorkspaceSnapshot;
  expect(firstChatTarget(workspace)).toMatchObject({
    project: { id: "b" },
    tab: { id: "b2" },
    sessionId: "s2",
  });
  // Nothing selected: the first workspace's first tab, which is a terminal, so no chat to reuse.
  expect(firstChatTarget({ ...workspace, selection: null })).toMatchObject({
    project: { id: "a" },
    sessionId: null,
  });
  expect(firstChatTarget({ ...workspace, projects: [] })).toBeNull();
  expect(firstChatTarget(null)).toBeNull();
});

it("carries on with the machine Concors is already on, and never with this computer", () => {
  const selected = { machineId: "m1", label: "evan-agent" };
  const cloud = { id: "m1", name: "evan-agent", provider: "ovh" };
  expect(currentMachine(LOCAL_HOST, [cloud])).toBeNull();
  expect(currentMachine(selected, [cloud])).toEqual({
    where: "cloud",
    machineId: "m1",
    name: "evan-agent",
  });
  expect(currentMachine(selected, [{ ...cloud, provider: "external" }])).toMatchObject({
    where: "server",
  });
  // Before the list loads it counts as a cloud machine; once loaded, one that is gone is not followed.
  expect(currentMachine(selected, null)).toMatchObject({ where: "cloud", name: "evan-agent" });
  expect(currentMachine(selected, [])).toBeNull();
});

// Reported Dec 15: on this computer with a cloud machine already on the account, the first step
// opened on a new cloud machine and its only button was "Continue to payment".
it("offers the machines the account already has before a new one", () => {
  const cloud = { id: "m1", provider: "ovh", status: "running" as const };
  const server = { id: "m2", provider: "external", status: "stopped" as const };
  const gone = { id: "m3", provider: "ovh", status: "deleted" as const };
  const failed = { id: "m4", provider: "ovh", status: "error" as const };
  const machines = [cloud, server, gone, failed];
  expect(ownedMachines(machines, "cloud")).toEqual([cloud]);
  expect(ownedMachines(machines, "server")).toEqual([server]);
  expect(ownedMachines(null, "cloud")).toEqual([]);

  // On this computer (no current machine), setup opens on the kind of machine already owned.
  expect(initialWhere(undefined, null, machines)).toBe("cloud");
  expect(initialWhere(undefined, null, [server])).toBe("server");
  expect(initialWhere(undefined, null, [gone])).toBe("cloud");
  // A choice already made, or the machine Concors is on, still wins.
  expect(initialWhere("local", null, machines)).toBe("local");
  expect(initialWhere(undefined, { where: "server" }, machines)).toBe("server");
});
