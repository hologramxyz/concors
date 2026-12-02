import { describe, expect, it } from "vitest";
import type { AgentInfo } from "@concors/protocol";
import { memberChats, memberRole, memberRoleOnMachine } from "./member-chats";

const agent = (id: string, extra: Partial<AgentInfo>): AgentInfo =>
  ({
    id,
    projectId: "p1",
    name: id,
    status: "done",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...extra,
  }) as AgentInfo;

describe("a teammate's panel", () => {
  const agents = [
    agent("simone-running", { createdBy: { id: "u-simone", name: "Simone" }, status: "working" }),
    agent("simone-old", {
      createdBy: { id: "u-simone", name: "Simone" },
      updatedAt: "2026-11-01T00:00:00.000Z",
    }),
    agent("simone-new", {
      createdBy: { id: "u-simone", name: "Simone" },
      updatedAt: "2026-12-02T00:00:00.000Z",
    }),
    agent("tong", { createdBy: { id: "u-tong", name: "Tong", owner: true } }),
    agent("before-sharing", {}),
    agent("supervisor", { supervisor: true }),
  ];

  it("lists only the chats they started, running first, from what this person was sent", () => {
    expect(memberChats(agents, { id: "u-simone" })).toEqual({
      running: [agents[0]],
      recent: [agents[2], agents[1]],
    });
    // The owner also has the chats from before anyone recorded who started them; never Supervisor.
    const owner = memberChats(agents, { id: "u-tong", owner: true });
    expect(owner.recent.map((chat) => chat.id)).toEqual(["tong", "before-sharing"]);
    // A chat the machine did not send (not shared) cannot appear: the list is all it has.
    expect(memberChats([], { id: "u-simone" })).toEqual({ running: [], recent: [] });
  });

  it("says their role in plain words", () => {
    const project = { id: "p1", name: "Concors site" };
    expect(memberRole([{ p: "p1", r: "steer" }], project)).toBe("Steer on Concors site");
    expect(
      memberRole(
        [
          { p: "p1", s: "a", r: "watch" },
          { p: "p1", s: "b", r: "steer" },
        ],
        project,
      ),
    ).toBe("Steer on 2 chats");
    expect(memberRole([{ p: "p2", r: "admin" }], project)).toBeNull();
    const access = {
      machineOwner: { id: "u-tong", name: "Tong" },
      members: [
        { person: { id: "u-simone", name: "Simone" }, grants: [{ p: "p1", r: "steer" as const }] },
      ],
    };
    const projects = [project, { id: "p2", name: "Docs" }];
    expect(memberRoleOnMachine(access, projects, "u-tong")).toBe("Owns this machine");
    expect(memberRoleOnMachine(access, projects, "u-simone")).toBe("Steer on Concors site");
    expect(memberRoleOnMachine(access, projects, "u-sam")).toBeNull();
  });
});
