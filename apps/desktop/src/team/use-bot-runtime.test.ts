import { expect, test } from "vitest";
import { LOCAL_HOST } from "@/workspace/machines";
import { machineName, noAgentHint } from "./use-bot-runtime";

test("Concors Cloud is named only where it is offered", () => {
  expect(noAgentHint(true)).toContain("or use Concors Cloud");
  expect(noAgentHint(false)).not.toContain("Cloud");
});

test("it never points at the hidden Providers settings page", () => {
  for (const cloud of [true, false]) expect(noAgentHint(cloud)).not.toContain("Providers");
});

test("a bot's machine has its own name, and only this one is this computer", () => {
  const fleet = {
    sources: [
      { host: LOCAL_HOST },
      { host: { ...LOCAL_HOST, machineId: "box", label: "agent-box" } },
    ],
    unavailable: [{ id: "asleep", label: "studio", status: "Offline" }],
  };
  expect(machineName(fleet, "local")).toBe("This computer");
  expect(machineName(fleet, "box")).toBe("agent-box");
  expect(machineName(fleet, "asleep")).toBe("studio");
  expect(machineName(fleet, "gone")).toBeUndefined();
});
