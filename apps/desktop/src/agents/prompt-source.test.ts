import { expect, it } from "vitest";
import { promptSourceLabel } from "./prompt-source";

it("labels only user prompts, preferring their webhook source", () => {
  const trigger = { triggerId: "trigger", eventId: "event", source: "CI" };
  const origin = { supervisorId: "supervisor", deliveryId: "delivery" };
  expect(promptSourceLabel({ kind: "user", trigger })).toBe("From webhook · CI");
  expect(promptSourceLabel({ kind: "user", origin })).toBe("From Supervisor");
  expect(promptSourceLabel({ kind: "user", origin, trigger })).toBe("From webhook · CI");
  expect(promptSourceLabel({ kind: "user" })).toBeNull();
  expect(promptSourceLabel({ kind: "assistant", trigger, origin })).toBeNull();
});

it("says who started a run in a bot's chat, and names the bot that sent work", () => {
  const origin = { supervisorId: "bot-chat", deliveryId: "delivery" };
  expect(
    promptSourceLabel({ kind: "user", startedBy: { kind: "mention", label: "Mentioned in Fix" } }),
  ).toBe("Mentioned in Fix");
  expect(
    promptSourceLabel({ kind: "user", startedBy: { kind: "schedule", label: "Schedule: Weekly" } }),
  ).toBe("Schedule: Weekly");
  expect(
    promptSourceLabel({ kind: "user", origin, startedBy: { kind: "bot", label: "Search Guy" } }),
  ).toBe("From Search Guy");
  expect(promptSourceLabel({ kind: "user", startedBy: { kind: "you", label: "You" } })).toBeNull();
  expect(promptSourceLabel({ kind: "user", origin }, "Search Guy")).toBe("From Search Guy");
});
