import { describe, expect, it } from "vitest";
import {
  MobileApiCallSchema,
  MobileActionSchema,
  MobilePreferencesSchema,
  MobileStateSchema,
  parseMobileRendererMessage,
  previewPageUrl,
} from "./mobile-bridge.ts";
describe("mobile host boundary", () => {
  it("limits bot automations to named per-room operations and bounded schedules", () => {
    const room = [crypto.randomUUID(), crypto.randomUUID()];
    const id = crypto.randomUUID();
    const list = { method: "teamAutomations", args: room };
    expect(MobileApiCallSchema.parse(list)).toEqual(list);
    expect(MobileApiCallSchema.safeParse({ ...list, args: [room[0], "bad"] }).success).toBe(false);
    const call = (command: unknown) => ({
      method: "changeTeamAutomation",
      args: [...room, command],
    });
    const save = {
      kind: "save",
      name: "Briefing",
      prompt: "Summarize",
      trigger: { kind: "webhook" },
    };
    for (const command of [
      save,
      {
        ...save,
        id,
        trigger: { kind: "weekly", days: [1, 5], time: "09:30", timezone: "Europe/Berlin" },
      },
      { ...save, trigger: { kind: "interval", minutes: 30 } },
      { kind: "enable", id, enabled: false },
      { kind: "rotate", id },
      { kind: "delete", id },
    ])
      expect(MobileApiCallSchema.parse(call(command))).toEqual(call(command));
    expect(MobileApiCallSchema.parse(call({ ...save, token: "private" }))).toEqual(call(save));
    for (const command of [
      { ...save, prompt: "x".repeat(3501) },
      { ...save, name: " " },
      { ...save, trigger: { kind: "interval", minutes: 1 } },
      { ...save, trigger: { kind: "weekly", days: [0], time: "25:00", timezone: "UTC" } },
      { kind: "enable", id },
      { kind: "rotate", id: "bad" },
      { kind: "run", id },
    ])
      expect(MobileApiCallSchema.safeParse(call(command)).success).toBe(false);
  });
  it("lets a phone create one bot's reply key, addressed only by team and bot", () => {
    const call = { method: "issueBotReplyKey", args: [crypto.randomUUID(), crypto.randomUUID()] };
    expect(MobileApiCallSchema.parse(call)).toEqual(call);
    for (const args of [[call.args[0]], [call.args[0], "bad"], [...call.args, { url: "x" }]])
      expect(MobileApiCallSchema.safeParse({ ...call, args }).success).toBe(false);
  });
  it("lets a finished bot step name the chat it ran in, so the server can bind it to the job", () => {
    const args = [crypto.randomUUID(), "local", crypto.randomUUID(), "done", "ok"];
    const call = { method: "teamAction", args: [...args, crypto.randomUUID()] };
    expect(MobileApiCallSchema.parse(call)).toEqual(call);
    expect(MobileApiCallSchema.parse({ ...call, args })).toEqual({ ...call, args });
    expect(MobileApiCallSchema.safeParse({ ...call, args: [...args, "bad"] }).success).toBe(false);
  });
  it("forwards a team bot's originating daemon without sending workspace details", () => {
    const binding = { machine: "local", daemonId: crypto.randomUUID() };
    const message = { id: crypto.randomUUID(), text: "@agent review this", binding };
    const args = [crypto.randomUUID(), crypto.randomUUID()];
    expect(
      MobileApiCallSchema.parse({
        method: "sendTeamMessage",
        args: [...args, { ...message, binding: { ...binding, layout: "private" } }],
      }),
    ).toEqual({ method: "sendTeamMessage", args: [...args, message] });
  });
  it("accepts bounded installation metadata and discards unrelated fields", () => {
    expect(
      MobileStateSchema.shape.app.parse({ version: "0.1.0", build: "12", token: "secret" }),
    ).toEqual({ version: "0.1.0", build: "12" });
    expect(MobileStateSchema.shape.app.parse(undefined)).toBeUndefined();
    expect(MobileStateSchema.shape.app.parse({ version: "0.1.0", build: null })).toEqual({
      version: "0.1.0",
      build: null,
    });
    expect(
      MobileStateSchema.shape.app.safeParse({ version: "0.1.0", build: "1".repeat(101) }).success,
    ).toBe(false);
  });
  it("preserves display-only profile avatars without forwarding account credentials", () => {
    const profile = {
      name: "Test User",
      email: "test@example.com",
      image: "https://github.com/test-user.png?size=96",
    };
    expect(
      MobileStateSchema.shape.profile.parse({ ...profile, token: "secret", password: "secret" }),
    ).toEqual(profile);
    expect(
      MobileStateSchema.shape.profile.parse({ name: "User", email: "user@example.com" }),
    ).toEqual({ name: "User", email: "user@example.com", image: null });
  });
  it("does not expose credentials, connection tickets, arbitrary URLs or method invocation", () => {
    for (const method of [
      "fetch",
      "tokens",
      "connectMachine",
      "completeNativeSignIn",
      "getMe",
      "__proto__",
      "constructor",
    ])
      expect(MobileApiCallSchema.safeParse({ method, args: [] }).success).toBe(false);
    expect(
      parseMobileRendererMessage({
        type: "action",
        scope: "one",
        requestId: crypto.randomUUID(),
        action: { kind: "evaluate", code: "alert(1)" },
      }),
    ).toBeNull();
  });
  it("allows only bounded preview identities across the credential-free renderer bridge", () => {
    expect(
      MobileActionSchema.parse({
        kind: "open-preview",
        preview: { port: 5173, protocol: "http", token: "secret" },
        url: "https://attacker.example",
      }),
    ).toEqual({ kind: "open-preview", preview: { port: 5173, protocol: "http" } });
    for (const preview of [
      { port: 0, protocol: "http" },
      { port: 65536, protocol: "http" },
      { port: 5173, protocol: "file" },
    ])
      expect(MobileActionSchema.safeParse({ kind: "open-preview", preview }).success).toBe(false);
  });
  it("carries the page a preview link named, as a path and never an address", () => {
    const preview = { port: 5173, protocol: "http" };
    expect(
      MobileActionSchema.parse({ kind: "open-preview", preview, path: "/mockup.html?a=1" }),
    ).toEqual({ kind: "open-preview", preview, path: "/mockup.html?a=1" });
    for (const path of ["https://attacker.example/", "//attacker.example/", "mockup.html"])
      expect(MobileActionSchema.safeParse({ kind: "open-preview", preview, path }).success).toBe(
        false,
      );
    expect(
      previewPageUrl("https://5173.m.concors.app/#access_token=t", "/mockup.html?a=1", "/login"),
    ).toBe("https://5173.m.concors.app/mockup.html?a=1#access_token=t");
    expect(
      previewPageUrl("https://5173.m.concors.app/login#access_token=t", "/mockup.html", "/login"),
    ).toBe("https://5173.m.concors.app/login#access_token=t&path=%2Fmockup.html");
  });
  it("validates arguments, sizes and supported device preferences", () => {
    expect(MobileApiCallSchema.safeParse({ method: "listMachines", args: [] }).success).toBe(true);
    expect(
      MobileApiCallSchema.safeParse({ method: "listMachines", args: [{ organizationId: "org" }] })
        .success,
    ).toBe(true);
    expect(
      MobileApiCallSchema.safeParse({
        method: "createMachine",
        args: [{ name: "", size: "medium", region: "us" }],
      }).success,
    ).toBe(false);
    expect(MobilePreferencesSchema.safeParse({ theme: "light", corners: "subtle" }).success).toBe(
      true,
    );
    expect(MobilePreferencesSchema.safeParse({ theme: "custom", corners: "sharp" }).success).toBe(
      false,
    );
    expect(
      MobilePreferencesSchema.parse({ theme: "system", corners: "rounded", followUps: "queue" })
        .followUps,
    ).toBe("queue");
    expect(
      MobilePreferencesSchema.safeParse({ theme: "system", corners: "rounded", followUps: "send" })
        .success,
    ).toBe(false);
  });
  it("ignores malformed, oversized and unauthenticated envelopes", () => {
    expect(parseMobileRendererMessage("not json")).toBeNull();
    expect(parseMobileRendererMessage(" ".repeat(5_000_001))).toBeNull();
    expect(parseMobileRendererMessage({ type: "action", action: { kind: "sign-out" } })).toBeNull();
    expect(
      parseMobileRendererMessage({ type: "protocol", message: { type: "workspace.subscribe" } }),
    ).toBeNull();
    expect(parseMobileRendererMessage(JSON.stringify({ type: "ready" }))).toEqual({
      type: "ready",
    });
  });
  it("keeps a connected bot's provider on a message, and nothing else unlisted", () => {
    const team = "7b0c1c5e-3d7b-4f0e-9a51-6f1f6a1f3c11";
    const message = { id: team, text: "hello", binding: null };
    const sent = (extra: object) =>
      MobileApiCallSchema.safeParse({
        method: "sendTeamMessage",
        args: [team, team, { ...message, ...extra }],
      });
    for (const external of ["devin", "grok-bot"])
      expect(sent({ external }).data?.args[2]).toEqual({ ...message, external });
    expect(sent({ token: "secret" }).data?.args[2]).toEqual(message);
    expect(sent({ external: "other" }).success).toBe(false);
  });
  it("lets a phone control a bot task, and never pass on what its chat wrote", () => {
    const uuid = "7b0c1c5e-3d7b-4f0e-9a51-6f1f6a1f3c11";
    const parse = (method: string, ...args: unknown[]) =>
      MobileApiCallSchema.safeParse({ method, args });
    for (const kind of ["pause", "resume", "stop", "done"])
      expect(parse("updateTeamTask", uuid, uuid, { kind }).success, kind).toBe(true);
    const binding = { machine: "machine", daemonId: uuid };
    expect(parse("updateTeamTask", uuid, uuid, { kind: "retry", binding }).success).toBe(true);
    expect(parse("updateTeamTask", uuid, uuid, { kind: "delete" }).success).toBe(false);
    const report = { machine: "machine", project: uuid, sessionId: uuid, state: "working" };
    expect(
      parse("teamActionProgress", uuid, { ...report, activity: "reading", note: "secret" }).data
        ?.args[1],
    ).toEqual({ ...report, activity: "reading" });
    expect(parse("teamActionProgress", uuid, { ...report, activity: "cat .env" }).success).toBe(
      false,
    );
    const answer = { id: uuid, text: "Yes", binding: null, answer: true };
    expect(parse("sendTeamMessage", uuid, uuid, answer).data?.args[2]).toEqual(answer);
  });
  it("lets a phone connect a bot from a copied prompt, for the named providers only", () => {
    const team = "7b0c1c5e-3d7b-4f0e-9a51-6f1f6a1f3c11";
    for (const call of [
      { method: "createBotSetup", args: [team, { provider: "devin", name: "devin" }] },
      { method: "createBotSetup", args: [team, { provider: "grok-bot", name: "grok" }] },
      { method: "botSetup", args: [team, "setup-id"] },
      { method: "cancelBotSetup", args: [team, "setup-id"] },
    ])
      expect(MobileApiCallSchema.safeParse(call).success, JSON.stringify(call)).toBe(true);
    for (const call of [
      { method: "createBotSetup", args: ["team", { provider: "devin", name: "devin" }] },
      { method: "createBotSetup", args: [team, { provider: "other", name: "devin" }] },
      { method: "botSetup", args: [team] },
      { method: "cancelBotSetup", args: [team, ""] },
    ])
      expect(MobileApiCallSchema.safeParse(call).success, JSON.stringify(call)).toBe(false);
  });
  it("lets a phone set up a connected bot's replies, by prompt or by key", () => {
    const team = "7b0c1c5e-3d7b-4f0e-9a51-6f1f6a1f3c11";
    const bot = "0f6a2c1d-5b1e-4c57-8f0a-2c9f3a7d4e22";
    for (const method of ["createBotReplySetup", "issueBotReplyKey"]) {
      expect(MobileApiCallSchema.safeParse({ method, args: [team, bot] }).success).toBe(true);
      for (const args of [[team], [team, "bot"], [team, bot, "extra"]])
        expect(MobileApiCallSchema.safeParse({ method, args }).success).toBe(false);
    }
  });
  it("bounds GitHub and machine metadata calls without exposing credentials", () => {
    for (const call of [
      { method: "githubStatus", args: [] },
      { method: "connectGitHub", args: [] },
      { method: "disconnectGitHub", args: [] },
      { method: "githubAccounts", args: [] },
      { method: "githubAccounts", args: [2] },
      { method: "githubRepositories", args: [123, 2] },
      { method: "prepareGitHubMachine", args: ["machine", "org/repo"] },
      { method: "renameMachine", args: ["machine", "build-server"] },
      { method: "updateMachineIcon", args: ["machine", "🚀"] },
      { method: "updateMachineIcon", args: ["machine", null] },
    ])
      expect(MobileApiCallSchema.safeParse(call).success, JSON.stringify(call)).toBe(true);
    for (const call of [
      { method: "githubAccounts", args: [0] },
      { method: "githubRepositories", args: [-1] },
      { method: "githubRepositories", args: [123, 1.5] },
      { method: "prepareGitHubMachine", args: ["machine", "https://other.example/repo"] },
      { method: "prepareGitHubMachine", args: ["machine", "org/.."] },
      { method: "renameMachine", args: ["machine", "invalid name"] },
      { method: "updateMachineIcon", args: ["machine", "text"] },
      { method: "githubToken", args: [] },
    ])
      expect(MobileApiCallSchema.safeParse(call).success, JSON.stringify(call)).toBe(false);
  });
});

