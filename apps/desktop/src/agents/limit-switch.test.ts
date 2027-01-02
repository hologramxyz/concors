import { expect, it } from "vitest";
import type { AgentPlanUsage, ProviderStatus } from "@concors/protocol";
import {
  busiestWindow,
  limitChoiceDetail,
  limitContinueNotice,
  limitedAccount,
  limitHeadline,
  limitSwitchChoices,
  usageGlance,
} from "./limit-switch";

const provider = (fields: Partial<ProviderStatus> & Pick<ProviderStatus, "id">) =>
  ({
    label: fields.id,
    engine: "claude",
    enabled: true,
    command: ["claude"],
    ...fields,
  }) as ProviderStatus;
const usage = (windows: [string, number | null, string | null][]): AgentPlanUsage => ({
  provider: "claude",
  status: "available",
  planLabel: null,
  message: null,
  windows: windows.map(([label, usedPercent, resetsAt]) => ({
    id: label.toLowerCase(),
    label,
    usedPercent,
    resetsAt,
  })),
  fetchedAt: 0,
});

it("offers the engine's other accounts, and the machine's own sign-in only when replaced", () => {
  const base = provider({ id: "claude", active: false });
  const work = provider({ id: "claude-work", subscription: { nickname: "Work" }, active: true });
  const home = provider({ id: "claude-home", subscription: { nickname: "Home" }, active: false });
  const off = provider({
    id: "claude-off",
    subscription: { nickname: "Off" },
    active: false,
    enabled: false,
  });
  const codex = provider({
    id: "codex-work",
    engine: "codex",
    subscription: { nickname: "Work" },
    active: false,
  });
  expect(limitSwitchChoices([base, work, home, off, codex], "claude").map((p) => p.id)).toEqual([
    "claude-home",
    "claude",
  ]);
  // On the default account, only the subscriptions are another account.
  expect(
    limitSwitchChoices([{ ...base, active: true }, { ...work, active: false }, home], "claude").map(
      (p) => p.id,
    ),
  ).toEqual(["claude-work", "claude-home"]);
});

it("ranks an account by its fullest window and ignores windows that already rolled over", () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  expect(
    busiestWindow(
      usage([
        ["Session", 12, null],
        ["Weekly", 40, null],
      ]),
    ),
  ).toBe(40);
  expect(
    busiestWindow(
      usage([
        ["Session", 100, past],
        ["Weekly", 40, null],
      ]),
    ),
  ).toBe(40);
  expect(busiestWindow(usage([]))).toBeNull();
  expect(busiestWindow(null)).toBeNull();
});

it("summarises the two windows nearest their limit", () => {
  expect(
    usageGlance(
      usage([
        ["Session", 12, null],
        ["Weekly", 40, null],
        ["Weekly · Fable", 71.6, null],
      ]),
    ),
  ).toBe("Weekly Fable 72%, Weekly 40%");
  expect(usageGlance(usage([["Session", null, null]]))).toBeNull();
});

it("names the engine's account and when the limit lifts", () => {
  const now = Date.parse("2026-09-30T12:00:00Z");
  expect(limitHeadline("claude", "2026-09-30T14:14:00Z", now)).toBe(
    "This Claude account reached its usage limit, resets in 2h 14m",
  );
  expect(limitHeadline("codex", null, now)).toBe("This ChatGPT account reached its usage limit");
  expect(limitHeadline("claude", "2026-09-30T11:00:00Z", now)).toBe(
    "This Claude account reached its usage limit",
  );
});

it("tells apart offered accounts that are signed in under the same email", () => {
  const email = "me@example.test";
  // A subscription says what it was added as and how full it is.
  expect(
    limitChoiceDetail({
      name: email,
      nickname: "Work",
      usage: usage([["Session", 42, null]]),
      sameSignIn: false,
    }),
  ).toBe("Work, Session 42%");
  // One that cannot be measured says so, instead of looking like it has room.
  expect(limitChoiceDetail({ name: email, nickname: "Work", usage: null, sameSignIn: false })).toBe(
    "Work, Usage not known",
  );
  // The sign-in that just ran out is named as that, whatever its usage read says.
  expect(
    limitChoiceDetail({
      name: email,
      nickname: undefined,
      usage: usage([["Session", 10, null]]),
      sameSignIn: true,
    }),
  ).toBe("This machine's own sign-in, Same sign-in as the account at its limit");
  // A nickname already shown as the name is not repeated.
  expect(
    limitChoiceDetail({ name: "Work", nickname: "Work", usage: null, sameSignIn: false }),
  ).toBe("Usage not known");
});

it("finds the account in use, which is the one at its limit", () => {
  const base = provider({ id: "claude", active: false });
  const work = provider({ id: "claude-work", subscription: { nickname: "Work" }, active: true });
  expect(limitedAccount([base, work], "claude")?.id).toBe("claude-work");
  expect(
    limitedAccount(
      [
        { ...base, active: true },
        { ...work, active: false },
      ],
      "claude",
    )?.id,
  ).toBe("claude");
  expect(limitedAccount([base], "codex")).toBeNull();
});

it("tells a bot's person it continues by itself only while the machine is waiting to", () => {
  const now = Date.parse("2027-01-01T10:00:00.000Z");
  const limit = { resetsAt: "2027-01-01T12:40:00.000Z", continuesAt: "2027-01-01T12:40:30.000Z" };
  const bot = { provider: "claude", status: "failed" as const, limit };
  const headline = "This Claude account reached its usage limit";
  expect(limitContinueNotice(bot, now)).toEqual({
    headline,
    detail: "The bot continues by itself in 2h 40m",
  });
  // The time is when the bot carries on, not the reset before it, and never a minute too many.
  const at = (time: string) => limitContinueNotice(bot, Date.parse(time))?.detail;
  expect(at("2027-01-01T12:39:50.000Z")).toBe("The bot continues by itself in less than a minute");
  expect(at("2027-01-01T12:40:10.000Z")).toBe("The bot continues by itself in less than a minute");
  expect(at("2027-01-01T12:40:31.000Z")).toBe("The bot continues by itself now");
  // Cancelled, a regular chat's limit, or a bot already working again.
  expect(limitContinueNotice({ ...bot, limit: { ...limit, continuesAt: null } }, now)).toBeNull();
  expect(limitContinueNotice({ ...bot, limit: { resetsAt: limit.resetsAt } }, now)).toBeNull();
  expect(limitContinueNotice({ ...bot, status: "working" }, now)).toBeNull();
});
