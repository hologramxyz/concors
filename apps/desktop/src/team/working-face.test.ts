import { describe, expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { THINKING, holdsThinking, workingFace } from "./working-face";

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
  it("reads files and pages with the sweep, in one word", () => {
    expect(workingFace([read], "turn")).toEqual({
      state: "reading",
      loader: "sweep",
      word: "Reading",
      label: "Reading src/app.ts",
    });
    expect(workingFace([fetch], "turn")).toMatchObject({
      state: "reading",
      loader: "sweep",
      word: "Reading",
    });
  });

  it("searches files, code and the web with the orbit, in one word", () => {
    expect(workingFace([grep], "turn")).toEqual({
      state: "searching",
      loader: "orbit",
      word: "Searching",
      label: "Searching for working-status",
    });
    expect(workingFace([web], "turn")).toMatchObject({
      state: "searching",
      loader: "orbit",
      word: "Searching",
    });
  });

  it("works with the leapfrog on edits, commands and every other tool", () => {
    expect(workingFace([edit], "turn")).toMatchObject({
      state: "working",
      loader: "leapfrog",
      word: "Working",
    });
    expect(workingFace([shell], "turn")).toEqual({
      state: "working",
      loader: "leapfrog",
      word: "Working",
      label: "Running pnpm test",
    });
    expect(workingFace([mcp], "turn")).toMatchObject({
      state: "working",
      loader: "leapfrog",
      word: "Working",
      label: expect.stringMatching(/^Using /),
    });
  });

  it("never names a file, command, query, link or tool in its word", () => {
    for (const tool of [read, fetch, grep, web, edit, shell, mcp])
      expect(workingFace([tool], "turn").word).toMatch(/^(Reading|Searching|Working)$/);
  });

  it("thinks with the pulse before any tool", () => {
    expect(workingFace([], "turn")).toEqual({
      state: "thinking",
      loader: "pulse",
      word: "Thinking",
      label: "Thinking",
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
      word: "Planning",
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

  it("holds still while it waits for you, saying in full what for", () => {
    expect(workingFace([read], "turn", "approval")).toEqual({
      state: "needsInput",
      loader: "still",
      word: "Waiting",
      label: "Waiting for your approval",
    });
    expect(workingFace([], "turn", "input")).toMatchObject({
      word: "Waiting",
      label: "Waiting for your input",
    });
  });

  it("gives a team bot one word only, the one a personal bot thinks with", () => {
    expect(THINKING).toEqual(workingFace([], "turn"));
    expect(THINKING.word).toBe("Thinking");
  });
});

describe("holdsThinking", () => {
  const waiting = workingFace([read], "turn", "approval");
  const thinking = workingFace([], "turn");
  it("keeps Waiting while you answer and the turn only thinks", () => {
    // You approved (or declined, or answered): the turn thinks for a moment before what is next.
    expect(holdsThinking(thinking, waiting)).toBe(true);
    expect(holdsThinking(thinking, workingFace([], "turn", "input"))).toBe(true);
  });
  it("gives way at once to a tool, Planning or Waiting after it", () => {
    expect(holdsThinking(workingFace([shell], "turn"), waiting)).toBe(false);
    expect(holdsThinking(workingFace([plan], "turn"), waiting)).toBe(false);
    expect(holdsThinking(waiting, workingFace([shell], "turn"))).toBe(false);
  });
  it("holds a tool's word between two tools, but never holds Thinking itself", () => {
    expect(holdsThinking(thinking, workingFace([grep], "turn"))).toBe(true);
    expect(holdsThinking(thinking, thinking)).toBe(false);
  });
});
