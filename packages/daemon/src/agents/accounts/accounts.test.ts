import { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { PassThrough, Readable, Writable } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentInfo } from "@concors/protocol";
import { AgentAccountSchema, ProviderRequestSchema } from "@concors/protocol";
import {
  AgentSideConnection,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
} from "@agentclientprotocol/sdk";
import { AntigravityAccount } from "./antigravity.ts";
import { CodexAccount } from "./codex.ts";
import { ClaudeAccount } from "./claude.ts";
import { OpenCodeAccount } from "./opencode.ts";
import { accountBackendFactory, AgentAccounts } from "./manager.ts";
import { ProviderRegistry } from "../providers/registry.ts";
import type { AccountBackend } from "./backend.ts";
import type { ConversationProvider } from "../providers/contract.ts";
import type { launch } from "../providers/launch.ts";

const info = { id: "agent", provider: "codex", directory: "/project" } as AgentInfo;
afterEach(() => vi.useRealTimers());
function backend() {
  let done: (error?: Error) => void = () => undefined;
  const value = {
    read: vi.fn(async () => ({
      connected: false,
      methods: [{ id: "test", label: "Connect", kind: "browser" as const }],
    })),
    start: vi.fn(async (_id: string, complete: (error?: Error) => void) => {
      done = complete;
      return { url: "https://auth.openai.com/codex/device", code: "secret-code" };
    }),
    complete: vi.fn(async (_code: string) => {
      done();
    }),
    close: vi.fn(async (): Promise<void> => undefined),
  } satisfies AccountBackend;
  return { ...value, finish: (error?: Error) => done(error) };
}
function provider(respond: (method: string, params?: unknown) => Promise<unknown>) {
  let notify: (method: string, params: unknown) => void = () => undefined;
  const value: ConversationProvider = {
    initialize: vi.fn(async () => undefined),
    request: vi.fn(respond),
    close: vi.fn(async (): Promise<void> => undefined),
    onFailure: () => undefined,
    onNotification: (fn) => {
      notify = fn;
      return () => undefined;
    },
  };
  return { value, notify: (method: string, params: unknown) => notify(method, params) };
}
describe("socket-scoped provider accounts", () => {
  it("keeps challenges private, rejects another client's code, and discards them on disconnect", async () => {
    const backends: ReturnType<typeof backend>[] = [];
    const connected = vi.fn();
    const accounts = new AgentAccounts(() => {
      const b = backend();
      backends.push(b);
      return b;
    }, connected);
    try {
      const flow = await accounts.request("one", info, { type: "start", methodId: "test" });
      expect(flow.challenge?.code).toBe("secret-code");
      expect((await accounts.request("two", info, { type: "read" })).challenge).toBeUndefined();
      await expect(
        accounts.request("two", info, {
          type: "complete",
          flowId: flow.challenge!.flowId,
          value: "private",
        }),
      ).rejects.toThrow("expired");
      await accounts.request("one", info, {
        type: "complete",
        flowId: flow.challenge!.flowId,
        value: "private",
      });
      expect(connected).toHaveBeenCalledWith(info);
      expect(backends[0]!.complete).toHaveBeenCalledWith("private");
      await accounts.detach("one");
      expect(backends[0]!.close).toHaveBeenCalled();
      expect(backends[1]!.close).not.toHaveBeenCalled();
    } finally {
      await accounts.close();
    }
  });
  it("cancels, expires and ignores late completions", async () => {
    vi.useFakeTimers();
    const b = backend();
    const connected = vi.fn();
    const accounts = new AgentAccounts(() => b, connected);
    const first = await accounts.request("one", info, { type: "start", methodId: "test" });
    await accounts.request("one", info, { type: "cancel", flowId: first.challenge!.flowId });
    b.finish();
    expect(connected).not.toHaveBeenCalled();
    const second = await accounts.request("one", info, { type: "start", methodId: "test" });
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    await expect(
      accounts.request("one", info, {
        type: "complete",
        flowId: second.challenge!.flowId,
        value: "code",
      }),
    ).rejects.toThrow("expired");
    expect(b.close).toHaveBeenCalledTimes(2);
    await accounts.close();
  });
  it("does not return provider errors that contain secrets", async () => {
    const b = backend();
    b.complete.mockRejectedValue(new Error("provider echoed sensitive-key"));
    const accounts = new AgentAccounts(() => b);
    const flow = await accounts.request("one", info, { type: "start", methodId: "test" });
    await expect(
      accounts.request("one", info, {
        type: "complete",
        flowId: flow.challenge!.flowId,
        value: "sensitive-key",
      }),
    ).rejects.not.toThrow("sensitive-key");
    expect(b.close).toHaveBeenCalled();
    await accounts.close();
  });
  it("rejects unsafe sign-in links", () => {
    for (const url of [
      "javascript:alert(1)",
      "http://example.com",
      "https://user:secret@example.com",
    ]) {
      expect(
        AgentAccountSchema.safeParse({
          status: "pending",
          methods: [],
          challenge: { flowId: crypto.randomUUID(), expiresAt: new Date().toISOString(), url },
        }).success,
      ).toBe(false);
    }
  });
});
it("uses Codex device auth and only accepts the matching login completion", async () => {
  const p = provider(async (method) => {
    if (method === "account/read") return { account: null, requiresOpenaiAuth: true };
    if (method === "account/login/start")
      return {
        loginId: "login",
        verificationUrl: "https://auth.openai.com/codex/device",
        userCode: "ABCD",
      };
    return {};
  });
  const account = new CodexAccount(p.value);
  const done = vi.fn();
  expect((await account.read()).connected).toBe(false);
  expect((await account.start("chatgpt", done)).code).toBe("ABCD");
  expect(p.value.request).toHaveBeenCalledWith("account/login/start", {
    type: "chatgptDeviceCode",
  });
  p.notify("account/login/completed", { loginId: "other", success: true });
  expect(done).not.toHaveBeenCalled();
  p.notify("account/login/completed", { loginId: "login", success: true });
  expect(done).toHaveBeenCalledWith(undefined);
  await account.close();
  expect(p.value.close).toHaveBeenCalled();
});
it("respects Codex installations that do not require OpenAI authentication", async () => {
  const p = provider(async () => ({ account: null, requiresOpenaiAuth: false }));
  const account = new CodexAccount(p.value);
  expect((await account.read()).connected).toBe(true);
  await account.close();
});
it("uses OpenCode's headless OAuth and writes API keys through its auth API", async () => {
  let finish: () => void = () => undefined;
  const p = provider(async (method) => {
    if (method === "account/providers")
      return { all: [{ id: "openai", name: "OpenAI" }], connected: [] };
    if (method === "account/methods")
      return {
        openai: [
          { type: "oauth", label: "ChatGPT (browser)" },
          { type: "oauth", label: "ChatGPT (headless)" },
          { type: "api", label: "API key" },
        ],
      };
    if (method === "account/authorize")
      return {
        url: "https://auth.openai.com/codex/device",
        method: "auto",
        instructions: "Enter code ABCD",
      };
    if (method === "account/callback")
      return new Promise((resolve) => {
        finish = () => resolve({});
      });
    return {};
  });
  const account = new OpenCodeAccount(p.value, async () => []);
  const read = await account.read();
  expect(read.methods.map((m) => m.id)).toEqual(["openai:1", "openai:2"]);
  const done = vi.fn();
  expect((await account.start("openai:1", done)).url).toContain("auth.openai.com");
  finish();
  await vi.waitFor(() => expect(done).toHaveBeenCalled(), { timeout: 10_000 });
  expect((await account.start("openai:2", done)).input).toBe("api-key");
  await account.complete("secret-key");
  expect(p.value.request).toHaveBeenCalledWith("account/key", {
    provider: "openai",
    method: 2,
    kind: "api-key",
    value: "secret-key",
  });
  await account.close();
});
function child() {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null as number | null,
    signalCode: null as NodeJS.Signals | null,
    kill() {
      this.signalCode = "SIGTERM";
      queueMicrotask(() => child.emit("close", null));
      return true;
    },
  });
  return child as unknown as ChildProcessWithoutNullStreams;
}
it("reads Claude status and forwards a pasted code on stdin without a terminal", async () => {
  const children: ChildProcessWithoutNullStreams[] = [];
  const spawn = vi.fn<typeof launch>(() => {
    const c = child();
    children.push(c);
    return c;
  });
  const account = new ClaudeAccount("/project", spawn);
  const read = account.read();
  children[0]!.stdout.emit("data", Buffer.from('{"loggedIn":false}'));
  children[0]!.emit("close", 1);
  expect((await read).connected).toBe(false);
  const done = vi.fn();
  const started = account.start("claudeai", done);
  children[1]!.stdout.emit("data", Buffer.from("Visit: https://claude.com/cai/oauth/"));
  children[1]!.stdout.emit(
    "data",
    Buffer.from("authorize?state=state\nPaste code here if prompted > "),
  );
  expect((await started).url).toBe("https://claude.com/cai/oauth/authorize?state=state");
  let input = "";
  children[1]!.stdin.on("data", (data) => {
    input += String(data);
  });
  await account.complete("test-code");
  expect(input).toBe("test-code\n");
  await expect(account.complete("bad\ncode")).rejects.toThrow("Invalid");
  children[1]!.emit("close", 0);
  expect(done).toHaveBeenCalledWith(undefined);
  expect(spawn).toHaveBeenCalledWith("claude", ["auth", "login", "--claudeai"], "/project");
  await account.close();
});

