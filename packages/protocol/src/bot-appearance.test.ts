import { describe, expect, it } from "vitest";
import { SupervisorRequestSchema } from "./supervisor.ts";
import { SupervisorBotSchema, WorkspaceSnapshotSchema } from "./workspace.ts";

const BOT_ID = "6f1c2a3b-4d5e-4f60-8a1b-2c3d4e5f6071";
const REQUEST_ID = "0a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d";
const look = {
  schemaVersion: 2,
  body: "bear",
  palette: "blue",
  material: "fur",
  face: "face-cheeky",
  accessories: [{ id: "hat", anchor: "top", placement: { x: 0, scale: 1.2 } }],
};
const bot = {
  id: BOT_ID,
  name: "Atlas",
  role: "Engineer",
  shape: "triangle",
  directory: "/tmp/supervisor-atlas",
  version: 0,
  tabs: [],
};

describe("a bot's saved look", () => {
  it("is kept with the bot, and a bot without one still reads", () => {
    expect(SupervisorBotSchema.parse({ ...bot, appearance: look }).appearance).toEqual(look);
    expect(SupervisorBotSchema.parse(bot).appearance).toBeUndefined();
    expect(SupervisorBotSchema.parse(bot).shape).toBe("triangle");
  });

  it("is dropped, not fatal, when it cannot be read", () => {
    for (const appearance of [
      "bear",
      { ...look, body: "" },
      { ...look, state: "working" },
      { ...look, accessories: Array.from({ length: 17 }, () => ({ id: "hat" })) },
      { ...look, body: "x".repeat(65) },
    ]) {
      const parsed = SupervisorBotSchema.parse({ ...bot, appearance });
      expect(parsed.appearance).toBeUndefined();
      expect(parsed.name).toBe("Atlas");
    }
  });

  it("is read by a client that predates it: the field is simply left out", () => {
    const older = SupervisorBotSchema.omit({ appearance: true });
    const parsed = older.parse({ ...bot, appearance: look });
    expect(parsed).not.toHaveProperty("appearance");
    expect(parsed.shape).toBe("triangle");
  });

  it("is optional when a bot is made or changed, and checked when given", () => {
    const request = (operation: object) =>
      SupervisorRequestSchema.safeParse({
        type: "supervisor.request",
        requestId: REQUEST_ID,
        operation,
      }).success;
    const botId = BOT_ID;
    expect(request({ kind: "create-bot", name: "Atlas" })).toBe(true);
    expect(request({ kind: "create-bot", name: "Atlas", appearance: look })).toBe(true);
    expect(request({ kind: "update-bot", botId, name: "Atlas", role: "" })).toBe(true);
    expect(request({ kind: "update-bot", botId, name: "Atlas", appearance: look })).toBe(true);
    expect(
      request({ kind: "update-bot", botId, name: "Atlas", appearance: { ...look, size: 48 } }),
    ).toBe(false);
    expect(request({ kind: "create-bot", name: "Atlas", appearance: { body: "bear" } })).toBe(
      false,
    );
  });
});

describe("the original Supervisor's saved look", () => {
  const workspace = {
    schemaVersion: 1,
    machineId: BOT_ID,
    epoch: REQUEST_ID,
    revision: 3,
    projects: [],
    selection: null,
  };
  it("is kept with the workspace, and a workspace without one still reads", () => {
    expect(
      WorkspaceSnapshotSchema.parse({ ...workspace, supervisorAppearance: look })
        .supervisorAppearance,
    ).toEqual(look);
    expect(WorkspaceSnapshotSchema.parse(workspace).supervisorAppearance).toBeUndefined();
  });

  it("is dropped, not fatal, when it cannot be read", () => {
    for (const supervisorAppearance of ["bear", { ...look, body: "" }, { ...look, size: 48 }]) {
      const parsed = WorkspaceSnapshotSchema.parse({ ...workspace, supervisorAppearance });
      expect(parsed.supervisorAppearance).toBeUndefined();
      expect(parsed.revision).toBe(3);
      expect(JSON.parse(JSON.stringify(parsed))).not.toHaveProperty("supervisorAppearance");
    }
  });

  it("is read by a client that predates it: the field is simply left out", () => {
    const older = WorkspaceSnapshotSchema.omit({ supervisorAppearance: true });
    const parsed = older.parse({ ...workspace, supervisorAppearance: look });
    expect(parsed).not.toHaveProperty("supervisorAppearance");
    expect(parsed.revision).toBe(3);
  });

  it("is saved with its own request, which needs a readable look and takes no name", () => {
    const request = (operation: object) =>
      SupervisorRequestSchema.safeParse({
        type: "supervisor.request",
        requestId: REQUEST_ID,
        operation,
      }).success;
    expect(request({ kind: "update-supervisor", appearance: look })).toBe(true);
    expect(request({ kind: "update-supervisor" })).toBe(false);
    expect(request({ kind: "update-supervisor", appearance: { ...look, size: 48 } })).toBe(false);
  });
});
