import { describe, expect, it } from "vitest";

import { collectClips, findClip } from "./clips";
import { highlightsSchema } from "./model";

const dir = "../assets/whats-new";

describe("What's new clips", () => {
  it("groups a scenario's four files into one clip", () => {
    const clips = collectClips({
      [`${dir}/bot-from-character-light.mp4`]: "/l.mp4",
      [`${dir}/bot-from-character-light.jpg`]: "/l.jpg",
      [`${dir}/bot-from-character-dark.mp4`]: "/d.mp4",
      [`${dir}/bot-from-character-dark.jpg`]: "/d.jpg",
    });
    expect(findClip("bot-from-character", clips)).toEqual({
      light: { video: "/l.mp4", poster: "/l.jpg" },
      dark: { video: "/d.mp4", poster: "/d.jpg" },
    });
  });

  it("drops a scenario missing a theme or its still, and ignores other files", () => {
    const clips = collectClips({
      [`${dir}/half-light.mp4`]: "/l.mp4",
      [`${dir}/half-light.jpg`]: "/l.jpg",
      [`${dir}/half-dark.mp4`]: "/d.mp4",
      [`${dir}/notes.mp4`]: "/n.mp4",
    });
    expect(clips.size).toBe(0);
    expect(findClip(undefined, clips)).toBeUndefined();
  });

  it("keeps a card's clip through the schema, which the release script rewrites with", () => {
    const parsed = highlightsSchema.parse({
      "1.0.0": [{ title: "T", body: "B", clip: "bot-from-character" }],
    });
    expect(parsed["1.0.0"]?.[0]?.clip).toBe("bot-from-character");
    expect(() =>
      highlightsSchema.parse({ "1.0.0": [{ title: "T", body: "B", clip: "../x" }] }),
    ).toThrow();
  });
});
