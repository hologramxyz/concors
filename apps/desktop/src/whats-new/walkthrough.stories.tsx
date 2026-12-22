import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, waitFor, within } from "storybook/test";

import lightPoster from "@/assets/setup/bots.jpg";
import lightVideo from "@/assets/setup/bots.mp4";
import darkPoster from "@/assets/setup/channels.jpg";
import darkVideo from "@/assets/setup/channels.mp4";
import type { Clip } from "./clips";
import type { Highlight } from "./model";
import { Walkthrough } from "./walkthrough";

// Any two recordings will do, as long as light and dark differ, so the story can tell them apart.
const clips = new Map<string, Clip>([
  [
    "fixture",
    {
      light: { video: lightVideo, poster: lightPoster },
      dark: { video: darkVideo, poster: darkPoster },
    },
  ],
]);
const expected = () =>
  document.documentElement.classList.contains("dark")
    ? { video: darkVideo, poster: darkPoster }
    : { video: lightVideo, poster: lightPoster };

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
    // No card names a clip, so there is no frame and the modal is as it was before clips.
    await expect(dialog.querySelector("[data-whats-new-clip]")).toBeNull();
    // Its own size, which the opening zoom does not change.
    const height = dialog.offsetHeight;
    await expect(within(dialog).queryByRole("button", { name: "Skip" })).toBeNull();
    await expect(within(dialog).queryByRole("button", { name: "Back" })).toBeNull();
    // Measured from the dialog's edge, since the opening zoom moves both.
    const inset = () =>
      dialog.getBoundingClientRect().right - button("Next").getBoundingClientRect().right;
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

// The last is named, but there are no files for it: the frame stays and stays empty.
const withClips = (args: { cards: readonly Highlight[] }) =>
  args.cards.map((card, i) => ({ ...card, clip: i < 2 ? "fixture" : "not-recorded" }));
const found = <T,>(element: T | null): T => {
  if (!element) throw new Error("Not rendered");
  return element;
};

/**
 * A card can name a clip. It plays muted and looping, without controls, at the top of its page, in
 * the app's theme. Every page keeps the 16:10 frame, so one without a clip moves nothing.
 */
export const WithClip: Story = {
  args: { clips },
  render: (args) => <Walkthrough {...args} cards={withClips(args)} />,
  play: async ({ userEvent }) => {
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog).toHaveFocus());
    const frame = () => found(dialog.querySelector<HTMLElement>("[data-whats-new-clip]"));
    const video = found(dialog.querySelector("video"));
    await expect(frame().dataset["whatsNewClip"]).toBe("video");
    await expect(video.getAttribute("src")).toBe(expected().video);
    await expect(video.muted).toBe(true);
    await expect(video.loop).toBe(true);
    await expect(video.autoplay).toBe(true);
    await expect(video.controls).toBe(false);
    await expect(frame().offsetWidth / frame().offsetHeight).toBeCloseTo(1.6, 1);
    const height = dialog.offsetHeight;
    const button = (name: string) => within(dialog).getByRole("button", { name });

    await userEvent.click(button("Next"));
    await expect(dialog.querySelectorAll("video")).toHaveLength(1);
    await userEvent.click(button("Next"));
    // Only the page showing plays: the last page has no clip, so nothing is left playing.
    await expect(frame().dataset["whatsNewClip"]).toBe("empty");
    await expect(dialog.querySelector("video")).toBeNull();
    await expect(dialog.offsetHeight).toBe(height);
  },
};

/** With reduced motion, the clip's first frame stands still in its place. */
export const ReducedMotion: Story = {
  args: { clips },
  render: (args) => <Walkthrough {...args} cards={withClips(args)} />,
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
