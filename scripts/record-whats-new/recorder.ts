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

/** Moments in a clip, named by the scenario as it plays: performance.now() when each happened. */
export type Marks = Record<string, number>;

/**
 * Screenshots `box` until `act` finishes, then for `hold` milliseconds more. `act` can name moments
 * with `mark`, for `encode` to edit around.
 */
export async function film(
  page: Page,
  box: Box,
  act: (mark: (name: string) => void) => Promise<void>,
  { lead = 1200, hold = 2600 } = {},
): Promise<{ frames: Frame[]; marks: Marks }> {
  const frames: Frame[] = [];
  const marks: Marks = {};
  let stop = false;
  const shoot = (async () => {
    while (!stop) {
      const image = await page.screenshot({
        clip: box,
        type: "png",
        caret: "hide",
        scale: "device",
      });
      // Timed when it returns: a busy page makes the capture wait for its next paint, so the
      // picture is of then, not of when it was asked for.
      frames.push({ at: performance.now(), image });
    }
  })();
  await page.waitForTimeout(lead);
  await act((name) => (marks[name] = performance.now()));
  await page.waitForTimeout(hold);
  stop = true;
  await shoot;
  return { frames, marks };
}

export interface Edit {
  /**
   * Leaves out what happened between two marks, a wait the clip need not show (a view rebuilding,
   * say). A hold from `from` with `to: from` then fades across the cut.
   */
  cut?: { from: string; to: string };
  /**
   * The box filmed is not 16:10 (a column, say): centre it on a 16:10 field of the colour at its
   * left edge, so nothing beside it shows.
   */
  pad?: boolean;
  /**
   * Holds part of the picture as it was at mark `from` until mark `to`, then fades to what is
   * really there over `fade` milliseconds. For a view that redraws on every keystroke, so the
   * clip changes once, when the input is complete. `box` is in CSS pixels within the filmed box.
   */
  freeze?: {
    box: Box;
    from: string;
    /**
     * The mark it ends at, or "settled": the first frame after `from` where the held part looks
     * as it does at the end of the clip. A busy page paints late, so its frames trail the marks.
     */
    to: string;
    /** Another part that must also look as it does at the end before a "settled" hold ends. */
    watch?: Box;
    fade?: number;
  }[];
}

const ratio = 1.6;
const even = (n: number) => 2 * Math.round(n / 2);

