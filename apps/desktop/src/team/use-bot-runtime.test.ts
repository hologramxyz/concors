import { expect, test } from "vitest";
import { noAgentHint } from "./use-bot-runtime";

test("Concors Cloud is named only where it is offered", () => {
  expect(noAgentHint(true)).toContain("or use Concors Cloud");
  expect(noAgentHint(false)).not.toContain("Cloud");
});

test("it never points at the hidden Providers settings page", () => {
  for (const cloud of [true, false]) expect(noAgentHint(cloud)).not.toContain("Providers");
});
