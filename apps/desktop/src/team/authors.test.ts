import { describe, expect, it } from "vitest";
import type { AccessStateMessage } from "@concors/protocol";

import { answeredBy } from "./authors";
import {
  approverNames,
  canSteerChat,
  isMachineOwner,
  isMe,
  namesList,
  personName,
  viewFor,
} from "./access";

const P = "11111111-1111-4111-8111-111111111111";
const S = "33333333-3333-4333-8333-333333333333";
const response = (text: string, title = "Permission") => ({
  id: "response:x",
  kind: "system" as const,
  title,
  text,
  by: { id: "u-dashk", name: "Dashk" },
});
const access = (overrides: Partial<AccessStateMessage> = {}): AccessStateMessage => ({
  type: "access.state",
  you: { id: "u-dashk", name: "Dashk" },
  owner: false,
  grants: [{ p: P, r: "steer" }],
  machineOwner: { id: "u-tong", name: "Tong", owner: true },
  present: [],
  members: [
    { person: { id: "u-dashk", name: "Dashk" }, grants: [{ p: P, r: "steer" }] },
    { person: { id: "u-simone", name: "Simone" }, grants: [{ p: P, r: "watch" }] },
  ],
  ...overrides,
});

describe("answered approvals", () => {
  it("say who answered", () => {
    expect(answeredBy(response("Approved"), "Dashk")).toBe("Allowed by Dashk");
    expect(answeredBy(response("Dismissed"), "you")).toBe("Declined by you");
    expect(answeredBy(response("Turn canceled"), "Tong")).toBe("Turn canceled by Tong");
    expect(answeredBy(response("Allow for this session"), "Tong")).toBe(
      "Allow for this session, by Tong",
    );
    expect(answeredBy(response("Why?: Because", "Questions"), "Tong")).toBe(
      "Why?: Because\nAnswered by Tong",
    );
    expect(
      answeredBy(response("Which checks?: Unit tests, Type check", "Questions"), "Simone"),
    ).toBe("Which checks?: Unit tests, Type check\nAnswered by Simone");
    expect(answeredBy(response("", "Questions"), "Tong")).toBe("Answered by Tong");
  });
  it("keep the daemon's words when nobody is named", () => {
    expect(answeredBy({ ...response("Approved"), by: undefined }, "Dashk")).toBeNull();
    expect(answeredBy({ ...response("Approved"), id: "turn:1" }, "Dashk")).toBeNull();
  });
});

describe("people", () => {
  it("knows who is on this device", () => {
    expect(isMe({ id: "u-dashk", name: "Dashk" }, access())).toBe(true);
    expect(isMe({ id: "u-tong", name: "Tong", owner: true }, access())).toBe(false);
    // The owner on this computer is the owner reached with a token too.
    expect(
      isMe(
        { id: "local", name: "", owner: true },
        access({ you: { id: "u-tong", name: "Tong", owner: true }, owner: true }),
      ),
    ).toBe(true);
    expect(isMe({ id: "local", name: "", owner: true }, null)).toBe(true);
  });
  it("names the owner from the machine when a message has no name", () => {
    expect(personName({ id: "local", name: "", owner: true }, access())).toBe("Tong");
  });
  it("lists who can approve: the owner and everyone with Steer", () => {
    expect(approverNames(access(), { id: S, projectId: P })).toEqual(["Tong", "you"]);
    expect(namesList(["Tong", "Dashk", "Simone"])).toBe("Tong, Dashk or Simone");
    expect(namesList(["Tong", "you"])).toBe("Tong or you");
  });
  it("lets only Steer and up message a chat, and nobody but the owner a bot", () => {
    expect(canSteerChat(access(), { id: S, projectId: P })).toBe(true);
    expect(canSteerChat(access({ grants: [{ p: P, r: "watch" }] }), { id: S, projectId: P })).toBe(
      false,
    );
    expect(canSteerChat(access(), { id: S, projectId: P, botId: S })).toBe(false);
    expect(canSteerChat(null, { id: S, projectId: P })).toBe(true);
  });
});

describe("the machine owner's pages", () => {
  it("are the owner's alone, and a teammate lands on the workspaces instead", () => {
    expect(isMachineOwner(null)).toBe(true);
    expect(isMachineOwner(access({ owner: true }))).toBe(true);
    expect(isMachineOwner(access())).toBe(false);
    for (const view of ["schedules", "webhooks", "resources"] as const) {
      expect(viewFor(view, access())).toBe("projects");
      expect(viewFor(view, access({ owner: true }))).toBe(view);
      expect(viewFor(view, null)).toBe(view);
    }
    for (const view of ["overview", "projects", "pull-requests", "settings"] as const)
      expect(viewFor(view, access())).toBe(view);
  });
});
