import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, waitFor, within } from "storybook/test";

import lightPoster from "@/assets/setup/bots.jpg";
import lightVideo from "@/assets/setup/bots.mp4";
import darkPoster from "@/assets/setup/channels.jpg";
import darkVideo from "@/assets/setup/channels.mp4";
import stillLight from "@/assets/setup/machine.jpg";
import type { MediaLibrary } from "./clips";
import type { Highlight } from "./model";
import { Walkthrough } from "./walkthrough";

// Any recordings and pictures will do, as long as light and dark differ, so the story can tell
// them apart.
const fixture = {
  light: { video: lightVideo, poster: lightPoster },
  dark: { video: darkVideo, poster: darkPoster },
};
const media: MediaLibrary = {
  clips: new Map([
    ["fixture", fixture],
    // A second clip, so moving to the next page shows it is a new video, not the same one.
    ["other", { light: fixture.dark, dark: fixture.light }],
  ]),
  stills: new Map([
    ["fixture", { light: { poster: lightPoster }, dark: { poster: darkPoster } }],
    ["picture", { light: { poster: stillLight }, dark: { poster: darkPoster } }],
  ]),
};
const theme = () => (document.documentElement.classList.contains("dark") ? "dark" : "light");
const expected = () => fixture[theme()];

const meta: Meta<typeof Walkthrough> = {
  title: "UI/What’s new",
  component: Walkthrough,
  args: {
    version: "1.2.0",
    onClose: fn(),
    returnFocus: () => null,
    // One, two and three lines of text, so a height that follows the page would show.
    cards: [
      { title: "Faster search", body: "Results appear as you type." },
      {
        title: "Make a bot from its character",
        body: "New bot opens the character board, and a name is all it needs: its role comes from the name you give it, and you can change it later.",
      },
      {
        title: "Review requests in Tasks",
        body: "Step through waiting requests, inspect commands and confirm suggested answers without leaving the board. Answered requests move on by themselves, and the next one opens in the same place, so your hand never has to move.",
      },
    ],
  },
};
export default meta;
type Story = StoryObj<typeof Walkthrough>;

/**
 * Shown once after an update. The dialog keeps its height from page to page, the close button is
 * the only way to skip, Next keeps its place when Back appears, and no button has focus until the
 * keyboard moves it there.
 */