/** A stand-in for `agy acp`: signed out, it refuses `session/new` as the real one does. */
function antigravity(
  signedIn: () => boolean,
  closed: string[],
  refuse = () => RequestError.authRequired(),
) {
  const c = child();
  new AgentSideConnection(
    () => ({
      initialize: async () => ({
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: { sessionCapabilities: { close: {} } },
        authMethods: [],
      }),
      authenticate: async () => ({}),
      newSession: async () => {
        if (!signedIn()) throw refuse();
        return { sessionId: "check" };
      },
      unstable_closeSession: async ({ sessionId }) => {
        closed.push(sessionId);
        return {};
      },
      cancel: async () => undefined,
      prompt: async () => ({ stopReason: "end_turn" as const }),
    }),
    ndJsonStream(
      Writable.toWeb(c.stdout as PassThrough),
      Readable.toWeb(c.stdin as PassThrough) as ReadableStream<Uint8Array>,
    ),
  );
  return c;
}
it("checks Antigravity by opening a session in a folder of its own and signs in with Google's code", async () => {
  let signedIn = false;
  const closed: string[] = [];
  const children: ChildProcessWithoutNullStreams[] = [];
  const checks = await mkdtemp(join(tmpdir(), "concors-antigravity-"));
  const spawn = vi.fn<typeof launch>((_provider, args) => {
    // The worker that opened the session logs the account it signed in with.
    if (signedIn && !args.includes("--login"))
      writeFileSync(
        `${args[1]}.123`,
        "server_oauth.go:221] applyAuthResult: email=someone@example.test, authMethod=consumer\n",
      );
    const c = args.includes("--login") ? child() : antigravity(() => signedIn, closed);
    children.push(c);
    return c;
  });
  const deleted: string[][] = [];
  const cli = vi.fn<typeof launch>((_provider, args) => {
    deleted.push(args);
    const c = child();
    queueMicrotask(() => c.emit("close", 0));
    return c;
  });
  try {
    const account = new AntigravityAccount("/project", spawn, cli, checks);
    expect(await account.read()).toEqual({
      connected: false,
      methods: [{ id: "google", label: "Sign in with Google", kind: "browser" }],
    });
    // The check never opens a session where a workspace's Resume a chat would list it.
    // Each check logs to a file of its own, so checks of several accounts never mix them up.
    expect(spawn).toHaveBeenLastCalledWith(
      "antigravity",
      ["--log-file", expect.stringMatching(/check-[0-9a-f-]{36}\.log$/)],
      checks,
    );
    expect(deleted).toEqual([]);
    expect(() => account.start("gemini-api-key", vi.fn())).toThrow("Unknown sign-in method");
    const done = vi.fn();
    const started = account.start("google", done);
    const login = children.at(-1)!;
    login.stdout.emit(
      "data",
      Buffer.from("Open this link in a browser to log in with Google:\n\n"),
    );
    login.stdout.emit(
      "data",
      Buffer.from("  https://accounts.google.com/o/oauth2/auth?state=s\n\nThen paste the code"),
    );
    expect(await started).toMatchObject({
      url: "https://accounts.google.com/o/oauth2/auth?state=s",
      input: "code",
    });
    expect(spawn).toHaveBeenLastCalledWith("antigravity", ["--login"], "/project");
    let input = "";
    login.stdin.on("data", (data) => {
      input += String(data);
    });
    await account.complete(" 4/code ");
    expect(input).toBe("4/code\n");
    await expect(account.complete("bad\ncode")).rejects.toThrow("Invalid");
    signedIn = true;
    login.emit("close", 0);
    expect(done).toHaveBeenCalledWith(undefined);
    expect(await account.read()).toMatchObject({
      connected: true,
      label: "someone@example.test",
    });
    // `agy` keeps every session it opens, so the check deletes its own, and its logs.
    expect(closed).toEqual(["check"]);
    expect(deleted).toEqual([["conversations", "clean", "--yes", "check"]]);
    expect(await readdir(checks)).toEqual([]);
    await account.close();

    // A code Google refuses is said so, not as a generic failure.
    const retry = new AntigravityAccount("/project", spawn, cli, checks);
    const failed = vi.fn();
    const again = retry.start("google", failed);
    const second = children.at(-1)!;
    second.stdout.emit("data", Buffer.from("https://accounts.google.com/o/oauth2/auth?x=1\n"));
    await again;
    second.stderr.emit(
      "data",
      Buffer.from("couldn't log in: token exchange failed: invalid_grant"),
    );
    second.emit("close", 1);
    expect(failed.mock.calls[0]?.[0]?.message).toMatch(/did not accept that code/);
    await retry.close();

    // Only Google's own sign-in page is opened.
    const strange = new AntigravityAccount("/project", spawn, cli, checks);
    const rejected = strange.start("google", vi.fn());
    children.at(-1)!.stdout.emit("data", Buffer.from("https://example.com/login\n"));
    await expect(rejected).rejects.toThrow("Could not read Antigravity's sign-in link");
    await strange.close();
  } finally {
    await rm(checks, { recursive: true, force: true });
  }
});
it("does not mistake OpenCode free models for authenticated providers", async () => {
  const p = provider(async (method) =>
    method === "account/providers"
      ? { all: [{ id: "opencode", name: "OpenCode", source: "custom" }], connected: ["opencode"] }
      : {},
  );
  const anonymous = new OpenCodeAccount(p.value, async () => []);
  expect((await anonymous.read()).connected).toBe(false);
  await anonymous.close();
  const authenticated = new OpenCodeAccount(p.value, async () => ["opencode"]);
  expect((await authenticated.read()).connected).toBe(true);
  await authenticated.close();
});

