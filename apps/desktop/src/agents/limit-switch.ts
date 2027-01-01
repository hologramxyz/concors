import { undotted } from "@concors/client-core";
import type { AgentInfo, AgentPlanUsage, ProviderStatus } from "@concors/protocol";
import { currentWindow, percentLabel, resetLabel } from "./usage-labels";

/**
 * What a chat offers when its account reaches a plan limit: the machine's other accounts for the
 * same engine. Switching is the machine-wide choice Settings makes (see
 * docs/agent-subscriptions.md), offered where the limit is felt instead of three screens away.
 */

/**
 * The accounts this engine could switch to: every other enabled subscription, and the machine's
 * own sign-in while a subscription is the one in use.
 */
export function limitSwitchChoices(providers: ProviderStatus[], engine: string): ProviderStatus[] {
  const base = providers.find((p) => p.id === engine && p.engine === engine && !p.subscription);
  const subscriptions = providers.filter((p) => p.subscription && p.engine === engine && p.enabled);
  const inUse = subscriptions.some((p) => p.active);
  return [...subscriptions.filter((p) => !p.active), ...(inUse && base?.enabled ? [base] : [])];
}

/** The most an account has used of any window, so the roomiest account is offered first. */
export function busiestWindow(usage: AgentPlanUsage | null | undefined): number | null {
  if (usage?.status !== "available") return null;
  const used = usage.windows
    .map((w) => currentWindow(w).usedPercent)
    .flatMap((percent) => (percent === null ? [] : [percent]));
  return used.length ? Math.max(...used) : null;
}

/** The two windows nearest their limit, which is what decides whether an account has room. */
export function usageGlance(usage: AgentPlanUsage | null | undefined): string | null {
  if (usage?.status !== "available") return null;
  const windows = usage.windows
    .map((w) => currentWindow(w))
    .filter((w) => w.usedPercent !== null)
    .sort((a, b) => (b.usedPercent ?? 0) - (a.usedPercent ?? 0))
    .slice(0, 2);
  return windows.length
    ? windows.map((w) => `${undotted(w.label)} ${percentLabel(w.usedPercent)}`).join(", ")
    : null;
}

export function limitHeadline(engine: string, resetsAt: string | null, now = Date.now()): string {
  const account =
    engine === "codex" ? "ChatGPT account" : engine === "claude" ? "Claude account" : "account";
  const reset = resetLabel(resetsAt, now);
  // A reset already passed says nothing useful here; trying again is the answer then.
  return `This ${account} reached its usage limit${reset && reset !== "resetting now" ? `, ${reset}` : ""}`;
}

/** The account in use, which is the one that reached its limit. */
export function limitedAccount(providers: ProviderStatus[], engine: string): ProviderStatus | null {
  return (
    providers.find((p) => p.engine === engine && p.active && p.subscription) ??
    providers.find((p) => p.id === engine && p.engine === engine && !p.subscription) ??
    null
  );
}

/**
 * What tells one offered account from another when their names match, which they do whenever the
 * same email is signed in twice: where it came from, how full it is, and whether it is the very
 * sign-in that just ran out.
 */
export function limitChoiceDetail(choice: {
  name: string;
  /** The name given when the subscription was added; absent for the machine's own sign-in. */
  nickname?: string | undefined;
  usage: AgentPlanUsage | null | undefined;
  /** Signed in as the same account that reached its limit. */
  sameSignIn: boolean;
}): string {
  const origin =
    choice.nickname === undefined
      ? "This machine's own sign-in"
      : choice.nickname !== choice.name && choice.nickname !== "Account"
        ? choice.nickname
        : null;
  const room = choice.sameSignIn
    ? "Same sign-in as the account at its limit"
    : (usageGlance(choice.usage) ?? (choice.nickname === undefined ? null : "Usage not known"));
  return [origin, room].filter(Boolean).join(", ");
}

/**
 * What a bot waiting for its plan limit to reset says. The machine carries it on by itself
 * (regular chats are not), and it runs on the person's own plan, so the notice is where to call
 * that off. The one time it names is when the bot carries on, which is a little after the reset.
 * Nothing once the wait is cancelled or the bot is working again.
 */
export function limitContinueNotice(
  agent: Pick<AgentInfo, "engine" | "provider" | "status" | "limit">,
  now = Date.now(),
): { headline: string; detail: string } | null {
  if (agent.status !== "failed" || !agent.limit?.continuesAt) return null;
  const left = Date.parse(agent.limit.continuesAt) - now;
  const when =
    left <= 0
      ? "now"
      : left < 60_000
        ? "in less than a minute"
        : (resetLabel(agent.limit.continuesAt, now) ?? "").replace("resets ", "");
  return {
    headline: limitHeadline(agent.engine ?? agent.provider, null, now),
    detail: `The bot continues by itself ${when}`.trimEnd(),
  };
}
