import { describe, expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { liveWords } from "./live-words";

const step = (extra: Partial<AgentItem>): AgentItem =>
  ({
    id: "step",
    sessionId: "chat",
    turnId: "turn",
    position: 1,
    revision: 0,
    kind: "tool",
    title: "Tool",
    text: "",
    detail: "",
    status: "running",
    createdAt: "2026-12-09T00:00:00.000Z",
    ...extra,
  }) as AgentItem;

describe("liveWords", () => {
  it("says what a running step does as the chat's live line does, never its command", () => {
    expect(
      liveWords(
        step({
          title: "Bash",
          text: "pnpm test --filter cart",
          presentation: {
            type: "shell",
            command: "pnpm test --filter cart",
          } as AgentItem["presentation"],
        }),
      ),
    ).toBe("Running a command");
    expect(
      liveWords(
        step({
          title: "Edit",
          text: "/w/src/cart.js",
          presentation: {
            type: "files",
            files: [{ path: "/w/src/cart.js" }],
          } as AgentItem["presentation"],
        }),
      ),
    ).toBe("Editing cart.js");
    expect(
      liveWords(
        step({
          title: "Thinking",
          presentation: { type: "thinking" } as AgentItem["presentation"],
        }),
      ),
    ).toBe("Thinking");
  });

  it("names only a real file, never a search pattern", () => {
    expect(
      liveWords(
        step({
          title: "Edit",
          text: "src/**/*.ts",
          presentation: {
            type: "files",
            files: [{ path: "src/**/*.ts" }],
          } as AgentItem["presentation"],
        }),
      ),
    ).toBe("Editing files");
  });

  it("counts several files rather than naming one of them", () => {
    const files = [{ path: "/w/a.js" }, { path: "/w/b.js" }, { path: "/w/c.js" }];
    expect(
      liveWords(
        step({
          title: "Edit",
          presentation: { type: "files", files } as AgentItem["presentation"],
        }),
      ),
    ).toBe("Editing 3 files");
  });

  it("has no words for anything that is not a step", () => {
    expect(liveWords(step({ kind: "assistant", text: "Hello" }))).toBeUndefined();
  });
});
