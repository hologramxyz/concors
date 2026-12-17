import { describe, expect, it } from "vitest";

import { claudeBilling, codexBilling } from "./billing.ts";
import { readAntigravityReport } from "./antigravity-usage.ts";

describe("billing", () => {
  it("reads Claude Code's account: a subscription, or what an API charge goes to", () => {
    // As Claude Code 0.3.246 reports them: signed in to Max, then with ANTHROPIC_API_KEY set too.
    expect(claudeBilling({ subscriptionType: "Claude Max", apiProvider: "firstParty" })).toEqual({
      kind: "subscription",
      plan: "Max",
      source: null,
    });
    expect(
      claudeBilling({
        tokenSource: "claude.ai",
        apiKeySource: "ANTHROPIC_API_KEY",
        apiProvider: "firstParty",
      }),
    ).toEqual({ kind: "api", plan: null, source: "ANTHROPIC_API_KEY" });
    expect(claudeBilling({ apiKeySource: "/login managed key" })).toMatchObject({
      kind: "api",
      source: "Anthropic Console key",
    });
    expect(claudeBilling({ apiProvider: "bedrock" })).toMatchObject({
      kind: "api",
      source: "Amazon Bedrock",
    });
    expect(claudeBilling({ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" })).toMatchObject({
      kind: "subscription",
      plan: null,
    });
    expect(claudeBilling({ tokenSource: "ANTHROPIC_AUTH_TOKEN" })).toMatchObject({ kind: "api" });
    // A turn's init says only "none" without a key: that alone is no subscription.
    expect(claudeBilling({ apiKeySource: "none" })).toBeNull();
    expect(claudeBilling({ apiProvider: "gateway" })).toBeNull();
    expect(claudeBilling(undefined)).toBeNull();
  });

  it("reads Codex's account: ChatGPT with its plan, or an API key", () => {
    expect(codexBilling({ account: { type: "chatgpt", email: "a@b.c", planType: "pro" } })).toEqual(
      { kind: "subscription", plan: "Pro", source: null },
    );
    expect(codexBilling({ account: { type: "chatgpt", planType: "unknown" } })).toMatchObject({
      kind: "subscription",
      plan: null,
    });
    expect(codexBilling({ account: { type: "apiKey" } })).toEqual({
      kind: "api",
      plan: null,
      source: "OpenAI API key",
    });
    expect(codexBilling({ account: null, requiresOpenaiAuth: false })).toBeNull();
  });

  it("tells Antigravity's Google quota from a Gemini API key by its usage answer", () => {
    // agy 1.5.26 with "modelProvider": "gemini" and GEMINI_API_KEY set.
    const key = readAntigravityReport(
      "error: usage is not available with a Gemini API key; see https://aistudio.google.com/usage for the key's usage\n",
    );
    expect(key.billing).toEqual({ kind: "api", plan: null, source: "Gemini API key" });
    expect(key.usage).toMatchObject({ status: "unsupported", windows: [] });
    const quota = readAntigravityReport(
      JSON.stringify({
        status: "SUCCESS",
        command: {
          data: {
            groups: [
              {
                name: "Gemini Models",
                buckets: [{ id: "w", name: "Weekly Limit Remaining", remaining_fraction: 0.9 }],
              },
            ],
          },
        },
      }),
    );
    expect(quota.billing).toEqual({ kind: "subscription", plan: null, source: null });
    expect(quota.usage.status).toBe("available");
    expect(readAntigravityReport("Please sign in to continue").billing).toBeNull();
    expect(readAntigravityReport("garbage").billing).toBeNull();
  });
});
