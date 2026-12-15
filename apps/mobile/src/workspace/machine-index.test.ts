import { expect, it, vi } from "vitest";
import { PULL_REQUESTS_CAPABILITY, RESOURCES_CAPABILITY } from "@concors/protocol";
import { readMachineIndex } from "./machine-index";

function fixture() {
  const workspace = { epoch: "one", projects: [{ id: "site", directory: "/site" }] };
  const state = {
    status: "ready",
    daemon: { capabilities: [PULL_REQUESTS_CAPABILITY, RESOURCES_CAPABILITY] },
  };
  const requestResource = vi.fn().mockResolvedValue({
    outcome: {
      status: "processes",
      snapshot: {
        processes: [
          {
            projectId: "site",
            name: "server",
            previews: [
              { name: "Development", port: 3000, url: "private" },
              { name: "duplicate", port: 3000 },
            ],
          },
          { projectId: "other", name: "unrelated", previews: [{ port: 5000 }] },
        ],
      },
    },
  });
  const requestPullRequests = vi.fn().mockResolvedValue({
    outcome: {
      status: "listed",
      viewer: "editor",
      fetchedAt: 1,
      workspaces: [{ projectId: "site", directory: "/site", repositories: [] }],
    },
  });
  return { workspace, state, requestResource, requestPullRequests };
}
const read = (machine: ReturnType<typeof fixture>) =>
  readMachineIndex(machine as unknown as Parameters<typeof readMachineIndex>[0]);

it("indexes only project previews and never forwards process details or preview credentials", async () => {
  const machine = fixture();
  const result = await read(machine);
  expect(result.previews).toEqual([{ name: "Development", port: 3000, projectId: "site" }]);
  expect(result.pulls?.viewer).toBe("editor");
  expect(machine.requestPullRequests).toHaveBeenCalledWith(
    { kind: "list", epoch: "one", projects: [{ projectId: "site", directory: "/site" }] },
    expect.any(String),
  );
});

it("isolates failures and makes no background requests if the connection is unavailable", async () => {
  const machine = fixture();
  machine.state.status = "reconnecting";
  expect(await read(machine)).toEqual({});
  expect(machine.requestResource).not.toHaveBeenCalled();
  expect(machine.requestPullRequests).not.toHaveBeenCalled();
  machine.state.status = "ready";
  machine.requestPullRequests.mockRejectedValueOnce(new Error("offline"));
  const result = await read(machine);
  expect(result.pulls).toBeUndefined();
  expect(result.previews).toHaveLength(1);
});
