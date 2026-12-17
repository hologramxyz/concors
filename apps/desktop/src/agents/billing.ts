import type { AgentBilling } from "@concors/protocol";

export interface BillingView {
  /** The few words in the composer. */
  label: string;
  /** What the chat is paid with, and how to change it, in a sentence or two. */
  detail: string;
  /** Charged per token, which a person should not run into by mistake. */
  warning: boolean;
}

/** How to stop paying per token, for the sources a harness names. */
const SWITCH: Record<string, string> = {
  ANTHROPIC_API_KEY:
    "To use your Claude subscription instead, remove ANTHROPIC_API_KEY from this machine's environment and restart the chat.",
  "Anthropic Console key":
    "To use your Claude subscription instead, sign in to Claude.ai with /login.",
  "OpenAI API key": "To use your ChatGPT plan instead, sign in to Codex with ChatGPT.",
  "Gemini API key":
    "To use your Google account's quota instead, remove \"modelProvider\" from agy's settings.json and restart the chat.",
};

/**
 * What the composer says a chat is paid with: only a per-token charge, which a person should not
 * run into by mistake. A subscription, or a harness that does not say, shows nothing.
 */
export function billingView(billing: AgentBilling | null | undefined): BillingView | null {
  if (billing?.kind !== "api") return null;
  const source = billing.source ?? "an API key";
  const key = /key|token/i.test(source);
  return {
    label: key ? "API key" : `API · ${source}`,
    detail: [`Charged per token to ${source}, not a subscription.`, SWITCH[source]]
      .filter(Boolean)
      .join(" "),
    warning: true,
  };
}
