import { expect, it } from "vitest";
import { namesSomeone } from "./names-someone";

const room = { visibility: "private" as const, people: ["pier"], bots: ["scout"] };
const view = {
  bots: [
    { id: "scout", name: "scout" },
    { id: "relay", name: "relay" },
  ],
  members: [
    { id: "pier", name: "Pier Example" },
    { id: "mika", name: "Mika Example" },
  ],
};
it.each([
  ["Skip the Linux packages", false],
  ["@Pier can you check this?", true],
  ["hey @scout", true],
  ["@bot:scout go on", true],
  ["pin @types/node", false],
  ["> @Pier said so\nthen skip it", false],
  // Neither is in this channel.
  ["@relay and @Mika", false],
])("finds who a reply is for: %s", (text, named) => {
  expect(namesSomeone(text, room, view)).toBe(named);
});
