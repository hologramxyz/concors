import { expect, test } from "vitest";
<<<<<<< HEAD
import { dockedSidebarWidth, paneColumnCount, shortScreen, shownPanes } from "./docked";
||||||| 5f1097e9
import { dockedSidebarWidth, paneColumnCount, shownPanes } from "./docked";
=======
import { dockedSidebarWidth, headerSharesStatusBar, paneColumnCount, shownPanes } from "./docked";
>>>>>>> pr490

test("the sidebar docks on an unfolded phone and a tablet, not on a phone", () => {
  // iPhone Duo unfolded, on its side and upright.
  expect(dockedSidebarWidth(951, 669)).toBe(256);
  expect(dockedSidebarWidth(669, 951)).toBe(256);
  // iPad.
  expect(dockedSidebarWidth(1180, 820)).toBe(256);
  // iPhone Duo folded, upright and on its side, and a phone on its side.
  expect(dockedSidebarWidth(466, 678)).toBeNull();
  expect(dockedSidebarWidth(678, 466)).toBeNull();
  expect(dockedSidebarWidth(932, 430)).toBeNull();
});

test("an unfolded phone on its side and a tablet show two panes, everything else one", () => {
  expect(paneColumnCount(951, 256)).toBe(2);
  expect(paneColumnCount(1180, 256)).toBe(2);
  expect(paneColumnCount(1366, 256)).toBe(3);
  // Upright, two panes beside the sidebar would each be narrower than a phone.
  expect(paneColumnCount(669, 256)).toBe(1);
  // Not docked: a folded phone, whatever its width.
  expect(paneColumnCount(678, null)).toBe(1);
});

test("only an unfolded phone on its side is too short for the tabs' own row", () => {
  expect(shortScreen(669)).toBe(true);
  // iPad and iPad mini on their sides.
  expect(shortScreen(820)).toBe(false);
  expect(shortScreen(744)).toBe(false);
});

const chat = (id: string) => ({ id, chat: true });
const terminal = (id: string) => ({ id, chat: false });

test("each side shows a chat while the project has one to put there", () => {
  // A terminal between two chats is skipped: both sides are chats.
  const panes = [chat("a"), terminal("t"), chat("b"), chat("c")];
  expect(shownPanes(panes, "a", { shown: [] }, 2)).toEqual(["a", "b"]);
  // Opened on a terminal, it shows beside a chat.
  expect(shownPanes(panes, "t", { shown: [] }, 2)).toEqual(["a", "t"]);
  // One chat: the other side is the next pane. One pane: it has the screen.
  expect(shownPanes([chat("a"), terminal("t")], "a", { shown: [] }, 2)).toEqual(["a", "t"]);
  expect(shownPanes([chat("a")], "a", { shown: [] }, 2)).toEqual(["a"]);
  expect(shownPanes([], undefined, { shown: ["a"] }, 2)).toEqual([]);
  // Not docked: the selected pane alone, whatever it is.
  expect(shownPanes(panes, "t", { shown: ["a", "b"], selected: "a" }, 1)).toEqual(["t"]);
});

test("selecting a pane replaces the last selected one and leaves the rest in place", () => {
  const panes = [chat("a"), terminal("t"), chat("b"), chat("c")];
  // Touching a shown pane moves nothing.
  expect(shownPanes(panes, "b", { shown: ["a", "b"], selected: "a" }, 2)).toEqual(["a", "b"]);
  // A tab that is not shown takes the selected pane's place.
  expect(shownPanes(panes, "c", { shown: ["a", "b"], selected: "a" }, 2)).toEqual(["c", "b"]);
  expect(shownPanes(panes, "c", { shown: ["a", "b"], selected: "b" }, 2)).toEqual(["a", "c"]);
  expect(shownPanes(panes, "t", { shown: ["a", "b"], selected: "b" }, 2)).toEqual(["a", "t"]);
  // Leaving a terminal for the pane beside it brings a chat back to its side.
  expect(shownPanes(panes, "a", { shown: ["a", "t"], selected: "t" }, 2)).toEqual(["a", "b"]);
  // Unfolding with the second chat selected keeps tab order rather than putting it first.
  expect(shownPanes(panes, "b", { shown: ["b"], selected: "b" }, 2)).toEqual(["a", "b"]);
  // A closed pane's side is filled where it was, by a chat first; the other side stays.
  const closed = [chat("a"), terminal("t"), chat("c")];
  expect(shownPanes(closed, "a", { shown: ["a", "b"], selected: "a" }, 2)).toEqual(["a", "c"]);
  expect(shownPanes(closed, "a", { shown: ["b", "a"], selected: "b" }, 2)).toEqual(["c", "a"]);
  expect(shownPanes(closed, "t", { shown: ["b", "a"], selected: "b" }, 2)).toEqual(["t", "a"]);
  // Three shown, the left one closed, two left: they keep their order.
  expect(
    shownPanes([chat("b"), chat("c")], "b", { shown: ["a", "b", "c"], selected: "a" }, 3),
  ).toEqual(["b", "c"]);
  // Another project's row carries nothing over: tab order, whichever tab it remembers.
  expect(shownPanes([chat("x"), chat("y")], "y", { shown: ["a", "b"], selected: "a" }, 2)).toEqual([
    "x",
    "y",
  ]);
});

test("the header's controls sit beside the clock only on an unfolded phone held upright", () => {
  expect(headerSharesStatusBar(669, 82)).toBe(true);
  // On its side and folded the clock is at the right edge, not above.
  expect(headerSharesStatusBar(951, 0)).toBe(false);
  expect(headerSharesStatusBar(466, 0)).toBe(false);
  // A phone's camera is in the middle of its status bar; a tablet's bar is too short.
  expect(headerSharesStatusBar(430, 62)).toBe(false);
  expect(headerSharesStatusBar(820, 24)).toBe(false);
});
