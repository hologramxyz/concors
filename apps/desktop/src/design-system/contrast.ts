/**
 * The contrast check for the semantic tokens: every text and control pair the design system
 * promises, measured in light and dark. contrast.test.ts fails if a token change breaks one; the
 * Storybook Foundations page shows the same numbers.
 *
 * Pairs are measured on literal colours: a translucent token (a fill, a tint, the glass) is first
 * composited over the surface it sits on. What this does not measure: colour themes other than
 * the default (their own contrast tests live with the theme presets), and pixels on screen (the
 * Storybook a11y tests and the app captures do that).
 */
import { contrastRatio, mixColor } from "@/theme/color-math";
import {
  primitive,
  resolveComponent,
  resolveSemantic,
  semantic,
  type ComponentToken,
  type SemanticToken,
} from "./tokens";

export type Mode = "light" | "dark";
/**
 * WCAG 2: 4.5:1 for text, 3:1 for large text and for the parts of a control that identify it.
 * Disabled controls are exempt (WCAG 1.4.3); their numbers are reported, not required. A step
 * is a fill that must read as clearly different from a neighbouring state's fill (1.2:1).
 */
export type PairKind = "text" | "control" | "disabled" | "step";

/** A semantic token, or a component token where a component has its own background. */
export type MeasuredToken = SemanticToken | ComponentToken;

export interface ContrastPair {
  fg: SemanticToken;
  bg: MeasuredToken | `#${string}`;
  kind: PairKind;
  /** What the pair is, in the words a reader of the Foundations page needs. */
  use: string;
  /** The ratio it needs, where the kind's default does not apply. */
  min?: number;
  /** Measured in these modes only (both when absent). */
  modes?: Mode[];
  /** A translucent foreground or background sits on this surface (or literal grey) first. */
  over?: SemanticToken | `#${string}`;
  /** Two fills side by side, each on `over`, rather than `fg` drawn on `bg`. */
  beside?: boolean;
  /**
   * The background is glass over busy content: the surface with 25% of the text colour on it,
   * about what a dense block of text averages to once blurred.
   */
  busy?: boolean;
}

const SURFACES: SemanticToken[] = [
  "canvas",
  "surface",
  "surface-raised",
  "surface-sunken",
  "glass-solid",
];

/** A colour as glass shows it through its blur: each channel times the mode's brightness. */
const brighter = (hex: string, mode: Mode) => {
  const by = parseFloat(primitive.brightness[`glass-${mode}`]) / 100;
  return `#${[1, 3, 5]
    .map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * by)))
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")}`;
};

/**
 * The grey the Mac's see-through sidebar shows in dark, as measured on screen: the system material
 * under the canvas at 55%. The selected row must read on it as on the solid sidebar.
 */
export const MAC_SIDEBAR_DARK = "#2b2b2b";

/** What a sidebar's rows sit on. */
const SIDEBARS: { over: "canvas" | `#${string}`; where: string; modes?: Mode[] }[] = [
  { over: "canvas", where: "" },
  { over: MAC_SIDEBAR_DARK, where: ", on the Mac", modes: ["dark"] },
];

const onEverySurface = (fg: SemanticToken, use: string, kind: PairKind = "text") =>
  SURFACES.map((bg): ContrastPair => ({ fg, bg, kind, use }));

