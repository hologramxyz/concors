import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { openEditorSource, refreshEditorSource, serializeEditorSource } from "./editor-source";

it.each(["first\r\nold\r\nlast\r\n", "first\r\nsecond\r\nlast\r\n"])(
  "preserves mixed endings after a disk refresh and a one-line edit from %j",
  (initial) => {
    const state = EditorState.create(openEditorSource(initial));
    const refreshedSource = "first\r\nsecond\nlast\r";
    const refresh = refreshEditorSource(state, refreshedSource);
    if (!refresh) throw new Error("Expected a refresh transaction");
    const refreshed = state.update(refresh).state;
    expect(serializeEditorSource(refreshed)).toBe(refreshedSource);

    const line = refreshed.doc.line(2);
    const edited = refreshed.update({
      changes: { from: line.from, to: line.to, insert: "edited" },
    }).state;

    expect(serializeEditorSource(edited)).toBe("first\r\nedited\nlast\r");
  },
);

it("keeps surviving separators across disjoint line insertions and deletions", () => {
  const state = EditorState.create(openEditorSource("a\r\nb\nc\rd"));
  const edited = state.update({
    changes: [
      { from: 1, insert: "\nnew" },
      { from: 3, to: 4 },
    ],
  }).state;

  expect(serializeEditorSource(edited)).toBe("a\nnew\r\nbc\rd");
});

it("keeps a line cleared between a bare CR and an LF", () => {
  const state = EditorState.create(openEditorSource("first\rsecond\nlast"));
  const line = state.doc.line(2);
  const edited = state.update({ changes: { from: line.from, to: line.to } }).state;
  const reopened = EditorState.create(openEditorSource(serializeEditorSource(edited)));

  expect(edited.doc.toString()).toBe("first\n\nlast");
  expect(reopened.doc.toString()).toBe(edited.doc.toString());
});
