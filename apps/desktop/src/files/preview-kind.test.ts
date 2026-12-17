import { expect, it } from "vitest";
import { previewKind, textPreviewKind } from "./preview-kind";

it("previews PDFs and raster images, and leaves everything else to the editor", () => {
  expect(previewKind("docs/Concors-Messaging.pdf")).toBe("pdf");
  expect(previewKind("SHOT.PNG")).toBe("image");
  expect(previewKind("a/photo.jpeg")).toBe("image");
  expect(previewKind("a/photo.jpg")).toBe("image");
  expect(previewKind("loop.gif")).toBe("image");
  expect(previewKind("hero.webp")).toBe("image");
  expect(previewKind("clips/13-before-after.mp4")).toBe("video");
  expect(previewKind("CLIP.MOV")).toBe("video");
  expect(previewKind("a.m4v")).toBe("video");
  expect(previewKind("a.webm")).toBe("video");
  // No webview here plays these, so they're not routed to the video player.
  expect(previewKind("a.mkv")).toBeNull();
  // SVG is text: it opens in the editor, where it can be read and changed.
  expect(previewKind("logo.svg")).toBeNull();
  expect(previewKind("pdf.ts")).toBeNull();
  expect(previewKind("README.md")).toBeNull();
});

it("routes new binary formats to viewers and keeps source editing for text previews", () => {
  expect(previewKind("report.XLSX")).toBe("spreadsheet");
  expect(previewKind("accounts.xls")).toBe("spreadsheet");
  expect(previewKind("inventory.ods")).toBe("spreadsheet");
  expect(previewKind("contract.docx")).toBe("document");
  expect(previewKind("sketch.bmp")).toBe("extra-image");
  expect(previewKind("favicon.ico")).toBe("extra-image");
  expect(previewKind("theme.mp3")).toBe("audio");
  expect(previewKind("drums.wav")).toBe("audio");
  expect(textPreviewKind("logo.svg")).toBe("svg");
  expect(textPreviewKind("README.md")).toBe("markdown");
  expect(textPreviewKind("inventory.csv")).toBe("table");
  expect(textPreviewKind("inventory.tsv")).toBe("table");
  expect(textPreviewKind("inventory.csv.ts")).toBeNull();
});
