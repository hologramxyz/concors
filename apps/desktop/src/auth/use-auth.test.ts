import { ApiClient, memoryTokenStore } from "@concors/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuth } from "./use-auth.ts";

const { setState, clearApiCache } = vi.hoisted(() => ({
  setState: vi.fn(),
  clearApiCache: vi.fn(),
}));
vi.mock("react", () => ({
  useState: (initial: unknown) => [initial, setState],
  useRef: (current: unknown) => ({ current }),
  useCallback: (callback: unknown) => callback,
  useEffect: () => undefined,
}));
vi.mock("@/data/api-resource", () => ({ clearApiCache }));
vi.mock("./sign-in.ts", () => ({ signInWithBrowser: vi.fn() }));

const date = "2026-09-07T00:00:00.000Z";
const expiry = "2026-10-07T00:00:00.000Z";
const user = {
  id: "u1",
  name: "Ada Lovelace",
  email: "ada@example.com",
  emailVerified: true,
  image: null,
  createdAt: date,
  updatedAt: date,
};
const personal = {
  id: "org1",
  name: "Ada",
  slug: "ada",
  logo: null,
  isPersonal: true,
  role: "owner",
  createdAt: date,
};
const team = { ...personal, id: "org2", name: "Team", slug: "team", isPersonal: false };
const me = (activeOrganizationId = personal.id, id = user.id) =>
  Response.json({
    user: { ...user, id },
    session: { id: "s1", expiresAt: expiry, activeOrganizationId },
  });
const organizations = () => Response.json({ organizations: [personal, team] });
const rejected = (status: number) => Response.json({ message: "Denied" }, { status });

function session(token: string | null) {
  const calls: {
    path: string;
    method: string | undefined;
    authorization: string | null;
    respond: (response: Response) => void;
  }[] = [];
  const tokenStore = memoryTokenStore(token);
  const api = new ApiClient({
    baseUrl: "https://api.example",
    tokenStore,
    fetch: (url, init) =>
      new Promise<Response>((respond) => {
        calls.push({
          path: new URL(String(url)).pathname,
          method: init?.method,
          authorization: new Headers(init?.headers).get("authorization"),
          respond,
        });
      }),
  });
  // eslint-disable-next-line react-hooks/rules-of-hooks -- React hooks are mocked in this test.
  return { auth: useAuth(api), calls, tokenStore };
}

describe("session restore", () => {
  beforeEach(() => vi.clearAllMocks());

  it("overlaps both GETs once with the same token and uses the server-refreshed session", async () => {
    const { auth, calls, tokenStore } = session("saved-token");
    const restored = auth.refresh();
    expect(calls).toMatchObject([
      { path: "/api/v1/me", method: "GET", authorization: "Bearer saved-token" },
      { path: "/api/v1/organizations", method: "GET", authorization: "Bearer saved-token" },
    ]);
    calls[1]!.respond(organizations());
    expect(setState).not.toHaveBeenCalled();
    calls[0]!.respond(me(team.id));
    const state = await restored;
    expect(state).toMatchObject({
      status: "signed-in",
      user,
      session: { activeOrganizationId: team.id, expiresAt: expiry },
      organizations: [personal, team],
    });
    expect(setState).toHaveBeenCalledExactlyOnceWith(state);
    expect(tokenStore.get()).toBe("saved-token");
    expect(calls).toHaveLength(2);
  });

  it.each([
    [401, { status: "signed-out" }, null],
    [
      503,
      {
        status: "unavailable",
        message: "The Concors API is having trouble. Try again in a moment.",
      },
      "saved-token",
    ],
  ])(
    "uses the /me %i result without waiting for organizations",
    async (status, expected, token) => {
      const { auth, calls, tokenStore } = session("saved-token");
      const restored = auth.refresh();
      calls[0]!.respond(rejected(status));
      await expect(restored).resolves.toEqual(expected);
      expect(setState).toHaveBeenCalledExactlyOnceWith(expected);
      expect(tokenStore.get()).toBe(token);
      calls[1]!.respond(organizations());
    },
  );

  it("keeps the validated session when the org lookup fails, without retrying it", async () => {
    const { auth, calls, tokenStore } = session("saved-token");
    const restored = auth.refresh();
    calls[1]!.respond(rejected(401));
    calls[0]!.respond(me());
    await expect(restored).resolves.toMatchObject({ status: "signed-in", organizations: [] });
    expect(tokenStore.get()).toBe("saved-token");
    expect(clearApiCache).not.toHaveBeenCalled();
    expect(calls).toHaveLength(2);
  });

  it("doesn't request organizations for a guest", async () => {
    const { auth, calls } = session(null);
    const restored = auth.refresh();
    calls[0]!.respond(rejected(401));
    await expect(restored).resolves.toEqual({ status: "signed-out" });
    expect(calls).toMatchObject([{ path: "/api/v1/me", authorization: null }]);
  });

  it("keeps cookie-only lookups serial", async () => {
    const { auth, calls } = session(null);
    const restored = auth.refresh();
    expect(calls).toMatchObject([{ path: "/api/v1/me", authorization: null }]);
    calls[0]!.respond(me());
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toMatchObject({ path: "/api/v1/organizations", authorization: null });
    calls[1]!.respond(organizations());
    await expect(restored).resolves.toMatchObject({
      status: "signed-in",
      organizations: [personal, team],
    });
  });

  it("rechecks a replacement token before publishing account state", async () => {
    const { auth, calls, tokenStore } = session("old-token");
    const restored = auth.refresh();
    tokenStore.set("new-token");
    calls[0]!.respond(me());
    calls[1]!.respond(organizations());
    await vi.waitFor(() => expect(calls).toHaveLength(4));
    expect(setState).not.toHaveBeenCalled();
    expect(calls.slice(2)).toMatchObject([
      { path: "/api/v1/me", authorization: "Bearer new-token" },
      { path: "/api/v1/organizations", authorization: "Bearer new-token" },
    ]);
    calls[2]!.respond(me(team.id, "u2"));
    calls[3]!.respond(organizations());
    await expect(restored).resolves.toMatchObject({ status: "signed-in", user: { id: "u2" } });
    expect(setState).toHaveBeenCalledExactlyOnceWith(await restored);
  });

  it("takes the new active organization even when an older probe with the same token finishes last", async () => {
    const { auth, calls } = session("saved-token");
    const previous = auth.refresh();
    const switched = auth.setActiveOrganization(team.id);
    expect(calls).toHaveLength(3);
    expect(calls[2]).toMatchObject({ path: "/api/auth/organization/set-active", method: "POST" });
    calls[2]!.respond(Response.json({}));
    await vi.waitFor(() => expect(calls).toHaveLength(5));
    calls[3]!.respond(me(team.id));
    calls[4]!.respond(organizations());
    await switched;
    calls[0]!.respond(me());
    calls[1]!.respond(organizations());
    await previous;
    expect(setState).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        session: expect.objectContaining({ activeOrganizationId: team.id }),
      }),
    );
  });
});
