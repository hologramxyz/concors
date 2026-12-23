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
export const FPS = 30;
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
   * Starts the shot at this mark. The frames before it are filmed only for a hold at that mark to
   * choose its picture from (see `freeze`).
   */
  trim?: string;
  /**
   * Leaves out a band of the box filmed, `height` CSS pixels from `y` down, and closes the gap:
   * an empty stretch of a view between two parts the clip shows (a character and the name under
   * it, say), so both fill the frame. The box is filmed that much taller than 16:10.
   */
  close?: { y: number; height: number };
  /**
   * The box filmed is not 16:10 (a column, say): centre it on a 16:10 field of the colour at its
   * left edge, so nothing beside it shows. With a height (CSS pixels, after any `close`), the field
   * is that tall, so the part is centred with room above and below it too: drawn at the scale
   * that height gives, as another shot is.
   */
  pad?: boolean | { height: number };
  /**
   * Holds part of the picture as it was at mark `from` until mark `to`, then fades to what is
   * really there over `fade` milliseconds. The picture held is the most typical of the half
   * second before `from`, never a passing frame such as a blink. For a view that redraws on every keystroke, so the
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
    /**
     * For a "settled" hold, the mark whose look it waits for, when the end of the clip has moved
     * on (a button pressed, a field dimmed while it is busy). The end of the clip by default.
     */
    like?: string;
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
function thumbnails(dir: string, count: number, box: [number, number, number, number]): Buffer[] {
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

/** One shot rendered to the frame's size without loss, ready to be joined to the others. */
export interface Part {
  file: string;
  /** In seconds. */
  duration: number;
}

/**
 * Renders one shot's frames, edited, to `file` at the frame's size, without loss. `scale` is the
 * device scale the screenshots were taken at.
 */
export function render(
  recorded: Frame[],
  file: string,
  {
    marks: recordedMarks = {},
    edit = {},
    box,
    scale = 2,
  }: {
    marks?: Marks | undefined;
    edit?: Edit | undefined;
    box: Box;
    scale?: number | undefined;
  },
): Part {
  // Each frame keeps its place in the recording, so a hold can choose from frames the clip leaves out.
  let frames = recorded.map((frame, i) => ({ ...frame, i }));
  let marks = recordedMarks;
  if (edit.trim) {
    const at = marks[edit.trim];
    if (at === undefined) throw new Error(`No mark "${edit.trim}"`);
    frames = frames.filter((frame) => frame.at >= at);
  }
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
    recorded.forEach((frame, i) => writeFileSync(join(dir, `f${i}.png`), frame.image));
    // A steady 30 frames a second, each the latest screenshot taken by then.
    const end = (frames.at(-1)?.at ?? first.at) - first.at;
    let source = 0;
    let count = 0;
    for (let n = 0; n * (1000 / FPS) <= end; n++, count++) {
      const t = first.at + n * (1000 / FPS);
      while (frames[source + 1] && (frames[source + 1]?.at ?? Infinity) <= t) source++;
      const file = `f${frames[source]?.i ?? 0}.png`;
      symlinkSync(join(dir, file), join(dir, `s${String(n).padStart(5, "0")}.png`));
    }
    const px = (n: number) => even(n * scale);
    const pixels = (b: Box) =>
      [px(b.x), px(b.y), px(b.width), px(b.height)] as [number, number, number, number];
    const w = px(box.width);
    const h = px(box.height);
    // From the filmed box to the frame: close the band, pad to 16:10, scale to the frame's size.
    const shape = (input: string) => {
      let chain = `[${input}]scale=${w}:${h}`;
      let height = h;
      if (edit.close) {
        const [top, band] = [px(edit.close.y), px(edit.close.height)];
        chain +=
          `,split[above][below];[above]crop=${w}:${top}:0:0[top];` +
          `[below]crop=${w}:${h - top - band}:0:${top + band}[bottom];[top][bottom]vstack`;
        height = h - band;
      }
      if (edit.pad) {
        // A little inside the edge: the outermost pixels can carry the box's own edge.
        const fill = colourAt(join(dir, "f0.png"), 8 * scale, Math.round(h / 2));
        const tall = typeof edit.pad === "object" ? Math.max(height, px(edit.pad.height)) : height;
        const pw = Math.max(w, even(tall * ratio));
        const ph = Math.max(tall, even(pw / ratio));
        chain += `,pad=${pw}:${ph}:(ow-iw)/2:(oh-ih)/2:color=${fill}`;
      }
      return `${chain},scale=${WIDTH}:${HEIGHT}:flags=lanczos,format=yuv444p[v]`;
    };
    const inputs = ["-framerate", String(FPS), "-i", join(dir, "s%05d.png")];
    let graph = shape("0:v");
    /**
     * The picture a hold keeps: of the frames filmed in the half second before `before` (one taken
     * after may already show the change), the one most like the rest, so a blink or a frame
     * caught mid-change is never what stays on screen.
     */
    const typical = (part: [number, number, number, number], before: number) => {
      const candidates = recorded
        .map((frame, i) => ({ at: frame.at, i }))
        .filter((frame) => frame.at < before && frame.at >= before - 500);
      if (candidates.length < 3)
        return Math.max(
          0,
          recorded.findLastIndex((f) => f.at < before),
        );
      const looks = thumbnails(dir, recorded.length, part);
      const look = (i: number) => looks[i] ?? Buffer.alloc(0);
      const apart = (i: number) =>
        candidates.reduce((sum, other) => sum + difference(look(i), look(other.i)), 0);
      return candidates.reduce((best, frame) => (apart(frame.i) < apart(best.i) ? frame : best)).i;
    };
    if (edit.freeze?.length) {
      // Each hold lays the part as it was at its start over the clip, then blends back to the
      // real picture as it ends. Holds follow one another; they do not overlap.
      const steps = [`[0:v]scale=${w}:${h},format=gbrp[s0]`];
      edit.freeze.forEach((freeze, i) => {
        const from = marks[freeze.from];
        if (from === undefined) throw new Error(`No mark "${freeze.from}"`);
        const [x, y, fw, fh] = pixels(freeze.box);
        const held = typical(pixels(freeze.box), recordedMarks[freeze.from] ?? from);
        let to = marks[freeze.to];
        if (freeze.to === "settled") {
          const watched = [pixels(freeze.box)];
          if (freeze.watch) watched.push(pixels(freeze.watch));
          const parts = watched.map((part) => thumbnails(dir, recorded.length, part));
          const like = freeze.like === undefined ? Infinity : marks[freeze.like];
          if (like === undefined) throw new Error(`No mark "${freeze.like}"`);
          const reference = frames.findLast((frame) => frame.at < like)?.i ?? recorded.length - 1;
          const settled = frames.find(
            (frame) =>
              frame.at > from &&
              // The held part may keep moving a little (a character breathes); a watched one, text
              // say, must match exactly, since a few letters move few pixels.
              parts.every((list, part) => {
                const goal = list[reference];
                return !!goal && difference(list[frame.i] ?? goal, goal) < (part === 0 ? 3 : 0.3);
              }),
          );
          to = settled?.at;
        }
        if (to === undefined) throw new Error(`No end for the hold from "${freeze.from}"`);
        const start = (from - first.at) / 1000;
        const stop = (to - first.at) / 1000;
        const fade = (freeze.fade ?? 250) / 1000;
        const f = `clip((T-${stop})/${fade},0,1)`;
        inputs.push("-i", join(dir, `f${held}.png`));
        steps.push(
          `[s${i}]split[a${i}][b${i}]`,
          `[${i + 1}:v]scale=${w}:${h},format=gbrp,crop=${fw}:${fh}:${x}:${y}[r${i}]`,
          `[a${i}][r${i}]overlay=${x}:${y}:enable='between(t,${start},${stop + fade})'[m${i}]`,
          `[m${i}][b${i}]blend=all_expr='if(between(T,${start},${stop + fade}),A*(1-${f})+B*${f},B)'[s${i + 1}]`,
        );
      });
      graph = `${steps.join(";")};${shape(`s${edit.freeze.length}`)}`;
    }
    execFileSync(ffmpeg, [
      ...["-y", "-loglevel", "error", ...inputs, "-filter_complex", graph, "-map", "[v]"],
      ...["-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", "-an", file],
    ]);
    return { file, duration: count / FPS };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * A shot from pictures already one frame apart (a scene drawn frame by frame), each the frame's
 * shape, scaled to its size. Lossless, like `render`'s, for `finish` to compress once.
 */
export function sequence(images: Buffer[], file: string): Part {
  const dir = mkdtempSync(join(tmpdir(), "whats-new-scene-"));
  try {
    images.forEach((image, n) =>
      writeFileSync(join(dir, `s${String(n).padStart(5, "0")}.png`), image),
    );
    execFileSync(ffmpeg, [
      ...["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(dir, "s%05d.png")],
      ...["-vf", `scale=${WIDTH}:${HEIGHT}:flags=lanczos,format=yuv444p`],
      ...["-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", "-an", file],
    ]);
    return { file, duration: images.length / FPS };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Writes `<out>.mp4` and `<out>.jpg` from the shots in the order they play, raising compression
 * until the clip fits the budget. Shots cross over `fade` seconds, and so does the loop, from the
 * last back to the first. With more than one shot the file opens `open` seconds before the last
 * one ends, inside its hold on the result, so its first frame, the still, is the result, and the
 * loop's own seam falls inside that hold, where nothing moves.
 */
export function finish(
  parts: Part[],
  out: string,
  { fade = 0.25, open = 0 }: { fade?: number | undefined; open?: number | undefined } = {},
): { video: number; still: number } {
  const last = parts.at(-1);
  if (!last) throw new Error("No shots");
  const inputs = parts.flatMap((part) => ["-i", part.file]);
  const norm = (i: number) => `[${i}:v]settb=AVTB,fps=${FPS},format=yuv444p`;
  let graph: string;
  if (parts.length === 1) graph = `${norm(0)},format=yuv420p[v]`;
  else {
    const n = parts.length - 1;
    const cut = last.duration - open;
    const steps = parts.slice(0, -1).map((_, i) => `${norm(i)}[p${i}]`);
    steps.push(
      `${norm(n)},split[l0][l1]`,
      `[l0]trim=start=${cut},setpts=PTS-STARTPTS,fps=${FPS}[opening]`,
      `[l1]trim=end=${cut},setpts=PTS-STARTPTS,fps=${FPS}[closing]`,
    );
    // The opening of the file, then each shot in turn, then the last shot up to that opening.
    const order = ["opening", ...parts.slice(0, -1).map((_, i) => `p${i}`), "closing"];
    const lengths = [open, ...parts.slice(0, -1).map((part) => part.duration), cut];
    let current = order[0];
    let played = lengths[0] ?? 0;
    for (let i = 1; i < order.length; i++) {
      const next = `x${i}`;
      steps.push(
        `[${current}][${order[i]}]xfade=transition=fade:duration=${fade}:offset=${played - fade}[${next}]`,
      );
      played += (lengths[i] ?? 0) - fade;
      current = next;
    }
    graph = `${steps.join(";")};[${current}]format=yuv420p[v]`;
  }
  for (const crf of [20, 23, 26, 28, 31, 34, 37, 40]) {
    execFileSync(ffmpeg, [
      ...["-y", "-loglevel", "error", ...inputs, "-filter_complex", graph, "-map", "[v]"],
      ...["-c:v", "libx264", "-preset", "veryslow", "-crf", String(crf), "-tune", "animation"],
      ...["-movflags", "+faststart", "-an", `${out}.mp4`],
    ]);
    if (statSync(`${out}.mp4`).size <= BUDGET) break;
  }
  // The still from the shot itself, not the compressed clip.
  const [still, at] = parts.length === 1 ? [parts[0], 0] : [last, last.duration - open];
  execFileSync(ffmpeg, [
    ...["-y", "-loglevel", "error", "-ss", String(at), "-i", still?.file ?? last.file],
    ...["-q:v", "4", "-frames:v", "1", `${out}.jpg`],
  ]);
  const video = statSync(`${out}.mp4`).size;
  if (video > BUDGET) throw new Error(`${out}.mp4 is ${video} bytes, over the budget`);
  return { video, still: statSync(`${out}.jpg`).size };
}
