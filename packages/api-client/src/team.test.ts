import { describe, expect, it, vi } from "vitest";

import { createApiClient, memoryTokenStore } from "./index.ts";

const json = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const SHARE = {
  id: "s1",
  organizationId: "team",
  machineId: "m1",
  resource: { kind: "workspace", projectId: "p1", sessionId: null, path: null },
  grantee: { kind: "user", userId: "u2", name: "Dashk", email: "d@x.test", image: null },
  role: "watch",
  createdBy: { userId: "u1", name: "Tong" },
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

function client(fetch: typeof globalThis.fetch) {
  return createApiClient({
    baseUrl: "https://api.example",
    tokenStore: memoryTokenStore("token"),
    fetch,
  });
}

describe("teams and sharing", () => {
  it("shares a workspace and reads who has access", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) =>
      init?.method === "POST" ? json({ share: SHARE }, 201) : json({ shares: [SHARE] }),
    );
    const api = client(fetch);
    const share = await api.share("m1", {
      organizationId: "team",
      resource: { kind: "workspace", projectId: "p1" },
      grantee: { kind: "email", email: "d@x.test" },
      role: "watch",
    });
    expect(share.grantee).toMatchObject({ kind: "user", name: "Dashk" });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.example/api/v1/machines/m1/shares");
    expect(JSON.parse(String(init?.body))).toMatchObject({ role: "watch", organizationId: "team" });
    expect(await api.listShares("m1")).toHaveLength(1);
  });

  it("changes, stops, invites and answers", async () => {
    const calls: string[] = [];
    const api = client(async (url, init) => {
      calls.push(`${init?.method} ${String(url).replace("https://api.example", "")}`);
      if (init?.method === "PATCH") return json({ share: { ...SHARE, role: "steer" } });
      if (init?.method === "DELETE") return json(null, 204);
      if (String(url).endsWith("/accept")) return json({ organizationId: "team" });
      return json({
        invitation: {
          id: "i1",
          organizationId: "team",
          email: "d@x.test",
          role: "member",
          status: "pending",
          expiresAt: "2026-12-09T00:00:00.000Z",
          createdAt: "2026-12-02T00:00:00.000Z",
        },
      });
    });
    expect((await api.changeShareRole("m1", "s1", "steer")).role).toBe("steer");
    await api.stopSharing("m1", "s1");
    await api.inviteMember("team", { email: "d@x.test" });
    expect(await api.answerInvitation("i1", true)).toBe("team");
    expect(calls).toEqual([
      "PATCH /api/v1/machines/m1/shares/s1",
      "DELETE /api/v1/machines/m1/shares/s1",
      "POST /api/v1/organizations/team/invitations",
      "POST /api/v1/invitations/i1/accept",
    ]);
  });
});
