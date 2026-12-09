import { providerPresets } from "@concors/protocol";

/**
 * What someone signs into for a provider, which is not always the agent's own name: Codex runs on
 * a ChatGPT account, Claude Code on a Claude one and Antigravity on a Google one. OpenCode takes a
 * key from whichever model provider it is set up for, so that is all that can be said of it. A
 * provider whose engine is not known here goes by its own label.
 */
export function accountName(engine: string | undefined, label: string, provider?: string) {
  if (provider === "antigravity") return "Google";
  if (engine === "codex") return "ChatGPT";
  if (engine === "claude") return "Claude";
  if (engine === "opencode") return "model provider";
  return label;
}

/**
 * Whether a chat's agent signs in through Concors. Antigravity runs on the shared ACP engine, whose
 * other agents do not, so it is told apart by its provider.
 */
export function signsInThroughConcors(engine: string | undefined, provider: string) {
  return provider === "antigravity" || ["codex", "claude", "opencode"].includes(engine ?? provider);
}

/** What a subscription added without a name is stored under; it says nothing worth repeating. */
export const UNNAMED_SUBSCRIPTION = "Account";

/** A model catalog does not say each provider's engine, but a built-in provider's ID settles it. */
export function presetEngine(providerId: string) {
  return providerPresets.find((preset) => preset.id === providerId)?.engine;
}

/**
 * The CLI a chat runs, as the machine's provider list names it. A subscription runs its engine's
 * CLI (`claude-work` runs `claude`). Antigravity runs on the shared ACP engine, so its engine
 * (`acp`) names no CLI: it goes by its own id.
 */
export function agentCli(agent: { engine?: string | undefined; provider: string }) {
  return agent.provider === "antigravity" ? agent.provider : (agent.engine ?? agent.provider);
}
