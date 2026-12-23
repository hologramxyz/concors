import { describe, expect, it } from "vitest";

import { collectMedia, findMedia, walkthroughMedia } from "./clips";
import highlights from "./highlights.json";
import { highlightsSchema } from "./model";

const dir = "../assets/whats-new";
const library = collectMedia({
  [`${dir}/bot-light.mp4`]: "/l.mp4",
  [`${dir}/bot-light.jpg`]: "/l.jpg",
  [`${dir}/bot-dark.mp4`]: "/d.mp4",
  [`${dir}/bot-dark.jpg`]: "/d.jpg",
  [`${dir}/sidebar-light.png`]: "/s-l.png",
  [`${dir}/sidebar-dark.png`]: "/s-d.png",
  [`${dir}/half-light.mp4`]: "/h.mp4",
  [`${dir}/half-light.jpg`]: "/h.jpg",
  [`${dir}/notes.mp4`]: "/n.mp4",
});

describe("What's new media", () => {
  it("groups a clip's four files, and a still's two", () => {
    expect(findMedia({ clip: "bot" }, library)).toEqual({
      light: { video: "/l.mp4", poster: "/l.jpg" },
      dark: { video: "/d.mp4", poster: "/d.jpg" },
    });
    expect(findMedia({ still: "sidebar" }, library)).toEqual({
      light: { poster: "/s-l.png" },
      dark: { poster: "/s-d.png" },
    });
  });

  it("drops what is missing a theme, a clip without video, and other files", () => {
    expect(findMedia({ clip: "half" }, library)).toBeUndefined();
    expect(findMedia({ clip: "sidebar" }, library)).toBeUndefined();
    expect(findMedia({ clip: "notes" }, library)).toBeUndefined();
    expect(findMedia({}, library)).toBeUndefined();
  });

  it("shows pictures only when every page has one", () => {
    const all = walkthroughMedia([{ clip: "bot" }, { still: "sidebar" }], library);
    expect(all).toHaveLength(2);
    expect(walkthroughMedia([{ clip: "bot" }, {}], library)).toBeNull();
    expect(walkthroughMedia([{ clip: "bot" }, { clip: "half" }], library)).toBeNull();
    expect(walkthroughMedia([], library)).toBeNull();
  });

  it("names every 0.20.21 page's picture, and all of them are bundled", () => {
    const cards = highlightsSchema.parse(highlights)["0.20.21"];
    expect(cards && walkthroughMedia(cards)).toHaveLength(3);
  });

  it("keeps a card's clip and still through the schema, which the release script rewrites with", () => {
    const parsed = highlightsSchema.parse({
      "1.0.0": [{ title: "T", body: "B", clip: "bot", still: "sidebar" }],
    });
    expect(parsed["1.0.0"]?.[0]).toMatchObject({ clip: "bot", still: "sidebar" });
    expect(() =>
      highlightsSchema.parse({ "1.0.0": [{ title: "T", body: "B", still: "../x" }] }),
    ).toThrow();
  });
});
