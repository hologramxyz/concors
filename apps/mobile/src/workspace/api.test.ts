import { expect, it, vi } from "vitest";
import type { ApiClient } from "@concors/api-client";
import type { MobileApiCall } from "@concors/client-core";
import { assertCompanionApiAllowed, dispatchMobileApi } from "./api";

it("rejects every commerce RPC before dispatch, including a forged renderer request", () => {
  const accessed = vi.fn();
  const api = new Proxy({} as ApiClient, { get: accessed });
  for (const method of [
    "buyTeamCredits",
    "createMachine",
    "cancelMachine",
    "resumeMachine",
    "getMachineCatalog",
    "getMachineCosts",
    "getBillingStatus",
    "createBillingSetupUrl",
    "createBillingPortalUrl",
    "listInvoices",
  ]) {
    expect(() => dispatchMobileApi(api, { method, args: [] } as unknown as MobileApiCall)).toThrow(
      "mobile companion",
    );
  }
  expect(accessed).not.toHaveBeenCalled();
});
it("retains existing-machine access and SSH key management", () => {
  for (const method of ["listMachines", "getMachine", "listSshKeys", "addSshKey", "removeSshKey"])
    expect(() =>
      assertCompanionApiAllowed({ method, args: [] } as unknown as MobileApiCall),
    ).not.toThrow();
});
it("dispatches the explicit team, GitHub and machine metadata methods", async () => {
  const calls: MobileApiCall[] = [
    { method: "teamHome", args: [] },
    { method: "ensurePersonalSpace", args: [] },
    { method: "teamAutomations", args: ["team", "room"] },
    { method: "changeTeamAutomation", args: ["team", "room", { kind: "rotate", id: "hook" }] },
    { method: "teamRoom", args: ["team", "room"] },
    { method: "teamKanban", args: ["team", { action: "list" }] },
    { method: "devinSessions", args: ["team"] },
    { method: "botJobs", args: ["team"] },
    { method: "hostJobs", args: [] },
    { method: "hostShares", args: [] },
    {
      method: "assignSession",
      args: [
        "team",
        {
          id: "id",
          botId: "bot",
          sessionId: "chat",
          machineId: "machine",
          projectId: "project",
          provider: "codex",
          goal: "Review it",
          doneWhen: "Reviewed",
          autoContinue: false,
          maxSteps: 1,
        },
      ],
    },
    {
      method: "shareChat",
      args: [
        "team",
        {
          id: "id",
          botId: "bot",
          access: "steer",
          sessionId: "chat",
          machineId: "machine",
          projectId: "project",
          title: "Chat",
          projectName: "Project",
        },
      ],
    },
    { method: "updateBotJob", args: ["team", "job", { kind: "stop" }] },
    {
      method: "teamSessionCompletion",
      args: [
        "action",
        { machine: "machine", project: "project", sessionId: "chat", status: "done" },
      ],
    },
    { method: "grokTasks", args: ["team"] },
    { method: "botTasks", args: ["team"] },
    { method: "createBotSetup", args: ["team", { provider: "devin", name: "devin" }] },
    { method: "botSetup", args: ["team", "setup"] },
    { method: "cancelBotSetup", args: ["team", "setup"] },
    { method: "createBotReplySetup", args: ["team", "bot"] },
    { method: "issueBotReplyKey", args: ["team", "bot"] },
    {
      method: "sendTeamMessage",
      args: ["team", "room", { id: "id", text: "hello", binding: null }],
    },
    { method: "updateTeamTask", args: ["team", "task", { kind: "pause" }] },
    {
      method: "teamActionProgress",
      args: [
        "action",
        { machine: "machine", project: "project", sessionId: "chat", state: "working" },
      ],
    },
    {
      method: "teamSessionCompletion",
      args: [
        "action",
        { machine: "machine", project: "project", sessionId: "chat", status: "done" },
      ],
    },
    { method: "githubStatus", args: [] },
    { method: "connectGitHub", args: [] },
    { method: "disconnectGitHub", args: [] },
    { method: "githubAccounts", args: [2] },
    { method: "githubRepositories", args: [123, 3] },
    { method: "prepareGitHubMachine", args: ["machine", "org/repo"] },
    { method: "renameMachine", args: ["machine", "new-name"] },
    { method: "updateMachineIcon", args: ["machine", "🚀"] },
    // Not commerce: installing a machine's pending daemon update, as desktop's Machines page can.
    { method: "updateMachineDaemon", args: ["machine"] },
  ];
  for (const call of calls) {
    const method = vi.fn().mockResolvedValue({ ok: true });
    const api = { [call.method]: method } as unknown as ApiClient;
    await expect(dispatchMobileApi(api, call)).resolves.toEqual({ ok: true });
    expect(method).toHaveBeenCalledExactlyOnceWith(...call.args);
  }
});
