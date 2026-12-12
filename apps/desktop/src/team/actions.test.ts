import { describe, expect, it, vi } from "vitest";
import type { TeamAction } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import { runPersonalAction } from "./machine";
import { needsConfirmation, runOnce } from "./actions";

vi.mock("./machine", () => ({ runPersonalAction: vi.fn() }));

function action(id: string, project = "p1"): TeamAction {
  return {
    id,
    turnId: "t1",
    project,
    machine: "local",
    status: "pending",
    operation: { kind: "create_tab", name: id },
  };
}

it("only runs fresh non-merge requests without confirmation", () => {
  const now = Date.now(),
    fresh = { ...action("fresh"), createdAt: new Date(now - 899999).toISOString() };
  expect(needsConfirmation(fresh, now)).toBe(false);
  expect(needsConfirmation(fresh, now + 1)).toBe(true);
  expect(needsConfirmation(action("unknown"), now)).toBe(true);
  expect(
    needsConfirmation(
      { ...fresh, operation: { kind: "merge_pr", repository: "example/project", number: 1 } },
      now,
    ),
  ).toBe(true);
});
describe("runOnce", () => {
  it("serializes actions targeting the same workspace so their project versions do not race", async () => {
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstDone = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    vi.mocked(runPersonalAction).mockImplementation(async (act) => {
      order.push("start:" + act.id);
      if (act.id === "a1") await firstDone;
      order.push("end:" + act.id);
      return "ok:" + act.id;
    });

    const settled: string[] = [];
    const connection = {} as DaemonConnection;
    runOnce(action("a1"), "local", connection, () => settled.push("a1"));
    runOnce(action("a2"), "local", connection, () => settled.push("a2"));

    await vi.waitFor(() => expect(order).toEqual(["start:a1"]));
    releaseFirst();
    await vi.waitFor(() => expect(settled).toEqual(["a1", "a2"]));
    expect(order).toEqual(["start:a1", "end:a1", "start:a2", "end:a2"]);
  });
});
