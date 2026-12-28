import { describe, expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { sameTurnFiles, turnFiles } from "./turn-files";

const edit = (
  turnId: string,
  files: { path: string; diff: string }[],
  extra: Partial<AgentItem> = {},
): AgentItem => ({
  id: `${turnId}:${files.map((file) => file.path).join()}:${extra.position ?? 0}`,
  sessionId: "00000000-0000-4000-8000-000000000001",
  turnId,
  position: 0,
  revision: 0,
  kind: "tool",
  title: "Edit",
  text: "",
  detail: "",
  presentation: { type: "files", fileOperation: "edit", files },
  status: "completed",
  createdAt: "2026-12-21T00:00:00.000Z",
  ...extra,
});

describe("turnFiles", () => {
  it("lists each edited file once per turn with its line counts", () => {
    const files = turnFiles([
      edit("one", [{ path: "src/money.ts", diff: "--- a\n+++ b\n@@\n-old\n+new\n keep" }]),
      edit("one", [{ path: "src/money.test.ts", diff: "+a\n+b\n+c" }]),
      edit("one", [{ path: "src/money.ts", diff: "+again" }], { position: 1 }),
      edit("two", [{ path: "README.md", diff: "-gone" }]),
    ]);
    expect(files.get("one")).toEqual([
      { path: "src/money.ts", added: 2, removed: 1 },
      { path: "src/money.test.ts", added: 3, removed: 0 },
    ]);
    expect(files.get("two")).toEqual([{ path: "README.md", added: 0, removed: 1 }]);
  });

  it("skips reads and edits that failed or were stopped", () => {
    const read = edit("one", [{ path: "a.ts", diff: "" }]);
    read.presentation = { type: "files", fileOperation: "read", files: read.presentation!.files };
    const failed = edit("one", [{ path: "b.ts", diff: "+x" }], { status: "failed" });
    const stopped = edit("one", [{ path: "c.ts", diff: "+x" }], { status: "running" });
    expect(turnFiles([read, failed, stopped]).size).toBe(0);
  });

  it("compares two results by content", () => {
    const items = [edit("one", [{ path: "a.ts", diff: "+x" }])];
    expect(sameTurnFiles(turnFiles(items), turnFiles(items))).toBe(true);
    expect(
      sameTurnFiles(turnFiles(items), turnFiles([edit("one", [{ path: "a.ts", diff: "+x\n+y" }])])),
    ).toBe(false);
  });
});