export const CONTRAST_PAIRS: ContrastPair[] = [
  ...onEverySurface("text-primary", "Body text"),
  ...onEverySurface("text-secondary", "Secondary text"),
  ...onEverySurface("text-tertiary", "Tertiary text (meta, timestamps)"),
  ...onEverySurface("link", "Links (underlined)"),
  {
    fg: "text-primary",
    bg: "fill-active",
    over: "surface",
    kind: "text",
    use: "Text on a selected or active row",
  },
  {
    fg: "text-primary",
    bg: "fill-hover",
    over: "surface-raised",
    kind: "text",
    use: "Text on a hovered row",
  },
  { fg: "text-on-action", bg: "action", kind: "text", use: "Primary button" },
  { fg: "text-on-action", bg: "action-hover", kind: "text", use: "Primary button, hovered" },
  { fg: "text-on-action", bg: "action-pressed", kind: "text", use: "Primary button, pressed" },
  ...onEverySurface("action", "Primary button against the surface", "control"),
  { fg: "text-on-attention", bg: "attention", kind: "text", use: "Attention: text on the fill" },
  ...onEverySurface("attention-mark", "Attention mark (dot or square): darker on light", "control"),
  {
    fg: "text-disabled",
    bg: "surface-disabled",
    kind: "disabled",
    use: "Disabled primary button (neutral grey)",
  },
  ...(["text-primary", "text-secondary", "text-tertiary"] as const).flatMap(
    (fg): ContrastPair[] => [
      { fg, bg: "glass", kind: "text", use: "Text on glass over the work area" },
      { fg, bg: "glass", busy: true, kind: "text", use: "Text on glass over busy content" },
    ],
  ),
  ...SIDEBARS.flatMap(({ over, where, ...only }): ContrastPair[] => [
    { fg: "on-selected", bg: "selected", over, ...only, kind: "text", use: `Selected row${where}` },
    {
      fg: "on-selected-muted",
      bg: "selected",
      over,
      ...only,
      kind: "text",
      use: `Quieter text on the selected row (counts, times)${where}`,
    },
  ]),
  { fg: "on-needs-you", bg: "needs-you", kind: "text", use: "Needs-you count" },
  ...(["success", "warning", "danger", "info"] as const).flatMap((status): ContrastPair[] => [
    ...onEverySurface(`status-${status}`, `Status text: ${status}`),
    {
      fg: `status-${status}`,
      bg: `status-${status}-bg`,
      over: "surface",
      kind: "text",
      use: `Status text on its tint: ${status}`,
    },
    ...onEverySurface(`status-${status}-mark`, `Status mark: ${status}`, "control"),
  ]),
  ...onEverySurface("status-neutral", "Neutral status mark", "control"),
  ...onEverySurface("focus-ring", "Focus ring", "control"),
  // In light the selected row is an ink fill (3:1 against the sidebar). In dark it is a quiet
  // overlay: measured instead as a step above the sidebar (1.25:1) and above a hovered row (1.2:1),
  // on the solid sidebar and on the Mac's; its full-white text against the grey text of other rows
  // marks it too. The selected tab is the same overlay over the same window.
  {
    fg: "selected",
    bg: "canvas",
    kind: "control",
    modes: ["light"],
    use: "Selected pill against the sidebar",
  },
  ...SIDEBARS.flatMap(({ over, where, ...only }): ContrastPair[] => [
    {
      fg: "selected",
      bg: "sidebar-row-hover",
      over,
      beside: true,
      ...only,
      kind: "step",
      use: `Selected row against a hovered row${where}`,
    },
    {
      fg: "selected",
      bg: over,
      ...only,
      kind: "step",
      min: 1.25,
      use: `Selected row against the sidebar${where}`,
    },
    {
      fg: "fill-active",
      bg: over,
      modes: ["dark"],
      kind: "step",
      min: 1.25,
      use: `Selected tab against the window${where}`,
    },
  ]),
  // Cards and blocks on a page (the Tasks board's cards, every Settings block): the raised surface
  // on the work area, at least what the Tasks cards get (1.10:1 in light, 1.09:1 in dark).
  {
    fg: "surface-raised",
    bg: "surface",
    kind: "step",
    min: 1.08,
    use: "Card or block against the page",
  },
  // The content panel against the window around it. In dark a close step (dark.900 on dark.950): its
  // faint edge marks it too.
  { fg: "surface", bg: "canvas", kind: "step", min: 1.03, use: "Content panel against the window" },
  // A menu or popover without its glass, over the page.
  { fg: "glass-solid", bg: "surface", kind: "step", min: 1.1, use: "Menu against the page" },
  // A bot's result or a command to copy, set into the page: the window's own tone in dark.
  {
    fg: "surface-sunken",
    bg: "surface",
    kind: "step",
    min: 1.03,
    use: "Sunken block against the page",
  },
  {
    fg: "needs-you",
    bg: "selected",
    over: "canvas",
    kind: "control",
    use: "Needs-you count against the selected pill",
  },
  // Fields (input, textarea, input group, select, search fields) are marked by their fill, not an
  // outline: the field's tint a step above every surface it sits on, at least what a card gets
  // against the page. Their faint rest and hover edges are lines, not measured. The edge that
  // must reach 3:1 is the focus edge (and the invalid edge), against the field on every surface.
  // The composer is exempt: it sits on the raised surface, which sets it apart from the page, and
  // its faint edge and lack of a focus edge are a decision (the caret shows focus).
  ...SURFACES.map((bg): ContrastPair => ({
    fg: "fill-control",
    bg,
    kind: "step",
    min: 1.08,
    use: "Field fill against the surface it sits on",
  })),
  ...SURFACES.flatMap((over): ContrastPair[] => [
    {
      fg: "focus-ring",
      bg: "fill-control",
      over,
      kind: "control",
      use: "Field edge on focus, against the field",
    },
    {
      fg: "status-danger",
      bg: "fill-control",
      over,
      kind: "control",
      use: "Invalid field edge, against the field",
    },
  ]),
  // Checks and radios keep a 3:1 outline on every surface.
  ...onEverySurface("border-field", "Check or radio outline", "control"),
];

