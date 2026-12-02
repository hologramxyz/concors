import { expect, it } from "vitest";
import type { AgentInfo, BotTagOperation } from "@concors/protocol";
import type { Identity } from "../access/identity.ts";
import type { Principal, TokenVerifier } from "./auth.ts";
import { createLogger } from "./log.ts";
import {
  cardReport,
  createDirectMessages,
  type DirectMessageInbox,
  type HostFollower,
} from "./direct-messages.ts";

const logger = createLogger(() => undefined);
const SESSION = "33333333-3333-4333-8333-333333333333";

function agent(overrides: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id: SESSION,
    projectId: "11111111-1111-4111-8111-111111111111",
    name: "Untitled",
    tabName: "Pricing page fix",
    provider: "codex",
    model: null,
    directory: "/tmp",
    threadId: null,
    turnId: null,
    status: "working",
    pending: [],
    attention: null,
    error: null,
    startedAt: new Date().toISOString(),
    turnStartedAt: null,
    updatedAt: new Date().toISOString(),
    revision: 0,
    ...overrides,
  } as AgentInfo;
}

const tag = (overrides: Partial<DirectMessageInbox["tags"][number]> = {}) => ({
  id: "44444444-4444-4444-8444-444444444444",
  conversationId: "55555555-5555-4555-8555-555555555555",
  conversationName: "Launch crew",
  botId: "66666666-6666-4666-8666-666666666666",
  text: "@Growthooor status?",
  by: { kind: "person" as const, name: "Dashk" },
  tagger: { userId: "u-dashk", name: "Dashk" },
  token: "token-for-dashk",
  context: [],
  members: [],
  ...overrides,
});

function harness(inboxes: DirectMessageInbox[], verify: (token: string) => Principal) {
  const posted: { path: string; body: unknown }[] = [];
  const asked: { identity: Identity; operation: BotTagOperation }[] = [];
  let followed: HostFollower | undefined;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname.replace(/^\/api\/v1\/agent(\/dm)?/, "");
    if (path === "/inbox") {
      const next = inboxes.shift();
      if (!next) {
        // Nothing more: hold like the control plane would, until stopped.
        await new Promise((_, reject) =>
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        );
      }
      return new Response(JSON.stringify(next), { status: 200 });
    }
    posted.push({ path, body: JSON.parse(String(init?.body)) });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  const verifier: TokenVerifier = { verify: async (token) => verify(token) };
  const dm = createDirectMessages({
    controlPlaneUrl: "https://api.concors.test",
    machineId: "m1",
    agentToken: "secret",
    verifier,
    host: async () => ({ port: 1, token: "host" }) as never,
    logger,
    fetchImpl,
    answer: async (identity, operation) => {
      asked.push({ identity, operation });
      return { status: "answered", text: `Answer for ${identity.person.name}` };
    },
    follow: (on) => {
      followed = on;
      return { stop: () => undefined };
    },
    retryMs: 10,
  });
  return {
    dm,
    posted,
    asked,
    follow: (a: AgentInfo) => followed?.agent(a),
    names: (workspaces: { id: string; name: string }[]) => followed?.workspaces(workspaces),
  };
}

const principal = (userId: string, access: Principal["access"]): Principal => ({
  userId,
  sessionId: "control-plane:dm-tag",
  organizationId: "org",
  expiresAt: Date.now() + 60_000,
  access,
  name: userId === "u-dashk" ? "Dashk" : "Tong",
});

it("asks the bot to answer as the person who tagged, and posts the answer back", async () => {
  const grants = [{ p: "11111111-1111-4111-8111-111111111111", r: "watch" as const }];
  const h = harness([{ tags: [tag()], cards: [] }], () =>
    principal("u-dashk", { kind: "guest", grants }),
  );
  h.dm.start();
  await expect.poll(() => h.posted.length).toBe(1);
  await h.dm.stop();
  expect(h.asked[0]!.identity).toEqual({
    person: { id: "u-dashk", name: "Dashk" },
    owner: false,
    grants,
    channel: "dm",
  });
  expect(h.asked[0]!.operation).toMatchObject({ kind: "answer-tag", text: "@Growthooor status?" });
  expect(h.posted[0]).toEqual({
    path: "/tags/44444444-4444-4444-8444-444444444444/answer",
    body: { status: "answered", text: "Answer for Dashk" },
  });
});

