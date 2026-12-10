import { describe, expect, it } from "vitest";
import { SupervisorRequestSchema } from "./supervisor.ts";
import { WorkspaceSnapshotSchema } from "./workspace.ts";

const MACHINE_ID = "6f1c2a3b-4d5e-4f60-8a1b-2c3d4e5f6071";
const REQUEST_ID = "0a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d";
const look = {
  schemaVersion: 2,
  body: "bear",
  palette: "blue",
  material: "fur",
  face: "face-cheeky",
  accessories: [{ id: "hat", anchor: "top", placement: { x: 0, scale: 1.2 } }],
};
const workspace = {
  schemaVersion: 1,
  machineId: MACHINE_ID,
  epoch: REQUEST_ID,
  revision: 3,
  projects: [],
  selection: null,
};

describe("the original Supervisor's saved look and name", () => {
  it("are kept with the workspace, and a workspace without them still reads", () => {
    const parsed = WorkspaceSnapshotSchema.parse({
      ...workspace,
      supervisorAppearance: look,
      supervisorName: "Ada",
    });
    expect(parsed.supervisorAppearance).toEqual(look);
    expect(parsed.supervisorName).toBe("Ada");
    const bare = WorkspaceSnapshotSchema.parse(workspace);
    expect(bare.supervisorAppearance).toBeUndefined();
    expect(bare.supervisorName).toBeUndefined();
  });

  it("are dropped, not fatal, when they cannot be read", () => {
    for (const supervisorAppearance of ["bear", { ...look, body: "" }, { ...look, size: 48 }]) {
      const parsed = WorkspaceSnapshotSchema.parse({ ...workspace, supervisorAppearance });
      expect(parsed.supervisorAppearance).toBeUndefined();
      expect(parsed.revision).toBe(3);
      expect(JSON.parse(JSON.stringify(parsed))).not.toHaveProperty("supervisorAppearance");
    }
    for (const supervisorName of ["", "   ", "x".repeat(61), 7]) {
      const parsed = WorkspaceSnapshotSchema.parse({ ...workspace, supervisorName });
      expect(parsed.supervisorName).toBeUndefined();
      expect(parsed.revision).toBe(3);
    }
  });

  it("are read by a client that predates them: the fields are simply left out", () => {
    const older = WorkspaceSnapshotSchema.omit({
      supervisorAppearance: true,
      supervisorName: true,
    });
    const parsed = older.parse({ ...workspace, supervisorAppearance: look, supervisorName: "Ada" });
    expect(parsed).not.toHaveProperty("supervisorAppearance");
    expect(parsed).not.toHaveProperty("supervisorName");
    expect(parsed.revision).toBe(3);
  });

  it("are saved with their own request, which needs a readable look and takes a name", () => {
    const request = (operation: object) =>
      SupervisorRequestSchema.safeParse({
        type: "supervisor.request",
        requestId: REQUEST_ID,
        operation,
      }).success;
    expect(request({ kind: "update-supervisor", appearance: look })).toBe(true);
    expect(request({ kind: "update-supervisor", appearance: look, name: "Ada" })).toBe(true);
    expect(request({ kind: "update-supervisor" })).toBe(false);
    expect(request({ kind: "update-supervisor", appearance: { ...look, size: 48 } })).toBe(false);
    expect(request({ kind: "update-supervisor", appearance: look, name: " " })).toBe(false);
  });
});
