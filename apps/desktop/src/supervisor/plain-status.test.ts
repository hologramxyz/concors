import { describe, expect, it } from "vitest";
import type { AgentInfo } from "@concors/protocol";
import { firstSentence, pausedWords, plainStatus } from "./plain-status";
import type { OverviewRow } from "./overview-model";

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
