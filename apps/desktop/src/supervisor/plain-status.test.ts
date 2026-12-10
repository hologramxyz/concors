import { describe, expect, it } from "vitest";
import type { AgentInfo, AgentPending } from "@concors/protocol";
import {
  firstSentence,
  pausedWords,
  plainStatus,
  questionSentence,
  requestWords,
  reviewTitle,
  withPurpose,
} from "./plain-status";
import { pendingNeeds, type OverviewRow } from "./overview-model";

const agent = (patch: Partial<AgentInfo> = {}) =>
  ({ id: "a", status: "idle", error: null, ...patch }) as AgentInfo;
const row = (
  patch: Partial<OverviewRow>,
): Pick<OverviewRow, "group" | "needs" | "update" | "queued" | "agent"> => ({
  group: "Needs you",
  needs: null,
  update: "",
  queued: 0,
  agent: agent(),
  ...patch,
});

describe("plainStatus", () => {
  it("says what an approval would do in plain words, never the command or the path", () => {
    expect(plainStatus(row({ needs: { action: "Approve", text: "pnpm test", code: true } }))).toBe(
      "Wants to run a command",
    );
    expect(
      plainStatus(
        row({
          needs: { action: "Approve", verb: "Edit", text: "/w/shop/src/cart.js", path: true },
        }),
      ),
    ).toBe("Wants to edit cart.js");
    expect(
      plainStatus(
        row({ needs: { action: "Approve", verb: "Write", text: "/w/notes.md", path: true } }),
      ),
    ).toBe("Wants to write notes.md");
    expect(
      plainStatus(
        row({
          needs: {
            action: "Approve",
            text: "pnpm test",
            code: true,
            description: "Run the test suite before the fix.",
          },
        }),
      ),
    ).toBe("Wants to run the test suite before the fix");
    // An acronym keeps its capitals.
    expect(
      plainStatus(
        row({ needs: { action: "Approve", text: "gh", code: true, description: "PR the fix" } }),
      ),
    ).toBe("Wants to PR the fix");
  });

  it("asks a question as itself, and says a failure and a paused queue in everyday words", () => {
    expect(plainStatus(row({ needs: { action: "", text: "Which color?" } }))).toBe("Which color?");
    expect(
      plainStatus(
        row({
          needs: { action: "Failed", text: "" },
          agent: agent({ status: "failed", error: "Error: spawn claude ENOENT" }),
        }),
      ),
    ).not.toMatch(/ENOENT|Error:/);
    expect(plainStatus(row({ needs: { action: "Queue paused", text: "" }, queued: 1 }))).toBe(
      "Stopped before your next message was sent",
    );
    expect(pausedWords(3)).toBe("Stopped before your next 3 messages were sent");
  });

  it("says where work stands: the reply's first sentence, how it stopped, or nothing yet", () => {
    expect(plainStatus(row({ group: "Working", update: "" }))).toBe("Working on it");
    // Its live line's words when it is running a step; never a sentence still being written.
    expect(plainStatus(row({ group: "Working", update: "Hello from" }))).toBe("Working on it");
    expect(plainStatus(row({ group: "Working", update: "Hello from" }), "Running a command")).toBe(
      "Running a command",
    );
    expect(
      plainStatus(row({ group: "Working", update: "Reading base.css. Then the tests." })),
    ).toBe("Reading base.css.");
    expect(
      plainStatus(
        row({
          group: "Ready for review",
          update: "Yearly plans now show the monthly cost. All 42 tests pass.",
        }),
      ),
    ).toBe("Yearly plans now show the monthly cost.");
    expect(plainStatus(row({ group: "Done", update: "" }))).toBe("Finished without a reply");
    expect(plainStatus(row({ group: "Done", agent: agent({ status: "interrupted" }) }))).toBe(
      "Stopped before it finished",
    );
  });
});

describe("firstSentence", () => {
  it("keeps a version number whole and stops at the first sentence's end", () => {
    expect(firstSentence("Bumped to 2.4.1 today. Next, the changelog.")).toBe(
      "Bumped to 2.4.1 today.",
    );
    expect(firstSentence("**TL;DR:** Two typos fixed")).toBe("Two typos fixed");
  });
});

