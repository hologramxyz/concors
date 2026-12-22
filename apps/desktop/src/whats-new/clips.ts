/**
 * The short recordings of the real app that sit at the top of a What's new page. A card names its
 * clip as a scenario (`"clip": "bot-from-character"`), and the clip is four files in
 * `assets/whats-new`: `<scenario>-light.mp4`, `<scenario>-dark.mp4` and a first-frame still of
 * each. `scripts/record-whats-new` makes them. A card whose files are missing shows no clip, so a
 * typo or a skipped recording costs the picture and never the page.
 *
 * This file finds clips; it does not record or rank them. ClipFrame in clip.tsx shows them.
 */

export interface ClipSource {
  video: string;
  poster: string;
}
export type Clip = Record<"light" | "dark", ClipSource>;

const files = import.meta.glob<string>("../assets/whats-new/*.{mp4,jpg}", {
  eager: true,
  query: "?url",
  import: "default",
});

/** Groups `<scenario>-<theme>.<ext>` files into clips, keeping only the complete ones. */
export function collectClips(paths: Record<string, string>): Map<string, Clip> {
  const parts = new Map<string, Partial<Record<string, string>>>();
  for (const [path, url] of Object.entries(paths)) {
    const match = /\/([a-z0-9-]+)-(light|dark)\.(mp4|jpg)$/.exec(path);
    if (!match) continue;
    const [, scenario = "", theme, ext] = match;
    const entry = parts.get(scenario) ?? {};
    entry[`${theme}.${ext}`] = url;
    parts.set(scenario, entry);
  }
  const clips = new Map<string, Clip>();
  for (const [scenario, p] of parts) {
    const light = p["light.mp4"] && p["light.jpg"];
    const dark = p["dark.mp4"] && p["dark.jpg"];
    if (!light || !dark) continue;
    clips.set(scenario, {
      light: { video: p["light.mp4"] ?? "", poster: p["light.jpg"] ?? "" },
      dark: { video: p["dark.mp4"] ?? "", poster: p["dark.jpg"] ?? "" },
    });
  }
  return clips;
}

const bundled = collectClips(files);

export function findClip(scenario: string | undefined, clips = bundled): Clip | undefined {
  return scenario ? clips.get(scenario) : undefined;
}
