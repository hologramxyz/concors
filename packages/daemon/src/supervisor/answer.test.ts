import { describe, expect, it } from "vitest";
import type { AgentPending, SupervisorStatusItem } from "@concors/protocol";
import { answerText } from "./manager.ts";
import {
  TOPIC_SENTENCES,
  plainRequest,
  proseProblems,
  resultProse,
  statusProse,
} from "./answer.ts";
import { overviewContext, statusMarkdown } from "./status.ts";

const base = {
  id: "00000000-0000-4000-8000-000000000001",
  turnId: "turn-1",
  summary: "",
  decisions: ["accept", "decline", "cancel"] as AgentPending["decisions"],
  questions: [],
};
const command = (text: string): AgentPending => ({
  ...base,
  kind: "approval",
  title: "Allow command execution?",
  detail: JSON.stringify({ command: text }),
});
const item = (patch: Partial<SupervisorStatusItem>): SupervisorStatusItem => ({
  id: `${patch.chat ?? "x"}:1`,
  group: "need-you",
  kind: "approval",
  sessionId: "00000000-0000-4000-8000-000000000002",
  chat: "Game QA",
  workspace: "Star Catcher",
  text: "wants to run pnpm test.",
  plain: "wants to run its tests",
  pick: "allow",
  ...patch,
});
const push = item({
  chat: "Release editor",
  group: "your-call",
  text: "wants to run git push origin main.",
  plain: "wants to push to main",
  noun: "the push to main",
  pick: "decline",
  why: "It changes git history or the remote, so check the branch before you answer.",
});

describe("plain words for a request", () => {
  it("names what a command does, never the command", () => {
    const plain = (text: string) => plainRequest(command(text), "codex").verb;
    expect(plain("git push origin main")).toBe("wants to push to main");
    expect(plainRequest(command("git push origin main"), "codex").noun).toBe("the push to main");
    expect(plain("pnpm test")).toBe("wants to run its tests");
    expect(plain("pnpm lint")).toBe("wants to run the linter");
    expect(plain("npx tsc --noEmit")).toBe("wants to download and run a tool");
    expect(plain("pnpm install")).toBe("wants to install packages");
    expect(plain("rm -rf dist")).toBe("wants to delete files");
    expect(plain("pnpm test && git push")).toBe("wants to push its changes");
    expect(plain("./deploy.sh")).toBe("wants to run a command");
  });
});

describe("the status answer", () => {
  it("says what needs the person, the pick and why, what finished and what still runs", () => {
    const text = statusProse([
      item({}),
      push,
      item({ chat: "Notes", group: "finished", kind: "finished", text: "finished.", files: 2 }),
      item({ chat: "HUD polish", group: "working", kind: "working", text: "is working." }),
    ]);
    expect(text).toBe(
      [
        "Game QA wants to run its tests, safe to allow. Release editor wants to push to main; I'd decline, it changes git history or the remote, so check the branch before you answer.",
        "Notes finished, 2 files changed.",
        "HUD polish is still working.",
      ].join("\n\n"),
    );
    expect(text).not.toMatch(/pnpm|git push/);
    expect(proseProblems(text, [item({}), push])).toEqual([]);
  });
  it(`keeps each topic to ${TOPIC_SENTENCES} sentences`, () => {
    const many = ["A", "B", "C", "D", "E"].map((chat) => item({ chat, id: chat }));
    const text = statusProse(many);
    expect(text).toBe(
      "A wants to run its tests, safe to allow. B wants to run its tests, safe to allow. 3 more need you too.",
    );
    expect(proseProblems(text, many)).toEqual([]);
  });
  it("never calls a risky request safe: the check catches it, and the answer drops its reasons", () => {
    expect(
      proseProblems("Release editor wants to push to main, safe to allow.", [push]),
    ).toHaveLength(1);
    // "Not sure it's safe" is not calling it safe.
    expect(
      proseProblems(
        "Release editor wants to run a command, which needs your call: I'm not sure it's safe.",
        [push],
      ),
    ).toEqual([]);
    const risky = item({
      ...push,
      pick: undefined,
      why: "Looks safe enough to me.",
    });
    const text = answerText([risky]);
    expect(proseProblems(text, [risky])).toEqual([]);
    expect(text).toBe("Release editor wants to push to main, which needs your call.");
  });
  it("says what an accepted suggestion did and what still waits", () => {
    expect(resultProse({ allowed: 2, answered: 0 }, [push])).toBe(
      "Allowed 2. The push to main is still waiting for you.",
    );
    expect(resultProse({ allowed: 0, declined: push, answered: 0 }, [])).toBe(
      "Declined the push to main.",
    );
    expect(resultProse({ allowed: 0, answered: 1 }, [])).toBe("It was already answered elsewhere.");
  });
});

describe("a question's wording", () => {
  const question = (group: SupervisorStatusItem["group"], pick?: string) =>
    item({
      chat: "Colour choice",
      kind: "question",
      group,
      text: 'asks "Which color?".',
      plain: 'asks "Which color?"',
      pick,
      why: group === "your-call" ? "It needs an answer in your own words." : undefined,
    });
  it("says what it asks and the pick, never safe to allow or the person's call", () => {
    expect(statusProse([question("need-you", "Blue")])).toBe(
      'Colour choice asks "Which color?".\n\nMy pick: Blue',
    );
    expect(statusProse([question("your-call")])).toBe('Colour choice asks "Which color?".');
    for (const group of ["need-you", "your-call"] as const) {
      const said = [
        statusProse([question(group, "Blue")]),
        overviewContext([question(group, "Blue")]),
      ];
      for (const text of said) {
        expect(text).not.toMatch(/safe to allow/i);
        expect(text).not.toMatch(/your call|person's call/i);
      }
    }
    expect(overviewContext([question("need-you", "Blue")])).toContain(
      `- [Colour choice](concors://session/00000000-0000-4000-8000-000000000002) in Star Catcher asks "Which color?". My pick: Blue`,
    );
  });
  it("gives the pick a paragraph of its own, which has no full stop", () => {
    const tests = item({});
    expect(statusProse([question("need-you", "Blue"), tests])).toBe(
      'Colour choice asks "Which color?".\n\nMy pick: Blue\n\nGame QA wants to run its tests, safe to allow.',
    );
    expect(statusProse([tests, question("need-you", "Blue")])).toBe(
      'Game QA wants to run its tests, safe to allow. Colour choice asks "Which color?".\n\nMy pick: Blue',
    );
  });
  it("leaves approvals their safe to allow and your call", () => {
    expect(statusProse([item({})])).toBe("Game QA wants to run its tests, safe to allow.");
    expect(overviewContext([item({})])).toContain("Safe to allow. My pick: allow\n");
    const plan = item({
      ...push,
      pick: undefined,
      why: "It needs you to read its plan, so decide in its chat.",
    });
    // Said to the person, with no capital after the colon.
    expect(overviewContext([plan])).toContain(
      "Your call: it needs you to read its plan, so decide in its chat.",
    );
    expect(overviewContext([push])).not.toMatch(/the person's call/);
  });
});

describe("the status message as text", () => {
  it("ends each item with the pick, with no full stop", () => {
    const text = statusMarkdown({ items: [item({ pick: "allow" }), push] });
    expect(text).toMatch(/wants to run pnpm test\. My pick: allow$/m);
    expect(text).toMatch(/check the branch before you answer\. My pick: decline$/m);
  });
});