/** The colour of the pixel at (x, y), as ffmpeg's 0xRRGGBB. */
function colourAt(file: string, x: number, y: number) {
  const rgb = execFileSync(ffmpeg, [
    ...["-loglevel", "error", "-i", file, "-vf", `crop=1:1:${x}:${y}`],
    ...["-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
  ]);
  return `0x${[...rgb.subarray(0, 3)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Small grey copies of one part of every frame, to tell when that part stops changing. */
function thumbnails(dir: string, count: number, box: number[]): Buffer[] {
  const [x, y, w, h] = box;
  const size = 48 * 30;
  const raw = execFileSync(
    ffmpeg,
    [
      ...["-loglevel", "error", "-framerate", "30", "-i", join(dir, "f%d.png")],
      ...["-vf", `crop=${w}:${h}:${x}:${y},scale=48:30,format=gray`],
      ...["-f", "rawvideo", "-"],
    ],
    { maxBuffer: count * size + 1024 },
  );
  return Array.from({ length: count }, (_, i) => raw.subarray(i * size, (i + 1) * size));
}
const difference = (a: Buffer, b: Buffer) =>
  a.reduce((sum, value, i) => sum + Math.abs(value - (b[i] ?? 0)), 0) / a.length;

/** Writes `<out>.mp4` and `<out>.jpg`, raising compression until the clip fits the budget. */
export function encode(
  recorded: Frame[],
  out: string,
  { marks: recordedMarks = {}, edit = {}, box }: { marks?: Marks; edit?: Edit; box: Box },
): { video: number; still: number } {
  let frames = recorded;
  let marks = recordedMarks;
  if (edit.cut) {
    const from = marks[edit.cut.from];
    const to = marks[edit.cut.to];
    if (from === undefined || to === undefined) throw new Error("Cut marks were not set");
    const gap = to - from;
    const later = (at: number) => (at >= to ? at - gap : at);
    frames = frames.filter((frame) => frame.at < from || frame.at >= to);
    frames = frames.map((frame) => ({ ...frame, at: later(frame.at) }));
    marks = Object.fromEntries(Object.entries(marks).map(([name, at]) => [name, later(at)]));
  }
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
    // The screenshots are at twice the CSS size.
    const w = even(box.width * 2);
    const h = even(box.height * 2);
    let tail = `scale=${w}:${h}`;
    if (edit.pad) {
      // A little inside the edge: the outermost pixels can carry the box's own edge.
      const fill = colourAt(join(dir, "f0.png"), 16, Math.round(h / 2));
      const pw = Math.max(w, even(h * ratio));
      const ph = Math.max(h, even(pw / ratio));
      tail += `,pad=${pw}:${ph}:(ow-iw)/2:(oh-ih)/2:color=${fill}`;
    }
    tail += `,scale=${WIDTH}:${HEIGHT}:flags=lanczos`;
    const inputs = ["-framerate", String(FPS), "-i", join(dir, "s%05d.png")];
    let graph = `[0:v]${tail},format=yuv420p[v]`;
    if (edit.freeze?.length) {
      // Each hold lays the part as it was at its start over the clip, then blends back to the
      // real picture as it ends. Holds follow one another; they do not overlap.
      const steps = [`[0:v]scale=${w}:${h},format=gbrp[s0]`];
      edit.freeze.forEach((freeze, i) => {
        const from = marks[freeze.from];
        if (from === undefined) throw new Error(`No mark "${freeze.from}"`);
        // The last frame taken before the hold starts: one taken after may already show the change.
        const held = frames.findLastIndex((frame) => frame.at < from);
        const [x, y, fw, fh] = [
          freeze.box.x,
          freeze.box.y,
          freeze.box.width,
          freeze.box.height,
        ].map((n) => even(n * 2));
        let to = marks[freeze.to];
        if (freeze.to === "settled") {
          const watched = [[x, y, fw, fh]];
          if (freeze.watch)
            watched.push(
              [freeze.watch.x, freeze.watch.y, freeze.watch.width, freeze.watch.height].map((n) =>
                even(n * 2),
              ),
            );
          const parts = watched.map((part) => thumbnails(dir, frames.length, part));
          const settled = frames.findIndex(
            (frame, i) =>
              frame.at > from &&
              // The held part may keep moving a little (a character breathes); a watched one, text
              // say, must match exactly, since a few letters move few pixels.
              parts.every((list, part) => {
                const last = list.at(-1);
                return !!last && difference(list[i] ?? last, last) < (part === 0 ? 3 : 0.3);
              }),
          );
          to = frames[settled]?.at;
        }
        if (to === undefined) throw new Error(`No end for the hold from "${freeze.from}"`);
        const start = (from - first.at) / 1000;
        const stop = (to - first.at) / 1000;
        const fade = (freeze.fade ?? 250) / 1000;
        const f = `clip((T-${stop})/${fade},0,1)`;
        inputs.push("-i", join(dir, `f${Math.max(0, held)}.png`));
        steps.push(
          `[s${i}]split[a${i}][b${i}]`,
          `[${i + 1}:v]scale=${w}:${h},format=gbrp,crop=${fw}:${fh}:${x}:${y}[r${i}]`,
          `[a${i}][r${i}]overlay=${x}:${y}:enable='between(t,${start},${stop + fade})'[m${i}]`,
          `[m${i}][b${i}]blend=all_expr='if(between(T,${start},${stop + fade}),A*(1-${f})+B*${f},B)'[s${i + 1}]`,
        );
      });
      graph = `${steps.join(";")};[s${edit.freeze.length}]${tail},format=yuv420p[v]`;
    }
    for (const crf of [28, 31, 34, 37, 40]) {
      execFileSync(ffmpeg, [
        ...["-y", "-loglevel", "error", ...inputs, "-filter_complex", graph, "-map", "[v]"],
        ...["-c:v", "libx264", "-preset", "veryslow", "-crf", String(crf), "-tune", "animation"],
        ...["-movflags", "+faststart", "-an", `${out}.mp4`],
      ]);
      if (statSync(`${out}.mp4`).size <= BUDGET) break;
    }
    execFileSync(ffmpeg, [
      ...["-y", "-loglevel", "error", "-i", join(dir, "f0.png")],
      ...["-vf", tail, "-q:v", "4", "-frames:v", "1", `${out}.jpg`],
    ]);
    const video = statSync(`${out}.mp4`).size;
    if (video > BUDGET) throw new Error(`${out}.mp4 is ${video} bytes, over the budget`);
    return { video, still: statSync(`${out}.jpg`).size };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
