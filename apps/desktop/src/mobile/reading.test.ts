import { expect, test } from "vitest";
import { readingAfter, type Reading } from "./reading";

const shown: Reading = { away: false, travel: 0 };
const scroll = (state: Reading, deltas: number[], from: number) => {
  let top = from;
  for (const delta of deltas) {
    top += delta;
    state = readingAfter(state, delta, top);
  }
  return state;
};

test("reading down a chat puts the tabs away and scrolling back up returns them", () => {
  const away = scroll(shown, [5, 5, 5], 100);
  expect(away.away).toBe(true);
  expect(scroll(away, [-5, -5, -5], 115).away).toBe(false);
});

test("a wobble under the travel leaves the tabs as they are", () => {
  expect(scroll(shown, [6, -6, 6, -6, 6], 100).away).toBe(false);
  const away = scroll(shown, [20], 100);
  expect(scroll(away, [-6, 6, -6], 120).away).toBe(true);
});

test("the top of the chat always shows the tabs", () => {
  const away = scroll(shown, [40], 0);
  expect(away.away).toBe(true);
  expect(readingAfter(away, -5, 0).away).toBe(false);
});
