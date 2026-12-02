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

  it("turns a chat's watch link on and off, and opens one", async () => {
    const LINK = {
      id: "wl_0123456789abcdef",
      organizationId: "team",
      machineId: "m1",
      projectId: "p1",
      sessionId: "c1",
      url: "https://app.example/watch/wl_0123456789abcdef",
      createdBy: { userId: "u1", name: "Tong" },
      createdAt: "2026-12-02T00:00:00.000Z",
      expiresAt: null,
    };
    const calls: string[] = [];
    const api = client(async (url, init) => {
      const path = String(url).replace("https://api.example", "");
      calls.push(`${init?.method} ${path}`);
      if (init?.method === "DELETE") return json(null, 204);
      if (path.endsWith("/token"))
        return json({
          token: "t",
          link: { id: LINK.id, projectId: "p1", sessionId: "c1", ownerName: "Tong" },
          machine: {
            id: "m1",
            name: "Box",
            icon: null,
            hostname: "m1.example",
            connection: "managed",
            status: "running",
            organizationId: "team",
          },
        });
      if (init?.method === "POST") return json({ link: LINK }, 201);
      return json({ links: [LINK] });
    });
    expect(await api.listWatchLinks("m1", "c1")).toEqual([LINK]);
    expect(
      (
        await api.createWatchLink("m1", {
          organizationId: "team",
          projectId: "p1",
          sessionId: "c1",
        })
      ).url,
    ).toBe(LINK.url);
    await api.revokeWatchLink("m1", LINK.id);
    expect((await api.openWatchLink(LINK.id)).link.ownerName).toBe("Tong");
    expect(calls).toEqual([
      "GET /api/v1/machines/m1/watch-links?sessionId=c1",
      "POST /api/v1/machines/m1/watch-links",
      `DELETE /api/v1/machines/m1/watch-links/${LINK.id}`,
      `POST /api/v1/watch-links/${LINK.id}/token`,
    ]);
  });
});
