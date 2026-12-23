import { describe, expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { THINKING, workingFace } from "./working-face";

let position = 0;
const item = (data: Partial<AgentItem> = {}): AgentItem => ({
  id: "item-" + ++position,
  sessionId: "chat",
  turnId: "turn",
  position,
  revision: 1,
  kind: "tool",
  title: "",
  text: "",
  detail: "",
  status: "running",
  createdAt: "2026-12-01T00:00:00.000Z",
  ...data,
});

const read = item({
  title: "Read",
  presentation: { type: "files", fileOperation: "read", files: [{ path: "src/app.ts", diff: "" }] },
});
const fetch = item({
  title: "WebFetch",
  text: "https://example.com",
  presentation: { type: "search" },
});
const grep = item({ title: "Grep", text: "working-status", presentation: { type: "search" } });
const web = item({
  title: "Search the web",
  text: "pnpm workspaces",
  presentation: { type: "search" },
});
const edit = item({
  title: "Edit",
  presentation: {
    type: "files",
    fileOperation: "edit",
    files: [{ path: "src/app.ts", diff: "+a" }],
  },
});
const shell = item({ title: "Bash", presentation: { type: "shell", command: "pnpm test" } });
const mcp = item({ title: "github · create_issue", presentation: { type: "mcp" } });
const plan = item({
  kind: "plan",
  status: "completed",
  presentation: { type: "plan", steps: [{ step: "Read the code", status: "inProgress" }] },
});

describe("workingFace", () => {
  it("reads files and pages with the sweep", () => {
    expect(workingFace([read], "turn")).toEqual({
      state: "reading",
      loader: "sweep",
      label: "Reading src/app.ts",
    });
    expect(workingFace([fetch], "turn")).toMatchObject({ state: "reading", loader: "sweep" });
  });

  it("searches files, code and the web with the orbit", () => {
    expect(workingFace([grep], "turn")).toEqual({
      state: "searching",
      loader: "orbit",
      label: "Searching for working-status",
    });
    expect(workingFace([web], "turn")).toMatchObject({ state: "searching", loader: "orbit" });
  });

  it("edits files and runs commands with the leapfrog", () => {
    expect(workingFace([edit], "turn")).toMatchObject({ state: "working", loader: "leapfrog" });
    expect(workingFace([shell], "turn")).toEqual({
      state: "working",
      loader: "leapfrog",
      label: "Running pnpm test",
    });
  });

  it("thinks with the pulse before any tool, and with any other tool, always in words", () => {
    expect(workingFace([], "turn")).toEqual({
      state: "thinking",
      loader: "pulse",
      label: "Thinking",
    });
    expect(workingFace([mcp], "turn")).toMatchObject({
      state: "thinking",
      loader: "pulse",
      label: expect.stringMatching(/^Using /),
    });
    // A finished tool, or another turn's, is not what it does now.
    expect(workingFace([{ ...read, status: "completed" }], "turn").state).toBe("thinking");
    expect(workingFace([read], "other").state).toBe("thinking");
  });

  it("plans with the pulse when its checklist is the latest thing it wrote", () => {
    const done = { ...read, status: "completed" as const, position: 1 };
    expect(workingFace([done, { ...plan, position: 2 }], "turn")).toEqual({
      state: "planning",
      loader: "pulse",
      label: "Planning",
    });
    expect(
      workingFace(
        [
          { ...plan, position: 1 },
          { ...done, position: 2 },
        ],
        "turn",
      ).state,
    ).toBe("thinking");
  });

  it("holds still while it waits for you", () => {
    expect(workingFace([read], "turn", "approval")).toEqual({
      state: "needsInput",
      loader: "still",
      label: "Waiting for your approval",
    });
    expect(workingFace([], "turn", "input").label).toBe("Waiting for your input");
  });

  it("leaves a team bot's thinking wordless", () => {
    expect(THINKING.label).toBeUndefined();
  });
});
