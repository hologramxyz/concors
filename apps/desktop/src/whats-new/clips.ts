/**
 * The pictures at the top of What's new pages. A card names either a clip, a few seconds of the
 * real app (`"clip": "bot-from-character"`), or a still (`"still": "new-sidebar"`), for a change a
 * picture shows but a recording does not. Both live in `assets/whats-new`, one file per theme:
 * a clip is `<name>-light.mp4` and `<name>-dark.mp4` with a first-frame `.jpg` of each, which
 * reduced motion shows instead; a still is `<name>-light` and `<name>-dark`, `.jpg` or `.png`.
 * `scripts/record-whats-new` makes the clips.
 *
 * A walkthrough shows pictures only when every page has one (see `walkthroughMedia`), so a typo,
 * a skipped recording or a card without a picture costs the pictures and never the page.
 *
 * This file finds media; it does not record or rank it. ClipFrame in clip.tsx shows it.
 */
import type { Highlight } from "./model";

export interface MediaSource {
  /** Absent for a still. */
  video?: string;
  /** The still, or a clip's first frame. */
  poster: string;
}
export type Media = Record<"light" | "dark", MediaSource>;

const files = import.meta.glob<string>("../assets/whats-new/*.{mp4,jpg,png}", {
  eager: true,
  query: "?url",
  import: "default",
});

export interface MediaLibrary {
  clips: Map<string, Media>;
  stills: Map<string, Media>;
}

/** Groups `<name>-<theme>.<ext>` files into clips and stills, keeping only complete ones. */
export function collectMedia(paths: Record<string, string>): MediaLibrary {
  const parts = new Map<string, Partial<Record<string, string>>>();
  for (const [path, url] of Object.entries(paths)) {
    const match = /\/([a-z0-9-]+)-(light|dark)\.(mp4|jpg|png)$/.exec(path);
    if (!match) continue;
    const [, name = "", theme, ext] = match;
    const entry = parts.get(name) ?? {};
    // A still is a .jpg or a .png, not both: with both, the one listed last is used.
    entry[`${theme}.${ext === "png" ? "jpg" : ext}`] = url;
    parts.set(name, entry);
  }
  const clips = new Map<string, Media>();
  const stills = new Map<string, Media>();
  for (const [name, p] of parts) {
    const light = p["light.jpg"];
    const dark = p["dark.jpg"];
    if (!light || !dark) continue;
    stills.set(name, { light: { poster: light }, dark: { poster: dark } });
    const lightVideo = p["light.mp4"];
    const darkVideo = p["dark.mp4"];
    if (lightVideo && darkVideo)
      clips.set(name, {
        light: { video: lightVideo, poster: light },
        dark: { video: darkVideo, poster: dark },
      });
  }
  return { clips, stills };
}

const bundled = collectMedia(files);

/** The card's clip, or else its still; undefined when it names neither or its files are missing. */
export function findMedia(
  card: Pick<Highlight, "clip" | "still">,
  library: MediaLibrary = bundled,
): Media | undefined {
  return (
    (card.clip ? library.clips.get(card.clip) : undefined) ??
    (card.still ? library.stills.get(card.still) : undefined)
  );
}

/**
 * Each page's picture, when every page has one; otherwise none at all. A frame on some pages
 * only would leave the others with an empty band, or make the dialog change height between pages.
 */
export function walkthroughMedia(
  cards: readonly Pick<Highlight, "clip" | "still">[],
  library: MediaLibrary = bundled,
): Media[] | null {
  const media = cards.map((card) => findMedia(card, library));
  return media.every((item): item is Media => item !== undefined) && media.length ? media : null;
}
