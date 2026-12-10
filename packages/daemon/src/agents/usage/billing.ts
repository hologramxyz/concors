import { z } from "zod";
import type { AgentBilling } from "@concors/protocol";

/**
 * What each harness says its turns are paid with. Only what a harness reports is used: where it
 * says nothing clear, the answer is null and the chat shows nothing, rather than a guess that a
 * per-token bill is a subscription.
 */

const subscription = (plan: string | null = null): AgentBilling => ({
  kind: "subscription",
  plan,
  source: null,
});
const api = (source: string): AgentBilling => ({ kind: "api", plan: null, source });

/** Cloud providers Claude Code can run through, each billing its own account per token. */
const CLAUDE_CLOUDS: Record<string, string> = {
  bedrock: "Amazon Bedrock",
  vertex: "Google Vertex AI",
  foundry: "Microsoft Foundry",
  anthropicAws: "Claude on AWS",
  anthropicGoogleCloud: "Claude on Google Cloud",
};
const CLAUDE_KEYS: Record<string, string> = {
  ANTHROPIC_API_KEY: "ANTHROPIC_API_KEY",
  apiKeyHelper: "API key helper",
  "/login managed key": "Anthropic Console key",
};
/** Tokens that sign in to a Claude subscription rather than carry an API key. */
const CLAUDE_SUBSCRIPTION_TOKENS = new Set([
  "claude.ai",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR",
]);

const ClaudeAccount = z.object({
  subscriptionType: z.string().optional(),
  tokenSource: z.string().optional(),
  apiKeySource: z.string().optional(),
  apiProvider: z.string().optional(),
});

/**
 * Claude Code's account, from its initialization (or a turn's `system/init`). An API key wins
 * over a subscription sign-in: with `ANTHROPIC_API_KEY` set, Claude Code bills the key even
 * though claude.ai is signed in, and reports no subscription.
 */
export function claudeBilling(raw: unknown): AgentBilling | null {
  const parsed = ClaudeAccount.safeParse(raw);
  if (!parsed.success) return null;
  const { subscriptionType, tokenSource, apiKeySource, apiProvider } = parsed.data;
  if (apiProvider && apiProvider !== "firstParty") {
    const cloud = CLAUDE_CLOUDS[apiProvider];
    // A gateway may be a company's own subscription; nothing says which.
    return cloud ? api(cloud) : null;
  }
  if (apiKeySource && apiKeySource !== "none" && apiKeySource !== "oauth")
    return api(CLAUDE_KEYS[apiKeySource] ?? "API key");
  if (tokenSource === "ANTHROPIC_AUTH_TOKEN") return api("ANTHROPIC_AUTH_TOKEN");
  if (subscriptionType)
    return subscription(subscriptionType.replace(/^Claude\s+/i, "").trim() || null);
  if (tokenSource && CLAUDE_SUBSCRIPTION_TOKENS.has(tokenSource)) return subscription();
  return null;
}

const CodexAccount = z.object({
  account: z.object({ type: z.string(), planType: z.string().nullish() }).passthrough().nullable(),
});

/** Codex's `account/read`: signed in with ChatGPT, or an OpenAI API key. */
export function codexBilling(raw: unknown): AgentBilling | null {
  const parsed = CodexAccount.safeParse(raw);
  const account = parsed.success ? parsed.data.account : null;
  if (account?.type === "apiKey") return api("OpenAI API key");
  if (account?.type !== "chatgpt") return null;
  const plan = account.planType?.trim();
  return subscription(
    plan && plan !== "unknown"
      ? plan === plan.toLowerCase()
        ? plan[0]?.toUpperCase() + plan.slice(1)
        : plan
      : null,
  );
}

/**
 * agy answers `usage` this way when `"modelProvider": "gemini"` in its settings sends every turn
 * to the Gemini API, billed to `GEMINI_API_KEY` (or `GOOGLE_API_KEY`).
 */
export const ANTIGRAVITY_API_KEY = /not available with a Gemini API key/i;
export const ANTIGRAVITY_API_KEY_BILLING = api("Gemini API key");
export const ANTIGRAVITY_SUBSCRIPTION_BILLING = subscription();