const HEX = /^#[0-9a-f]{6}$/i;
const isHex = (value: string): value is `#${string}` => value.startsWith("#");
const MIX = /^color-mix\(in srgb, var\(--ds-([a-z-]+)\) (\d+(?:\.\d+)?)%, transparent\)$/;
const RGBA = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/;
const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, "0");

/** A token as an opaque hex colour, compositing a translucent one over `under`. */
export function opaqueToken(token: MeasuredToken, mode: Mode, under: string): string {
  const value =
    (resolveSemantic(mode) as Record<MeasuredToken, string>)[token] ??
    resolveComponent(mode)[token as ComponentToken];
  if (HEX.test(value)) return value.toLowerCase();
  const mix = MIX.exec(value);
  if (mix) {
    const base = opaqueToken(mix[1] as MeasuredToken, mode, under);
    return mixColor(under, base, Number(mix[2]) / 100);
  }
  const rgba = RGBA.exec(value);
  if (rgba) {
    const color = `#${hex2(Number(rgba[1]))}${hex2(Number(rgba[2]))}${hex2(Number(rgba[3]))}`;
    return mixColor(under, color, Number(rgba[4]));
  }
  throw new Error(`Cannot measure --ds-${token}: ${value}`);
}

export interface ContrastResult extends ContrastPair {
  mode: Mode;
  ratio: number;
  needs: number;
  passes: boolean;
}

export function measure(pair: ContrastPair, mode: Mode): ContrastResult {
  const opaque = (on: ContrastPair["bg"], below: string) =>
    isHex(on) ? on : opaqueToken(on, mode, below);
  const surface = opaque(pair.over ?? "surface", "#808080");
  const under = pair.busy
    ? mixColor(surface, opaqueToken("text-primary", mode, surface), 0.25)
    : surface;
  // Glass brightens what is behind it, which takes contrast from light text.
  const bg = opaque(pair.bg, pair.bg === "glass" ? brighter(under, mode) : under);
  const fg = opaqueToken(pair.fg, mode, pair.beside ? under : bg);
  const ratio = Math.round(contrastRatio(fg, bg) * 100) / 100;
  const needs =
    pair.min ??
    (pair.kind === "text" ? 4.5 : pair.kind === "control" ? 3 : pair.kind === "step" ? 1.2 : 1);
  return { ...pair, mode, ratio, needs, passes: ratio >= needs };
}

export function contrastReport(): ContrastResult[] {
  return (["light", "dark"] as const).flatMap((mode) =>
    CONTRAST_PAIRS.filter((pair) => !pair.modes || pair.modes.includes(mode)).map((pair) =>
      measure(pair, mode),
    ),
  );
}

/** Every semantic token the report covers, so a new token without a pair is noticed. */
export const MEASURED = new Set(CONTRAST_PAIRS.flatMap((pair) => [pair.fg, pair.bg]));
export const ALL_SEMANTIC = Object.keys(semantic) as SemanticToken[];