it("queues overlapping account requests instead of failing them", async () => {
  let release: () => void = () => undefined;
  const b = backend();
  b.close.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const factory = vi.fn(() => b);
  const accounts = new AgentAccounts(factory);
  await accounts.request("one", info, { type: "read" });
  const starting = accounts.request("one", info, { type: "start", methodId: "test" });
  let second = false;
  const again = accounts.request("one", info, { type: "read" }).then((account) => {
    second = true;
    return account;
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  // The second waits while the first is still closing its earlier backend.
  expect(second).toBe(false);
  release();
  expect((await starting).status).toBe("pending");
  expect((await again).status).toBe("pending");
  expect(factory).toHaveBeenCalledTimes(2);
  await accounts.close();
});

it("offers Antigravity's sign-in whenever agy answers but will not open a session", async () => {
  const checks = await mkdtemp(join(tmpdir(), "concors-antigravity-refusal-"));
  try {
    // Not every build says "authentication required"; a check that cannot tell shows nothing.
    const spawn = vi.fn<typeof launch>(() =>
      antigravity(
        () => false,
        [],
        () => new RequestError(-32603, "error getting token source: You are not logged in"),
      ),
    );
    const cli = vi.fn<typeof launch>(() => child());
    const account = new AntigravityAccount("/project", spawn, cli, checks);
    expect((await account.read()).connected).toBe(false);
    expect(cli).not.toHaveBeenCalled();
    await account.close();
  } finally {
    await rm(checks, { recursive: true, force: true });
  }
});
it.skipIf(process.platform === "win32")(
  "gives Antigravity its own sign-in and leaves other ACP agents to their CLI",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "concors-account-acp-"));
    try {
      const agy = join(root, "agy");
      await writeFile(agy, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      const registry = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
      let revision = 0;
      for (const id of ["antigravity", "acp-gemini"]) {
        const result = registry.request(
          ProviderRequestSchema.parse({
            type: "provider.request",
            requestId: randomUUID(),
            operation: {
              kind: "save",
              expectedRevision: revision++,
              config: { id, label: id, engine: "acp", enabled: true, command: [agy, "acp"] },
            },
          }),
        );
        if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
      }
      const factory = accountBackendFactory(registry);
      const target = { id: "agent", directory: root };
      const account = factory({ ...target, provider: "antigravity" });
      expect(account).toBeInstanceOf(AntigravityAccount);
      await account.close();
      expect(() => factory({ ...target, provider: "acp-gemini" })).toThrow(
        "Sign in through this agent's CLI",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
it.skipIf(process.platform === "win32")(
  "checks a chat's account under the active subscription and Settings' under its own home",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "concors-account-credentials-"));
    try {
      // Reports which credential home it was started with as the signed-in account.
      const bin = join(root, "providers", "claude", "node_modules", ".bin");
      await mkdir(bin, { recursive: true });
      await writeFile(
        join(bin, "claude"),
        `#!/bin/sh\nprintf '{"loggedIn":true,"email":"%s"}' "\${CLAUDE_CONFIG_DIR:-default}"\n`,
        { mode: 0o755 },
      );
      const registry = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
      for (const operation of [
        {
          kind: "save",
          expectedRevision: 0,
          config: {
            id: "claude-work",
            label: "Claude — Work",
            engine: "claude",
            enabled: true,
            command: ["claude"],
            subscription: { nickname: "Work" },
          },
        },
        { kind: "activate", engine: "claude", id: "claude-work", expectedRevision: 1 },
      ]) {
        const result = registry.request(
          ProviderRequestSchema.parse({
            type: "provider.request",
            requestId: randomUUID(),
            operation,
          }),
        );
        if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
      }
      const work = join(root, "accounts", "claude", "claude-work");
      const factory = accountBackendFactory(registry);
      const label = async (target: Parameters<typeof factory>[0]) => {
        const account = factory(target);
        try {
          return (await account.read()).label;
        } finally {
          await account.close();
        }
      };
      // A chat runs under the active subscription, so its prompt must not ask to sign in again.
      expect(await label({ id: "agent", provider: "claude", directory: root })).toBe(work);
      // Settings keeps addressing each configuration's own home.
      const settings = { directory: root, ownCredentials: true };
      expect(await label({ id: "provider-account:claude", provider: "claude", ...settings })).toBe(
        "default",
      );
      expect(
        await label({ id: "provider-account:claude-work", provider: "claude-work", ...settings }),
      ).toBe(work);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
