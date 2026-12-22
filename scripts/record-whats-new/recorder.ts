// Films one region of the page while a scenario plays, and turns the frames into a small looping
// clip and its first-frame still. It takes screenshots at the device's 2x scale rather than a
// screencast, which Chromium sends only at the window's CSS size, and lays them on a steady 30
// frames a second by time, so a slow screenshot holds a frame instead of speeding the clip up.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";

/** What the What's new frame shows: 16:10, at twice its 512 CSS pixels. */
export const WIDTH = 1024;
export const HEIGHT = 640;
const FPS = 30;
/** Each file stays small enough to ship inside the app. */
const BUDGET = 300 * 1024;
const ffmpeg = process.env["FFMPEG"] ?? "ffmpeg";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The region around `locators`, padded and widened or heightened to 16:10 within the page. */
export async function region(page: Page, around: Locator[] | Box, pad = 0): Promise<Box> {
  const locators = Array.isArray(around) ? around : [];
  const boxes: Box[] = Array.isArray(around) ? [] : [around];
  for (const locator of locators) {
    const box = await locator.boundingBox();
    if (!box) throw new Error(`Not visible: ${locator.toString()}`);
    boxes.push(box);
  }
  const viewport = page.viewportSize() ?? { width: 1280, height: 800 };
  const left = Math.min(...boxes.map((b) => b.x)) - pad;
  const top = Math.min(...boxes.map((b) => b.y)) - pad;
  const right = Math.max(...boxes.map((b) => b.x + b.width)) + pad;
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + pad;
  // Grow the short side to 16:10, then shrink both to fit the window, keeping the centre.
  const grown = Math.max(right - left, (bottom - top) * 1.6);
  const width = Math.min(grown, viewport.width, viewport.height * 1.6);
  const height = width / 1.6;
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  const x = Math.max(0, Math.min(cx - width / 2, viewport.width - width));
  const y = Math.max(0, Math.min(cy - height / 2, viewport.height - height));
  return { x, y, width, height };
}

interface Frame {
  at: number;
  image: Buffer;
}

/** Screenshots `box` until `act` finishes, then for `hold` milliseconds more. */
export async function film(
  page: Page,
  box: Box,
  act: () => Promise<void>,
  { lead = 1200, hold = 2600 } = {},
): Promise<Frame[]> {
  const frames: Frame[] = [];
  let stop = false;
  const shoot = (async () => {
    while (!stop) {
      const at = performance.now();
      const image = await page.screenshot({
        clip: box,
        type: "png",
        caret: "hide",
        scale: "device",
      });
      frames.push({ at, image });
    }
  })();
  await page.waitForTimeout(lead);
  await act();
  await page.waitForTimeout(hold);
  stop = true;
  await shoot;
  return frames;
}

/** Writes `<out>.mp4` and `<out>.jpg`, raising compression until the clip fits the budget. */
export function encode(frames: Frame[], out: string): { video: number; still: number } {
  const first = frames[0];
  if (!first) throw new Error("No frames");
  const dir = mkdtempSync(join(tmpdir(), "whats-new-clip-"));
  try {
    frames.forEach((frame, i) => writeFileSync(join(dir, `f${i}.png`), frame.image));
    // A steady 30 frames a second, each the latest screenshot taken by then.
    const end = (frames.at(-1)?.at ?? first.at) - first.at;
    let source = 0;
    for (let n = 0; n * (1000 / FPS) <= end; n++) {
      const t = first.at + n * (1000 / FPS);
      while (frames[source + 1] && (frames[source + 1]?.at ?? Infinity) <= t) source++;
      symlinkSync(join(dir, `f${source}.png`), join(dir, `s${String(n).padStart(5, "0")}.png`));
    }
    const scale = `scale=${WIDTH}:${HEIGHT}:flags=lanczos`;
    for (const crf of [28, 31, 34, 37, 40]) {
      execFileSync(ffmpeg, [
        ...["-y", "-loglevel", "error", "-framerate", String(FPS)],
        ...["-i", join(dir, "s%05d.png"), "-vf", `${scale},format=yuv420p`],
        ...["-c:v", "libx264", "-preset", "veryslow", "-crf", String(crf), "-tune", "animation"],
        ...["-movflags", "+faststart", "-an", `${out}.mp4`],
      ]);
      if (statSync(`${out}.mp4`).size <= BUDGET) break;
    }
    execFileSync(ffmpeg, [
      ...["-y", "-loglevel", "error", "-i", join(dir, "f0.png")],
      ...["-vf", scale, "-q:v", "4", "-frames:v", "1", `${out}.jpg`],
    ]);
    const video = statSync(`${out}.mp4`).size;
    if (video > BUDGET) throw new Error(`${out}.mp4 is ${video} bytes, over the budget`);
    return { video, still: statSync(`${out}.jpg`).size };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