describe("folded workspaces in mobile preferences", () => {
  it("loads preferences saved before they were kept, with none folded", () => {
    const saved = { theme: "dark", corners: "subtle", sound: true };
    expect(MobilePreferencesSchema.parse(saved)).toEqual({ ...saved, collapsedWorkspaces: [] });
    // A preference action from a renderer that predates them is still accepted.
    expect(MobileActionSchema.safeParse({ kind: "preferences", preferences: saved }).success).toBe(
      true,
    );
  });

  it("keeps the folded workspaces with the other choices", () => {
    const preferences = {
      theme: "system",
      corners: "rounded",
      sound: false,
      collapsedWorkspaces: ["33333333-3333-4333-8333-333333333333"],
    };
    expect(MobilePreferencesSchema.parse(preferences)).toEqual(preferences);
    expect(
      MobilePreferencesSchema.safeParse({
        ...preferences,
        collapsedWorkspaces: Array.from({ length: 201 }, (_, index) => `workspace-${index}`),
      }).success,
    ).toBe(false);
  });
});

describe("an unfolded phone's sides in mobile preferences", () => {
  const preferences = { theme: "dark", corners: "subtle", sound: true, collapsedWorkspaces: [] };

  it("loads preferences saved before they were kept", () => {
    expect(MobilePreferencesSchema.parse(preferences).paneSides).toBeUndefined();
  });

  it("keeps each project's sides and the panes placed on them", () => {
    const paneSides = { "project-1": { shown: ["pane-b", "pane-a"], placed: ["pane-b"] } };
    expect(MobilePreferencesSchema.parse({ ...preferences, paneSides })).toEqual({
      ...preferences,
      paneSides,
    });
    expect(
      MobilePreferencesSchema.parse({
        ...preferences,
        paneSides: { "project-1": { shown: ["pane-a"] } },
      }).paneSides,
    ).toEqual({ "project-1": { shown: ["pane-a"], placed: [] } });
  });
});
