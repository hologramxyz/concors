import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { BotShapeContext } from "./bot-shape-context";
import type { BotShape } from "./bot-shapes";
import { MentionChip } from "./mention-menu";
import type { SupervisorReference } from "./reference-text";

const scribe: SupervisorReference = {
  id: "00000000-0000-4000-8000-0000000000b1",
  kind: "Bot",
  label: "Scribe",
};
const chip = (shapes: ReadonlyMap<string, BotShape>) =>
  renderToStaticMarkup(
    createElement(
      BotShapeContext,
      { value: shapes },
      createElement(MentionChip, { reference: scribe, children: "@Scribe" }),
    ),
  );

it("shows a live bot's mention by its character, and a deleted bot's by its name alone", () => {
  const live = chip(new Map([[scribe.id, "diamond" as const]]));
  expect(live).toContain(`data-bot-character="${scribe.id}"`);
  expect(live).not.toContain("data-mention-gone");
  // Deleted: the page lists other bots, not this one.
  const gone = chip(new Map([["00000000-0000-4000-8000-0000000000b2", "square" as const]]));
  expect(gone).toContain("@Scribe");
  expect(gone).toContain("data-mention-gone");
  expect(gone).not.toContain("data-bot-character");
  // Outside a Supervisor page nothing is known gone, so the chip keeps its mark.
  expect(chip(new Map())).toContain("data-bot-character");
});
