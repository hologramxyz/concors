import { describe, expect, it } from "vitest";
import type { Share } from "@concors/api-client";
import type { AccessStateMessage } from "@concors/protocol";
import { accessLine, accessSummary, chatAccess } from "./chat-access";

const SITE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const PRICING = "33333333-3333-4333-8333-333333333333";
const CHANGELOG = "44444444-4444-4444-8444-444444444444";

const chat = (id: string, extra: { onlyMe?: true; botId?: string } = {}) => ({
  id,
  projectId: SITE,
  ...extra,
});

function share(
  resource: { kind: "workspace" } | { kind: "session"; sessionId: string },
  grantee: Share["grantee"],
  role: Share["role"],
  projectId = SITE,
): Share {
  return {
    id: crypto.randomUUID(),
    organizationId: "team",
    machineId: "box",
    resource: {
      kind: resource.kind,
      projectId,
      sessionId: resource.kind === "session" ? resource.sessionId : null,
      path: null,
    },
    grantee,
    role,
    createdBy: { userId: "u-tong", name: "Tong" },
    createdAt: "2026-12-02T00:00:00.000Z",
    updatedAt: "2026-12-02T00:00:00.000Z",
  } as Share;
}
const user = (userId: string, name: string): Share["grantee"] => ({
  kind: "user",
  userId,
  name,
  email: `${name.toLowerCase()}@hologram.test`,
  image: null,
});

const OWNER: AccessStateMessage = {
  type: "access.state",
  you: { id: "u-tong", name: "Tong", owner: true },
  owner: true,
  grants: [],
  machineOwner: { id: "u-tong", name: "Tong", owner: true },
  present: [],
};

describe("who can see a chat, for its pane header", () => {
  const shares = [
    share({ kind: "session", sessionId: PRICING }, user("u-simone", "Simone"), "steer"),
    share({ kind: "session", sessionId: PRICING }, user("u-dashk", "Dashk"), "watch"),
    share({ kind: "workspace" }, { kind: "email", email: "ava@hologram.test" }, "watch", OTHER),
  ];

  it("gives each chat of a desk its own people: one shared chat, one not", () => {
    const pricing = chatAccess(chat(PRICING), { shares, access: OWNER });
    expect(pricing).toEqual({
      kind: "shared",
      people: [
        { key: "u-simone", name: "Simone", role: "steer", via: "chat", kind: "person" },
        { key: "u-dashk", name: "Dashk", role: "watch", via: "chat", kind: "person" },
      ],
    });
    expect(accessSummary(pricing!, "Concors site")).toBe(
      "Who can see this chat: Simone can steer this chat, Dashk can watch this chat",
    );
    // Its neighbour has nobody, and the other workspace's share reaches neither.
    const changelog = chatAccess(chat(CHANGELOG), { shares, access: OWNER });
    expect(changelog).toEqual({ kind: "shared", people: [] });
    expect(accessSummary(changelog!, "Concors site")).toBe("Only you can see this chat for now");
  });

  it("counts the workspace's shares in every chat, and keeps the higher role", () => {
    const all = [
      share({ kind: "workspace" }, user("u-dashk", "Dashk"), "watch"),
      share({ kind: "session", sessionId: PRICING }, user("u-dashk", "Dashk"), "steer"),
      share(
        { kind: "workspace" },
        { kind: "organization", organizationId: "team", name: "Hologram" },
        "watch",
      ),
    ];
    const pricing = chatAccess(chat(PRICING), { shares: all, access: OWNER });
    expect(
      pricing?.kind === "shared" && pricing.people.map((p) => [p.name, p.role, p.via]),
    ).toEqual([
      ["Dashk", "steer", "chat"],
      ["Everyone at Hologram", "watch", "workspace"],
    ]);
    const changelog = chatAccess(chat(CHANGELOG), { shares: all, access: OWNER });
    expect(
      changelog?.kind === "shared" && changelog.people.map((p) => accessLine(p, "Concors site")),
    ).toEqual([
      "Dashk can watch all of Concors site",
      "Everyone at Hologram can watch all of Concors site",
    ]);
  });

  it("says Only me, and leaves bots, Supervisor and bot answers out", () => {
    expect(chatAccess(chat(PRICING, { onlyMe: true }), { shares, access: OWNER })).toEqual({
      kind: "only-me",
    });
    expect(chatAccess(chat(PRICING, { botId: OTHER }), { shares, access: OWNER })).toBeNull();
    expect(
      chatAccess({ ...chat(PRICING), supervisor: true }, { shares, access: OWNER }),
    ).toBeNull();
    expect(accessSummary({ kind: "only-me" }, "Concors site")).toBe("Only you can see this chat");
  });

  it("shows a teammate with Watch on one chat the owner and who else reaches it, never themself", () => {
    const dashk: AccessStateMessage = {
      type: "access.state",
      you: { id: "u-dashk", name: "Dashk" },
      owner: false,
      grants: [{ p: SITE, s: PRICING, r: "watch" }],
      machineOwner: { id: "u-tong", name: "Tong", owner: true },
      present: [],
      members: [
        { person: { id: "u-dashk", name: "Dashk" }, grants: [{ p: SITE, s: PRICING, r: "watch" }] },
        { person: { id: "u-simone", name: "Simone" }, grants: [{ p: SITE, r: "steer" }] },
        { person: { id: "u-ava", name: "Ava" }, grants: [{ p: SITE, s: CHANGELOG, r: "admin" }] },
      ],
    };
    const pricing = chatAccess(chat(PRICING), { shares: null, access: dashk });
    expect(
      pricing?.kind === "shared" && pricing.people.map((p) => accessLine(p, "Concors site")),
    ).toEqual(["Tong owns this machine", "Simone can steer all of Concors site"]);
  });
});
