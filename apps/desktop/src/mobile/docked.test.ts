import { expect, test } from "vitest";
import {
  clockStrip,
  sideClock,
  dockedSidebarWidth,
  headerSharesStatusBar,
  paneColumnCount,
  placePane,
  shownPanes,
  sideNames,
  tabsShareHeader,
  tabsStayInSidebar,
  unfoldedPhone,
} from "./docked";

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

test("a pane put on a side takes it, and swaps with the one there when it was already showing", () => {
  const row = { shown: ["a", "b"], selected: "b" };
  expect(placePane(row, "c", 0)).toEqual({ shown: ["c", "b"], selected: "c", placed: ["c"] });
  expect(placePane(row, "c", 1)).toEqual({ shown: ["a", "c"], selected: "c", placed: ["c"] });
  expect(placePane(row, "b", 0)).toEqual({ shown: ["b", "a"], selected: "b", placed: ["a", "b"] });
  // Already there, or no such side: nothing changes.
  expect(placePane(row, "a", 0)).toBeNull();
  expect(placePane(row, "c", 2)).toBeNull();
  expect(placePane({ shown: ["a"] }, "c", 1)).toBeNull();
  // A placed pane that left the row is forgotten.
  expect(placePane({ shown: ["c", "b"], placed: ["c"] }, "a", 0)?.placed).toEqual(["a"]);
});

test("a placed pane keeps its side", () => {
  const panes = [chat("a"), terminal("t"), chat("b"), chat("c")];
  // A terminal the person placed stays when another pane is selected; one they did not gives way.
  const placed = placePane({ shown: ["a", "b"], selected: "a" }, "t", 0)!;
  expect(shownPanes(panes, "b", placed, 2)).toEqual(["t", "b"]);
  expect(shownPanes(panes, "b", { shown: ["t", "b"], selected: "t" }, 2)).toEqual(["a", "b"]);
  // A tap still takes the side last used and leaves the other.
  expect(shownPanes(panes, "c", { ...placed, selected: "b" }, 2)).toEqual(["t", "c"]);
  // Sides saved from before come back as they were, not in tab order.
  expect(shownPanes(panes, "a", { shown: ["c", "a"], placed: ["c"] }, 2)).toEqual(["c", "a"]);
  // A chat dragged across a terminal swaps with it, though another chat could take its place.
  const swapped = placePane({ shown: ["a", "t"], selected: "a" }, "a", 1)!;
  expect(shownPanes(panes, "a", swapped, 2)).toEqual(["t", "a"]);
  // A tab picked while folded takes the side nobody filled, not the placed one.
  expect(shownPanes(panes, "b", { shown: ["a", "t"], placed: ["t"], selected: "c" }, 2)).toEqual([
    "b",
    "t",
  ]);
  // Unfolding with one of them selected brings the other back to its side.
  expect(shownPanes(panes, "c", { shown: ["c"], selected: "c" }, 2)).toEqual(["a", "c"]);
});

test("sides are named by where they are", () => {
  expect(sideNames(1)).toEqual([]);
  expect(sideNames(2)).toEqual(["left", "right"]);
  expect(sideNames(3)).toEqual(["left", "middle", "right"]);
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

test("only an unfolded phone picks its project in the sidebar", () => {
  expect(unfoldedPhone(951, 669)).toBe(true);
  expect(unfoldedPhone(669, 951)).toBe(true);
  // Folded, either way up: the sidebar is a drawer.
  expect(unfoldedPhone(466, 678)).toBe(false);
  expect(unfoldedPhone(678, 466)).toBe(false);
  // iPad and iPad mini, either way up, keep their project button.
  expect(unfoldedPhone(1180, 820)).toBe(false);
  expect(unfoldedPhone(820, 1180)).toBe(false);
  expect(unfoldedPhone(1133, 744)).toBe(false);
  expect(unfoldedPhone(744, 1133)).toBe(false);
});

test("an unfolded phone's tabs share the header's row where the sidebar leaves them room", () => {
  // On its side, sidebar open or collapsed.
  expect(tabsShareHeader(951, true, 256)).toBe(true);
  expect(tabsShareHeader(951, true, 0)).toBe(true);
  // Upright the clock's corner is in the row too: left to the sidebar, open or collapsed.
  expect(tabsShareHeader(669, true, 0, 82)).toBe(false);
  expect(tabsShareHeader(669, true, 256, 82)).toBe(false);
  expect(tabsStayInSidebar(669, true, 256, 82)).toBe(true);
  expect(tabsStayInSidebar(669, true, 0, 82)).toBe(true);
  // A browser at that size has no clock in the row, which fits the tabs once the sidebar is away.
  expect(tabsShareHeader(669, true, 0)).toBe(true);
  expect(tabsStayInSidebar(669, true, 256)).toBe(true);
  expect(tabsStayInSidebar(951, true, 256)).toBe(false);
  // A phone and a tablet keep their project button and their tab row.
  expect(tabsShareHeader(466, false, 0)).toBe(false);
  expect(tabsShareHeader(1180, false, 256)).toBe(false);
  expect(tabsStayInSidebar(466, false, 0)).toBe(false);
  expect(tabsStayInSidebar(820, false, 256)).toBe(false);
});

test("a folded phone with the clock down its right edge has no bar over the chat", () => {
  // iPhone Duo folded, upright and on its side.
  expect(sideClock(466, 678, 84)).toBe(true);
  expect(sideClock(678, 466, 84)).toBe(true);
  // Unfolded it keeps the bar, whose tabs place a tab on a side.
  expect(sideClock(951, 669, 84)).toBe(false);
  expect(sideClock(669, 951, 0)).toBe(false);
  // An iPhone, upright and on its side.
  expect(sideClock(390, 844, 0)).toBe(false);
  expect(sideClock(844, 390, 59)).toBe(false);
});

test("only a folded phone held upright with the clock down its side has a clock strip", () => {
  // iPhone Duo folded, upright: the safe area leaves the clock's column out.
  expect(clockStrip(466, 678, 84)).toBe(true);
  // The same phone on its side, and unfolded: the column is not beside an upright chat.
  expect(clockStrip(678, 466, 84)).toBe(false);
  expect(clockStrip(669, 951, 0)).toBe(false);
  expect(clockStrip(951, 669, 84)).toBe(false);
  // A phone upright has no such column, and one on its side has only the camera's.
  expect(clockStrip(390, 844, 0)).toBe(false);
  expect(clockStrip(844, 390, 59)).toBe(false);
});
