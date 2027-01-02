import { describe, expect, it, vi } from "vitest";
import type { TeamView } from "@concors/api-client";
import type { MobileApiCall } from "@concors/client-core";
import { createTeamSharingPermission, teamSharingDisclosure } from "./team-sharing";

const send: MobileApiCall = {
  method: "sendTeamMessage",
  args: ["team", "room", { id: "msg", text: "Hello", binding: null }],
};
const automation = (
  command: Extract<MobileApiCall, { method: "changeTeamAutomation" }>["args"][2],
): MobileApiCall => ({ method: "changeTeamAutomation", args: ["team", "room", command] });
const save = automation({
  kind: "save",
  name: "Daily",
  prompt: "Summarize",
  trigger: { kind: "webhook" },
});
const report: MobileApiCall = {
  method: "teamAction",
  args: ["action", "machine", "project", "done", "private results"],
};

function setup(ask = vi.fn(async () => true)) {
  const change = vi.fn();
  const permission = createTeamSharingPermission(ask, change);
  const room: TeamView["rooms"][number] = {
    id: "room",
    name: "Chief",
    kind: "dm",
    topic: "",
    description: "",
    visibility: "private",
    people: ["sender"],
    bots: ["chief"],
    lastAt: null,
  };
  const api = {
    teamView: vi.fn(async () => ({
      rooms: [room],
      members: [],
      bots: [],
      tasks: [],
      artifacts: [],
      pulls: [],
      actions: [],
      invites: [],
    })),
  };
  return {
    permission,
    ask,
    change,
    room,
    api,
    authorize: (call: MobileApiCall) => permission.authorize(call, api),
  };
}

describe("native team bot permission", () => {
  it("asks before a task runs again, and not before it stops", async () => {
    const state = setup();
    const change = (kind: "stop" | "resume"): MobileApiCall => ({
      method: "updateTeamTask",
      args: ["team", "task", { kind }],
    });
    await state.authorize(change("stop"));
    expect(state.ask).not.toHaveBeenCalled();
    await state.authorize(change("resume"));
    expect(state.ask).toHaveBeenCalledOnce();
  });
  it("covers a bot DM without a machine, a delegated result and automation changes in the same session", async () => {
    const { authorize, permission, ask, api, change } = setup();
    expect(teamSharingDisclosure).toContain("OpenRouter");
    await authorize(send);
    expect(api.teamView).toHaveBeenCalledWith("team");
    expect(change).toHaveBeenCalledWith(true);
    await authorize(report);
    await authorize(save);
    expect(ask).toHaveBeenCalledTimes(1);
    permission.withdraw();
    expect(change).toHaveBeenLastCalledWith(false);
    await expect(authorize(report)).rejects.toThrow("Settings");
    expect(ask).toHaveBeenCalledTimes(1);
    await authorize(automation({ kind: "enable", id: "auto", enabled: true }));
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it("asks before handing a chat to a bot or resuming its job, and never from a finished turn", async () => {
    const { authorize, permission, ask } = setup();
    const completion: MobileApiCall = {
      method: "teamSessionCompletion",
      args: [
        "action",
        { machine: "machine", project: "project", sessionId: "chat", status: "done", result: "x" },
      ],
    };
    const job = (kind: "pause" | "resume" | "stop"): MobileApiCall => ({
      method: "updateBotJob",
      args: ["team", "job", { kind }],
    });
    await expect(authorize(completion)).rejects.toThrow("Settings");
    expect(ask).not.toHaveBeenCalled();
    await authorize(job("pause"));
    await authorize(job("stop"));
    expect(ask).not.toHaveBeenCalled();
    await authorize({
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
          goal: "Ship",
          doneWhen: "Shipped",
          autoContinue: true,
          maxSteps: 1,
        },
      ],
    });
    expect(ask).toHaveBeenCalledTimes(1);
    await authorize(completion);
    permission.withdraw();
    await expect(authorize(completion)).rejects.toThrow("Settings");
    await authorize(job("resume"));
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it("asks before sharing a chat with a bot or resuming its job, and never from a finished turn", async () => {
    const { authorize, permission, ask } = setup();
    const completion: MobileApiCall = {
      method: "teamSessionCompletion",
      args: [
        "action",
        { machine: "machine", project: "project", sessionId: "chat", status: "done", result: "x" },
      ],
    };
    const job = (kind: "pause" | "resume" | "stop"): MobileApiCall => ({
      method: "updateBotJob",
      args: ["team", "job", { kind }],
    });
    await expect(authorize(completion)).rejects.toThrow("Settings");
    expect(ask).not.toHaveBeenCalled();
    await authorize(job("pause"));
    await authorize(job("stop"));
    expect(ask).not.toHaveBeenCalled();
    await authorize({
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
    });
    expect(ask).toHaveBeenCalledTimes(1);
    await authorize(completion);
    permission.withdraw();
    await expect(authorize(completion)).rejects.toThrow("Settings");
    await authorize(job("resume"));
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it("keeps human DMs, reading, pausing and deletion available without sharing", async () => {
    const { authorize, room, ask } = setup();
    room.bots = [];
    await authorize(send);
    await authorize({ method: "teamAutomations", args: ["team", "room"] });
    await authorize(automation({ kind: "enable", id: "auto", enabled: false }));
    await authorize(automation({ kind: "delete", id: "auto" }));
    expect(ask).not.toHaveBeenCalled();
  });
  it("fails closed for a missing room, refusal, or an unapproved channel with bots", async () => {
    const { authorize, room, ask } = setup(vi.fn(async () => false));
    room.kind = "channel";
    await expect(authorize(send)).rejects.toThrow("not allowed");
    await expect(authorize(save)).rejects.toThrow("not allowed");
    await expect(authorize(automation({ kind: "rotate", id: "hook" }))).rejects.toThrow(
      "not allowed",
    );
    room.id = "another";
    await expect(authorize(send)).rejects.toThrow("unavailable");
    expect(ask).toHaveBeenCalledTimes(3);
  });
  it.each(["withdraw", "sign out"])("ignores a pending answer after %s", async (event) => {
    const { authorize, permission, ask, change } = setup();
    let answer!: (v: boolean) => void;
    ask.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
    );
    const sends = Promise.allSettled([authorize(save), authorize(save)]);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    if (event === "withdraw") permission.withdraw();
    else permission.invalidate();
    answer(true);
    expect((await sends).map((s) => s.status)).toEqual(["rejected", "rejected"]);
    expect(change).not.toHaveBeenCalledWith(true);
  });
  it("never sends a paid request after the bridge timed out", async () => {
    const { authorize, ask } = setup();
    vi.useFakeTimers();
    try {
      ask.mockImplementation(async () => {
        vi.advanceTimersByTime(36000);
        return true;
      });
      await expect(authorize(save)).rejects.toThrow("try again");
    } finally {
      vi.useRealTimers();
    }
  });
});