it("never answers a tag whose token names someone else", async () => {
  const h = harness([{ tags: [tag()], cards: [] }], () => principal("u-tong", { kind: "owner" }));
  h.dm.start();
  await expect.poll(() => h.posted.length).toBe(1);
  await h.dm.stop();
  expect(h.asked).toEqual([]);
  expect(h.posted[0]!.body).toMatchObject({ status: "failed" });
});

it("reports the chats session cards show, only when something changed", async () => {
  const h = harness(
    [
      {
        tags: [],
        cards: [{ projectId: "11111111-1111-4111-8111-111111111111", sessionId: SESSION }],
      },
    ],
    () => principal("u-tong", { kind: "owner" }),
  );
  h.dm.start();
  await expect.poll(() => typeof h.follow).toBe("function");
  h.follow(
    agent({ changes: { files: 4, added: 1, removed: 1, updatedAt: new Date().toISOString() } }),
  );
  h.follow(agent({ id: "77777777-7777-4777-8777-777777777777", tabName: "Not on a card" }));
  await expect.poll(() => h.posted.length, { timeout: 5000 }).toBe(1);
  expect(h.posted[0]).toEqual({
    path: "/cards",
    body: {
      sessions: [
        {
          sessionId: SESSION,
          projectId: "11111111-1111-4111-8111-111111111111",
          name: "Pricing page fix",
          status: "working",
          filesChanged: 4,
          onlyMe: null,
        },
      ],
    },
  });
  h.follow(
    agent({ changes: { files: 4, added: 1, removed: 1, updatedAt: new Date().toISOString() } }),
  );
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(h.posted).toHaveLength(1);
  await h.dm.stop();
});

it("says what a card shows: status, changed files and whose Only me it is", () => {
  expect(cardReport(agent({ status: "needs_input" })).status).toBe("needs_you");
  expect(cardReport(agent({ status: "done" })).status).toBe("done");
  expect(cardReport(agent({ status: "idle", backgroundAgents: 1 })).status).toBe("working");
  expect(
    cardReport(agent({ onlyMe: true, createdBy: { id: "u-simone", name: "Simone" } })).onlyMe,
  ).toEqual({ userId: "u-simone" });
  expect(
    cardReport(agent({ onlyMe: true, createdBy: { id: "local", name: "", owner: true } })).onlyMe,
  ).toEqual({ owner: true });
});

it("reports new names of what is shared here, once each, never an Only me chat's", async () => {
  const P = "11111111-1111-4111-8111-111111111111";
  const PRIVATE = "88888888-8888-4888-8888-888888888888";
  const h = harness(
    [{ tags: [], cards: [], shares: { workspaces: [P], chats: [SESSION, PRIVATE] } }],
    () => principal("u-tong", { kind: "owner" }),
  );
  h.dm.start();
  await expect.poll(() => typeof h.follow).toBe("function");
  h.names([
    { id: P, name: "Site" },
    { id: "22222222-2222-4222-8222-222222222222", name: "Not shared" },
  ]);
  h.follow(agent({ name: "Pricing page" }));
  h.follow(agent({ id: PRIVATE, name: "Secret plan", onlyMe: true }));
  await expect.poll(() => h.posted.length, { timeout: 5000 }).toBe(1);
  expect(h.posted[0]).toEqual({
    path: "/shares/names",
    body: {
      workspaces: [{ projectId: P, name: "Site" }],
      chats: [{ sessionId: SESSION, name: "Pricing page" }],
    },
  });
  // The same names again are not reported; a rename is.
  h.names([{ id: P, name: "Site" }]);
  h.follow(agent({ name: "Pricing page" }));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(h.posted).toHaveLength(1);
  h.follow(agent({ name: "Pricing page v2" }));
  await expect.poll(() => h.posted.length, { timeout: 5000 }).toBe(2);
  expect(h.posted[1]).toEqual({
    path: "/shares/names",
    body: { workspaces: [], chats: [{ sessionId: SESSION, name: "Pricing page v2" }] },
  });
  await h.dm.stop();
});