describe("one wording for a request everywhere", () => {
  it("uses Claude Code's description of a command when it gives one", () => {
    const pending = {
      kind: "approval",
      id: "approval-1",
      title: "Allow command execution?",
      summary: `${JSON.stringify({ command: "pnpm test", description: "Run the test suite" })}\nBash`,
      detail: JSON.stringify({
        command: JSON.stringify({ command: "pnpm test", description: "Run the test suite" }),
        reason: "Bash",
      }),
      decisions: ["accept", "decline"],
      questions: [],
    } as unknown as AgentPending;
    const needs = pendingNeeds(pending, "claude");
    expect(needs && requestWords(needs)).toBe("Wants to run the test suite");
    const plain = { ...pending, summary: "pnpm test", detail: "" } as AgentPending;
    const bare = pendingNeeds(plain, "claude");
    expect(bare && requestWords(bare)).toBe("Wants to run a command");
  });
});

describe("several questions", () => {
  it("say the first and how many more", () => {
    expect(requestWords({ action: "", text: "Which checks should run?", more: 1 })).toBe(
      "Which checks should run? and 1 more question",
    );
    expect(requestWords({ action: "", text: "Which color?", more: 2 })).toBe(
      "Which color? and 2 more questions",
    );
    expect(requestWords({ action: "", text: "Which color?" })).toBe("Which color?");
  });
});

describe("withPurpose", () => {
  it("says what a command is for when the explanation opens with it", () => {
    expect(
      withPurpose("Wants to run a command", "It wants to run the test suite. Then it goes on."),
    ).toBe("Wants to run the test suite");
    expect(
      withPurpose("Wants to run a command", "It wants to run a command to check the build."),
    ).toBe("Wants to check the build");
  });
  it("keeps the sentence when the explanation does not say, or names a command or path", () => {
    expect(withPurpose("Wants to run a command", "It wants your OK before it goes on.")).toBe(
      "Wants to run a command",
    );
    expect(withPurpose("Wants to run a command", "It wants to run `pnpm test` now.")).toBe(
      "Wants to run a command",
    );
    expect(withPurpose("Wants to run a command", undefined)).toBe("Wants to run a command");
    expect(withPurpose("Which color?", "It wants to pick a color.")).toBe("Which color?");
  });
});

describe("reviewTitle", () => {
  const approval = (input: Record<string, unknown>, tool: string) =>
    ({
      id: "p",
      kind: "approval",
      title: tool,
      summary: tool,
      detail: JSON.stringify({ reason: tool, command: JSON.stringify(input) }),
      questions: [],
      decisions: ["accept", "decline"],
    }) as unknown as AgentPending;
  const approving = (pending: AgentPending) =>
    row({
      needs: { action: "Approve", text: "x" },
      agent: agent({ pending: [pending], directory: "/w" }),
    });

  it("is a question's question sentence, the rest of its words apart", () => {
    expect(
      reviewTitle(
        row({
          needs: {
            action: "",
            text: "The release notes open with a pun. Which pun topic should I use?",
          },
          agent: agent({ pending: [] }),
        }),
      ),
    ).toEqual({
      title: "Which pun topic should I use?",
      rest: "The release notes open with a pun.",
    });
    expect(
      reviewTitle(
        row({ needs: { action: "", text: "Which color?" }, agent: agent({ pending: [] }) }),
      ),
    ).toEqual({
      title: "Which color?",
      rest: "",
    });
  });

  it("is a fixed phrase for an approval, never its path or command", () => {
    expect(questionSentence("Pick one. Then wait.")).toEqual({
      sentence: "Pick one. Then wait.",
      rest: "",
    });
    const titles = [
      approval({ file_path: "/w/haiku.txt", content: "a" }, "Write"),
      approval({ file_path: "/w/haiku.txt", old_string: "a", new_string: "b" }, "Edit"),
    ].map((pending) => reviewTitle(approving(pending)).title);
    expect(titles).toEqual(["Wants to save a new file", "Wants to edit a file"]);
    for (const title of titles) expect(title).not.toMatch(/haiku|\//);
  });
});