export const Pages: Story = {
  play: async ({ args, userEvent }) => {
    const dialog = await screen.findByRole("dialog");
    const button = (name: string) => within(dialog).getByRole("button", { name });
    await waitFor(() => expect(dialog).toHaveFocus());
    // No card names a picture, so there is no frame and the modal is as it was before pictures.
    await expect(dialog.querySelector("[data-whats-new-clip]")).toBeNull();
    // Its own size, which the opening zoom does not change.
    // The fallback font can wrap the longest card onto an extra line.
    await document.fonts.ready;
    const height = dialog.offsetHeight;
    await expect(within(dialog).queryByRole("button", { name: "Skip" })).toBeNull();
    await expect(within(dialog).queryByRole("button", { name: "Back" })).toBeNull();
    // Measured from the dialog's edge, in the dialog's own pixels: the opening zoom moves both
    // edges and scales the gap between them, and it can still be running at the second reading.
    const inset = () => {
      const box = dialog.getBoundingClientRect();
      const gap = box.right - button("Next").getBoundingClientRect().right;
      return (gap * dialog.offsetWidth) / box.width;
    };
    const next = inset();

    await userEvent.click(button("Next"));
    await expect(
      within(dialog).getByRole("heading", { name: "Make a bot from its character" }),
    ).toBeInTheDocument();
    await expect(dialog.offsetHeight).toBe(height);
    await expect(button("Back")).toBeInTheDocument();
    await expect(inset()).toBeCloseTo(next, 0);

    await userEvent.keyboard("{ArrowRight}");
    await expect(dialog.offsetHeight).toBe(height);
    await expect(button("Close What’s new")).toBeInTheDocument();
    await userEvent.click(button("Done"));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

/** Escape closes it from any page, like the close button. */
export const Escape: Story = {
  play: async ({ args, userEvent }) => {
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog).toHaveFocus());
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

const found = <T,>(element: T | null): T => {
  if (!element) throw new Error("Not rendered");
  return element;
};
const frames = (dialog: HTMLElement) =>
  dialog.querySelectorAll<HTMLElement>("[data-whats-new-clip]");

/** Two clips and a still: every page has a picture, so every page shows one. */
const allMedia = (args: { cards: readonly Highlight[] }) =>
  args.cards.map((card, i) => ({
    ...card,
    ...[{ clip: "fixture" }, { clip: "other" }, { still: "picture" }][i],
  }));

/**
 * A card can name a clip or a still. A clip plays muted and looping, without controls, at the top
 * of its page, in the app's theme; a still stands in the same 16:10 frame. Only the page showing
 * plays, and the dialog keeps its height.
 */
export const AllMedia: Story = {
  args: { media },
  render: (args) => <Walkthrough {...args} cards={allMedia(args)} />,
  play: async ({ userEvent }) => {
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog).toHaveFocus());
    const frame = () => found(frames(dialog)[0] ?? null);
    const video = found(dialog.querySelector("video"));
    await expect(frame().dataset["whatsNewClip"]).toBe("video");
    await expect(video.getAttribute("src")).toBe(expected().video);
    await expect(video.muted).toBe(true);
    await expect(video.loop).toBe(true);
    await expect(video.autoplay).toBe(true);
    await expect(video.controls).toBe(false);
    await expect(frame().offsetWidth / frame().offsetHeight).toBeCloseTo(1.6, 1);
    // The fallback font can wrap the longest card onto an extra line.
    await document.fonts.ready;
    const height = dialog.offsetHeight;
    const button = (name: string) => within(dialog).getByRole("button", { name });

    await userEvent.click(button("Next"));
    // Only the page showing plays: one video, now the second page's.
    await waitFor(() =>
      expect(found(dialog.querySelector("video")).getAttribute("src")).toBe(
        media.clips.get("other")?.[theme()].video,
      ),
    );
    await expect(dialog.querySelectorAll("video")).toHaveLength(1);
    await expect(dialog.offsetHeight).toBe(height);
    await userEvent.click(button("Next"));
    // The still: nothing is left playing, and the picture is the one for this theme.
    await expect(frame().dataset["whatsNewClip"]).toBe("still");
    await expect(dialog.querySelector("video")).toBeNull();
    await expect(found(frame().querySelector("img")).getAttribute("src")).toBe(
      media.stills.get("picture")?.[theme()].poster,
    );
    await expect(dialog.offsetHeight).toBe(height);
  },
};

/**
 * One page without a picture, here a clip that was never recorded: no page shows one, rather than
 * an empty band on that page or a dialog that changes height.
 */
export const MixedMedia: Story = {
  args: { media },
  render: (args) => (
    <Walkthrough
      {...args}
      cards={args.cards.map((card, i) => ({ ...card, clip: i === 1 ? "not-recorded" : "fixture" }))}
    />
  ),
  play: async ({ userEvent }) => {
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog).toHaveFocus());
    const button = (name: string) => within(dialog).getByRole("button", { name });
    for (const step of [0, 1, 2]) {
      await expect(frames(dialog)).toHaveLength(0);
      if (step < 2) await userEvent.click(button("Next"));
    }
  },
};

/** With reduced motion, a clip's first frame stands still in its place. */
export const ReducedMotion: Story = {
  args: { media },
  render: (args) => <Walkthrough {...args} cards={allMedia(args)} />,
  beforeEach: () => {
    const original = window.matchMedia;
    window.matchMedia = (query: string) => {
      if (!query.includes("prefers-reduced-motion")) return original.call(window, query);
      const reduced: Partial<MediaQueryList> = {
        matches: true,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      };
      return reduced as MediaQueryList;
    };
    return () => {
      window.matchMedia = original;
    };
  },
  play: async () => {
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog).toHaveFocus());
    await expect(dialog.querySelector("video")).toBeNull();
    const still = found(
      dialog.querySelector<HTMLImageElement>('[data-whats-new-clip="still"] img'),
    );
    await expect(still.getAttribute("src")).toBe(expected().poster);
  },
};
