import { describe, expect, it } from "vitest";
import { attachmentKind, firstPageIndex } from "./attachment-kind";

describe("attachmentKind", () => {
  it.each([
    ["report.html", "text/html", "page"],
    ["poster.png", "image/png", "image"],
    ["poster.PNG", "application/octet-stream", "image"],
    ["photo.jpg", "", "image"],
    ["photo.jpg", "text/plain", "document"],
    ["poster.svg", "image/svg+xml", "file"],
    ["clip.mp4", "video/mp4", "video"],
    ["clip.mp4", "application/octet-stream", "video"],
    ["note.mp3", "audio/mpeg", "audio"],
    ["paper.pdf", "application/octet-stream", "document"],
    ["notes.md", "text/markdown", "document"],
    ["data.json", "application/json", "document"],
    ["field-kit.zip", "application/zip", "file"],
    ["field-kit", "application/octet-stream", "file"],
  ])("%s (%s) is a %s", (name, mime, kind) => {
    expect(attachmentKind({ name, mime })).toBe(kind);
  });
});

describe("firstPageIndex", () => {
  it("finds the first page among other files", () => {
    expect(
      firstPageIndex([
        { name: "a.png", mime: "image/png" },
        { name: "b.html", mime: "text/html" },
        { name: "c.html", mime: "text/html" },
      ]),
    ).toBe(1);
    expect(firstPageIndex([{ name: "a.png", mime: "image/png" }])).toBe(-1);
    expect(firstPageIndex(undefined)).toBe(-1);
  });
});
