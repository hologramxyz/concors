/**
 * The Concors design tokens: the one source of truth for every design value the shared UI uses.
 *
 * Three layers:
 * - **primitive**: raw values (the palette, the 4px spacing scale, radii, type, motion, blur,
 *   opacity, z-index layers). Nothing in the app should use a primitive directly, except a
 *   semantic or component token.
 * - **semantic**: what a value is for (canvas, surface, text, accent, selected, focus ring…), with
 *   a light and a dark value each. This is what components use.
 * - **component**: only where one component needs a value of its own (the composer, the sidebar
 *   row, the segmented control's thumb, the toast).
 *
 * `tokens.css` is generated from this file (`pnpm --filter @concors/desktop tokens`), and a test
 * fails if the two differ, so no value is written twice. Code reads tokens through `ds` (CSS
 * variable references, so colour themes and light/dark keep working) and, where it needs the
 * actual value (the contrast check, canvas drawing), through `resolveSemantic`.
 *
 * What this module does not do: it holds no Tailwind config (styles.css maps these variables into
 * Tailwind's theme) and no colour-theme data (theme/color-theme.ts maps a theme onto the semantic
 * tokens at run time).
 */

/** A reference to another token, written `{group.path}`; resolved for the CSS and the TS map. */
type Ref = `{${string}}`;
type Value = string | number | Ref;
interface Tree {
  [key: string]: Value | Tree;
}

export const primitive = {
  color: {
    // The default Supervisor's yellow (attention), and the same with as much ink as a small mark
    // takes to reach 3:1 on light (attention-colour.test.ts holds both).
    yellow: { 500: "#fece00", mark: "#967b08" },
    // Signal (brand, kept as is): the lilac of text selection, ink, paper and the board's neutral
    // (never used for text: 4.2:1).
    lilac: { 500: "#c1b7fe" },
    ink: "#121212",
    paper: "#f5f6f8",
    neutral: "#737780",
    white: "#ffffff",
    black: "#000000",
    // Light greys, mixed from ink and paper.
    light: {
      0: "#f5f6f8",
      50: "#eaebed",
      100: "#e2e3e5",
      150: "#dedfe1",
      400: "#9b9c9e",
      600: "#5c5d60",
      700: "#565657",
    },
    // Dark greys: red = green = blue for every one.
    dark: {
      100: "#ededed",
      200: "#d6d6d6",
      300: "#a6a6a6",
      400: "#8f8f8f",
      450: "#666666",
      500: "#5e5e5e",
      600: "#3a3a3a",
      700: "#2c2c2c",
      750: "#262626",
      800: "#222222",
      850: "#1a1a1a",
      900: "#161616",
      950: "#121212",
    },
    // Status colours (STATUS_SCALE below): in each theme every status colour has the same OKLCH
    // lightness, and each takes the same share (85%) of the most chroma its hue allows there, so
    // all look equally vivid. Readable as text (4.5:1) on every surface and on its own tint.
    success: { light: "#24703b", dark: "#3fba65" },
    warning: { light: "#82531e", dark: "#d68b37" },
    danger: { light: "#a92724", dark: "#f27165" },
    info: { light: "#1e5cb2", dark: "#689ff1" },
    // Status marks (dots, squares, status icons, progress, the done tick): marks need 3:1, not
    // 4.5:1, so each takes the most chroma its hue allows (in sRGB) at one lightness per theme,
    // the highest that keeps every hue at 3:1 on the darkest surface (STATUS_SCALE.mark). Hues as
    // the text's. The tints behind status text are mixed from these.
    mark: {
      success: { light: "#039242", dark: "#06d463" },
      warning: { light: "#ad6702", dark: "#f99605" },
      danger: { light: "#e4031a", dark: "#ff8b7f" },
      info: { light: "#0272f4", dark: "#7fb3ff" },
    },
  },
  space: {
    1: "4px",
    2: "8px",
    3: "12px",
    4: "16px",
    5: "20px",
    6: "24px",
    8: "32px",
    10: "40px",
    12: "48px",
  },
  // xs: checks only (the checkbox's box; a radio is a circle), nowhere else (tokens.test.ts).
  // sm: rows (sidebar and Settings rows, workspace and chat rows, list rows, menu and command
  // items, selected or hovered), fields (input, textarea, input group, search and filter fields)
  // and small parts (kbd, small marks, tooltips). md: the segmented track. lg: cards,
  // menus, popovers, toasts, hover cards. xl: dialogs, sheets, the phone drawer, the composer. pill: buttons, toggles (the segmented thumb, switches) and
  // labels (chips, counts, status pills). Rows are never pills. No other values.
  radius: { xs: "4px", sm: "8px", md: "12px", lg: "16px", xl: "24px", pill: "999px" },
  font: {
    sans: '"Geist Variable", ui-sans-serif, system-ui, -apple-system, sans-serif',
    mono: '"Geist Mono Variable", ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
    // Even sizes only. 12: meta, counts, timestamps, captions. 14: UI text, buttons, inputs, the
    // sidebar and chat. 16: page and dialog titles. 20 and 24: page and empty-state headings.
    // Line heights sit on the 4px grid.
    size: { 12: "12px", 14: "14px", 16: "16px", 20: "20px", 24: "24px" },
    weight: { regular: 400, medium: 500, semibold: 600 },
    leading: { 12: "16px", 14: "20px", 16: "24px", 20: "28px", 24: "32px" },
    // A hair tighter for UI text; mono keeps its own spacing.
    tracking: { ui: "-0.005em", mono: "0em" },
  },
  motion: {
    // Four lengths, each with a shorter one for leaving (-out), and three curves. What each is for,
    // and the rules for using them: docs/design-system/motion.md. Under reduced motion what changes
    // size or place does it at once, and fades stay at fast (styles.css).
    duration: {
      // Hover, press, colour.
      fast: "100ms",
      "fast-out": "70ms",
      // Menus, tooltips, a change of icon.
      quick: "150ms",
      "quick-out": "100ms",
      // Anything that changes size or place: folds, cards arriving, what lands above the composer.
      base: "200ms",
      "base-out": "140ms",
      // Dialogs, side panels, sidebars, a pane splitting or closing, page-level changes.
      slow: "240ms",
      "slow-out": "160ms",
    },
    easing: {
      // Size and place, either way.
      move: "cubic-bezier(0.4, 0, 0.2, 1)",
      // Appearing.
      out: "cubic-bezier(0, 0, 0.2, 1)",
      // Leaving.
      in: "cubic-bezier(0.4, 0, 1, 1)",
    },
  },
  // edge-1 to edge-4: the Edge fade's progressive blur, one step per layer, stronger toward the edge.
  blur: {
    none: "0px",
    glass: "32px",
    "edge-1": "1px",
    "edge-2": "2px",
    "edge-3": "4px",
    "edge-4": "8px",
  },
  // The lift in colour and light that glass gives what shows through it.
  saturate: { glass: "180%" },
  brightness: { "glass-light": "106%", "glass-dark": "112%" },
  // edge-1 to edge-7: the Edge fade's curve, how much of the content shows at each eighth of the way
  // in from the edge (nothing at the edge, all of it at the zone's start). It is flat at both ends,
  // so no line shows where the zone starts, and low in between, so something dark (the selected row
  // in light) dissolves and never reads as a bar.
  opacity: {
    4: "4%",
    6: "6%",
    10: "10%",
    12: "12%",
    16: "16%",
    40: "40%",
    50: "50%",
    "edge-1": "1%",
    "edge-2": "4%",
    "edge-3": "13%",
    "edge-4": "29%",
    "edge-5": "49%",
    "edge-6": "72%",
    "edge-7": "92%",
  },
  z: {
    base: 0,
    raised: 10,
    sticky: 20,
    dock: 30,
    overlay: 40,
    modal: 50,
    popover: 60,
    toast: 70,
    tooltip: 80,
  },
  // One elevation for floating layers: a tight layer and a wide one, both faint, no hard edge. Dark
  // takes more black for the same lift: on near-black a few percent is nothing at all.
  shadow: {
    none: "0 0 #0000",
    "floating-light": "0 1px 2px rgb(0 0 0 / 0.04), 0 12px 32px rgb(0 0 0 / 0.06)",
    "floating-dark": "0 1px 2px rgb(0 0 0 / 0.24), 0 12px 32px rgb(0 0 0 / 0.32)",
  },
  // Density: menu items 32, tabs 28, nav and sidebar rows 36, list rows with an avatar 52
  // (the avatar 36), and 44 under a coarse pointer.
  // Buttons and fields: control-sm 24 (12 text, inline and toolbar), control 28 (14 text, the
  // default), control-lg 32 (14 text, page actions), control-xl 40 (16 text, empty states and
  // onboarding). Icon-only buttons are squares of the same heights, their icon 14 in sm, 16 in md
  // and lg, 20 in xl. Icons come in four sizes: 12, 14, 16 and 20, and 32 for empty states only.
  size: {
    touch: "44px",
    "control-sm": "24px",
    control: "28px",
    "control-lg": "32px",
    "control-xl": "40px",
    "icon-xs": "12px",
    "icon-sm": "14px",
    "icon-md": "16px",
    "icon-lg": "20px",
    // Empty states only: the one large icon above an empty page's heading.
    "icon-empty": "32px",
    "menu-item": "32px",
    tab: "28px",
    row: "36px",
    avatar: "36px",
    "row-avatar": "52px",
    // The Edge fade's two lengths: small for lists, menus, popovers and the sidebars, large for
    // conversations (under the Agent header and the page band, and above the composer).
    "edge-fade-small": "32px",
    "edge-fade-large": "48px",
  },
} as const satisfies Tree;

/**
 * Layout: the page frame every screen shares. Literal values or `{primitive}` references, the same
 * in light and dark. The sidebar and gutter narrow under `LAYOUT_COMPACT_BELOW`.
 * - sidebar: the app and Settings sidebars' width; sidebar-compact under 720 wide.
 * - gutter: the space between the page's edge and its content; gutter-compact under 720 wide.
 * - header: the page header row; its title is the page title (16, see page-title-*).
 * - narrow: Settings pages, Schedules and Webhooks. reading: every conversation and its composer, and row lists
 *   (Pull requests, Artifacts). Full-width screens (the Tasks board and list) take the gutters only.
 *   Content is centred in the area left of any side panel.
 * - thread: a thread beside its channel, as a share of the content area. thread-min is also the least
 *   the channel keeps; thread-max keeps the channel at least as wide as its thread.
 * - Spacing roles on the 4px scale: control (inside a control), related (between related items),
 *   group (between groups, and a card's padding), section (between sections), empty (above a
 *   page-level empty state).
 * - board-column, board-gap: the Tasks board's narrowest column (columns share the full width
 *   above it) and the gap between columns.
 */
export const layout = {
  sidebar: "256px",
  "sidebar-compact": "216px",
  gutter: "{space.6}",
  "gutter-compact": "{space.4}",
  header: "48px",
  narrow: "640px",
  reading: "768px",
  thread: "40%",
  "thread-min": "360px",
  "thread-max": "50%",
  "space-control": "{space.1}",
  "space-related": "{space.2}",
  "space-group": "{space.4}",
  "space-section": "{space.8}",
  "space-empty": "{space.12}",
  "board-column": "160px",
  "board-gap": "{space.4}",
} as const;

/** Under this window width the sidebar and page gutters use their compact sizes. */
export const LAYOUT_COMPACT_BELOW = 720;

export type LayoutToken = keyof typeof layout;

/** Every layout token with its references resolved. */
export function resolveLayout(): Record<LayoutToken, string> {
  const out = {} as Record<LayoutToken, string>;
  for (const [name, value] of Object.entries(layout) as [LayoutToken, string][])
    out[name] = value.replace(REF, (_, path: string) => lookup(path));
  return out;
}

/** A semantic token: one value for light and one for dark. */
interface Pair {
  light: Value;
  dark: Value;
}
const both = (value: Value): Pair => ({ light: value, dark: value });
const mix = (token: string, amount: string) =>
  `color-mix(in srgb, var(--ds-${token}) ${amount}, transparent)`;
/** A status tint: its mark colour at TINT's share over whatever is under it. */
const TINT = { light: "10%", dark: "14%" };
const tint = (status: string): Pair => ({
  light: mix(`status-${status}-mark`, TINT.light),
  dark: mix(`status-${status}-mark`, TINT.dark),
});

/**
 * The OKLCH scale of the status colours and their tints: one lightness per theme, and for each hue
 * a share of the most chroma that hue allows at that lightness (in sRGB), so every colour looks
 * equally vivid and none muddy. tokens.test.ts checks every hex against this.
 */
export const STATUS_SCALE = {
  hue: { danger: 27, warning: 65, success: 150, info: 258 },
  text: { light: 0.485, dark: 0.7, share: [0.8, 0.9] },
  // Marks: as light as 3:1 on the light canvas allows (0.578, under the 0.62 aimed for), 0.76 in
  // dark, and all the chroma the gamut gives.
  mark: { light: 0.578, dark: 0.76, share: [0.98, 1] },
} as const;

/** The glass's rim: white at the top left corner, at the two corners beside it, and at the far one. */
const rim = (glint: string, side: string, far: string) =>
  `linear-gradient(
    to bottom right,
    rgb(255 255 255 / ${glint}),
    rgb(255 255 255 / ${side}),
    rgb(255 255 255 / ${far})
  )`;

export const semantic = {
  // Surfaces, from the window's canvas up.
  canvas: { light: "{color.light.150}", dark: "{color.dark.950}" },
  surface: { light: "{color.light.50}", dark: "{color.dark.900}" },
  "surface-raised": { light: "{color.light.0}", dark: "{color.dark.800}" },
  "surface-sunken": { light: "{color.light.100}", dark: "{color.dark.950}" },
  // A control that cannot be used: neutral grey with text-disabled on it, never a faded brand.
  "surface-disabled": { light: "{color.light.100}", dark: "{color.dark.700}" },
  // The raised white and grey (glass-solid) let through: lighter than every surface it floats over.
  // Translucent enough to read as glass, opaque enough that tertiary text keeps 4.5:1 over busy
  // content (contrast.ts measures it over the surface with 25% of the text colour on it).
  glass: { light: "rgb(255 255 255 / 0.48)", dark: "rgb(38 38 38 / 0.64)" },
  "glass-solid": { light: "{color.light.0}", dark: "{color.dark.750}" },
  // The glass's lit rim: one hairline, a device pixel wide on a sharp screen (half a CSS pixel, which
  // a 1x screen draws as one), drawn once on the border. Light falls from the top left: a glint on
  // that corner, fading along both sides to a faint line at the far one.
  "glass-rim": { light: rim("0.7", "0.35", "0.25"), dark: rim("0.22", "0.08", "0.05") },
  // On a 1x screen that hairline is a whole pixel, twice as wide: half the light, so it reads as thin.
  "glass-rim-1x": { light: rim("0.35", "0.175", "0.125"), dark: rim("0.11", "0.04", "0.025") },
  "glass-rim-width": both("0.5px"),
  // Its depth: a soft shade inside its foot.
  "glass-shade": {
    light: "inset 0 -10px 12px -10px rgb(0 0 0 / 0.05)",
    dark: "inset 0 -10px 12px -10px rgb(0 0 0 / 0.2)",
  },
  // A dialog is solid and its contents run to its edges, so it has one quiet line along its top.
  "floating-edge": {
    light: "inset 0 1px 0 rgb(255 255 255 / 0.08)",
    dark: "inset 0 1px 0 rgb(255 255 255 / 0.06)",
  },
  "glass-blur": both("{blur.glass}"),
  "glass-saturate": both("{saturate.glass}"),
  "glass-brighten": { light: "{brightness.glass-light}", dark: "{brightness.glass-dark}" },
  // Text.
  // Text is one ink (white in dark) at three strengths: primary 90%, secondary 55% (raised to 62%
  // in light, where 55% falls short of 4.5:1 on every surface), disabled 40%. Tertiary is kept as
  // a name for secondary. Fills and lines mix from the same ink.
  "text-ink": { light: "{color.ink}", dark: "{color.white}" },
  "text-primary": both(mix("text-ink", "90%")),
  "text-secondary": { light: mix("text-ink", "62%"), dark: mix("text-ink", "55%") },
  "text-tertiary": { light: mix("text-ink", "62%"), dark: mix("text-ink", "55%") },
  "text-disabled": both(mix("text-ink", "40%")),
  link: { light: "{color.ink}", dark: "{color.dark.100}" },
  // The primary action: ink with white text in light, white with ink text in dark; hover and
  // pressed one shade off. At most one primary action per screen, popup or dialog; actions on
  // rows and cards, Needs-you answers included, are secondary. Never yellow.
  action: { light: "{color.ink}", dark: "{color.dark.100}" },
  "action-hover": { light: "{color.dark.700}", dark: "{color.white}" },
  "action-pressed": { light: "{color.black}", dark: "{color.dark.200}" },
  "text-on-action": { light: "{color.white}", dark: "{color.ink}" },
  // Attention: one colour, the Supervisor bot's, yellow by default (team/supervisor-attention.ts
  // sets another at run time). It means "this needs you", nothing else: the Needs-you count and
  // label, needs-you marks, next steps and notices; always a fill with text or an icon on it. Never
  // any other button, a link, focus ring or selection. A small mark (a dot or square) on a light
  // surface has ink in it, to reach 3:1; on dark it is the colour itself.
  attention: both("{color.yellow.500}"),
  "text-on-attention": both("{color.ink}"),
  "attention-mark": { light: "{color.yellow.mark}", dark: "{color.yellow.500}" },
  // Selection, one for every selected row (the app sidebar, the Settings sidebar): an ink fill
  // with white text in light; in dark an overlay, white at 10% (as fill-active, the selected tab),
  // so it is a step above whatever the sidebar shows: solid here, the see-through material on the
  // Mac. A step above the row's hover fill too (1.2:1), with text and icon at full white. A row's
  // quieter text (counts, times, a parent name) is 70% of the same white. Never yellow.
  selected: { light: "{color.ink}", dark: mix("text-ink", "10%") },
  "on-selected": { light: "{color.white}", dark: "{color.white}" },
  "on-selected-muted": both(mix("on-selected", "70%")),
  "needs-you": both("{color.yellow.500}"),
  "on-needs-you": both("{color.ink}"),
  "focus-ring": { light: "{color.ink}", dark: "{color.dark.100}" },
  // Fills of the text colour, for controls and hover.
  "fill-control": both(mix("text-ink", "6%")),
  "fill-hover": both(mix("text-ink", "6%")),
  "fill-active": both(mix("text-ink", "10%")),
  // Lines: none by default. Where a line stays it is 1px and faint: border-default (8% of the
  // ink) for the kept lines (the files sidebar's edge, menu dividers, table cells, the
  // composer's edge) and a field's edge at rest, border-subtle (4%) for the line between split panes.
  divider: both("transparent"),
  "border-default": both(mix("text-ink", "8%")),
  "border-subtle": both(mix("text-ink", "4%")),
  "border-control": both(mix("text-ink", "8%")),
  // One step up from border-default: a field's edge under the pointer.
  "border-hover": both(mix("text-ink", "16%")),
  // The outline of a check or radio: at least 3:1 against every surface it sits on. A mix of the
  // text colour, so colour themes keep it in step. Fields are marked by their fill instead
  // (fill-control, a step above any surface) and reach 3:1 only at the focus edge.
  "border-field": { light: mix("text-ink", "50%"), dark: mix("text-ink", "45%") },
  // Status: a readable foreground and a faint tint behind it.
  "status-success": { light: "{color.success.light}", dark: "{color.success.dark}" },
  "status-warning": { light: "{color.warning.light}", dark: "{color.warning.dark}" },
  "status-danger": { light: "{color.danger.light}", dark: "{color.danger.dark}" },
  "status-info": { light: "{color.info.light}", dark: "{color.info.dark}" },
  // Marks: dots, squares, status icons, progress, check marks and the done tick (3:1). Text keeps
  // the status colours above (4.5:1).
  "status-success-mark": { light: "{color.mark.success.light}", dark: "{color.mark.success.dark}" },
  "status-warning-mark": { light: "{color.mark.warning.light}", dark: "{color.mark.warning.dark}" },
  "status-danger-mark": { light: "{color.mark.danger.light}", dark: "{color.mark.danger.dark}" },
  "status-info-mark": { light: "{color.mark.info.light}", dark: "{color.mark.info.dark}" },
  // Tints behind status text, from the mark colour.
  "status-success-bg": tint("success"),
  "status-warning-bg": tint("warning"),
  "status-danger-bg": tint("danger"),
  "status-info-bg": tint("info"),
  "status-neutral": { light: "{color.light.600}", dark: "{color.dark.400}" },
  // Overlays and edges.
  scrim: { light: "rgb(0 0 0 / 0.16)", dark: "rgb(0 0 0 / 0.5)" },
  // Menus, popovers, toasts, the composer and dialogs. Cards and rows have no shadow.
  "shadow-floating": { light: "{shadow.floating-light}", dark: "{shadow.floating-dark}" },
  selection: { light: "{color.lilac.500}", dark: "{color.dark.600}" },
} as const satisfies Record<string, Pair>;

/**
 * The page as the glass's blur shows it: every channel lifted in colour and light as the filter does
 * (the saturate matrix of Filter Effects, then the brightness), from whatever surface the theme has.
 */
const throughGlass = (mode: "light" | "dark") => {
  const colour = parseFloat(primitive.saturate.glass) / 100;
  const light = parseFloat(primitive.brightness[`glass-${mode}`]) / 100;
  const share = [0.213, 0.715, 0.072];
  const channel = (own: number) => {
    const parts = share.map((of, i) =>
      (light * (of * (1 - colour) + (i === own ? colour : 0))).toFixed(4),
    );
    return `calc(r * ${parts[0]} + g * ${parts[1]} + b * ${parts[2]})`;
  };
  // Broken as Prettier breaks it, so tokens.css stays format-clean.
  return `color(
    from var(--ds-surface) srgb ${channel(0)}
      ${channel(1)} ${channel(2)}
  )`;
};
/** The glass over the page as one solid colour. */
const glassOnSurface = (mode: "light" | "dark") => {
  const [, tint, share] = /^rgb\((.+) \/ (.+)\)$/.exec(semantic.glass[mode]) ?? [];
  return `color-mix(in srgb, rgb(${tint}) ${Number(share) * 100}%, var(--ds-glass-page))`;
};

export const component = {
  // What glass looks like over the plain page, as a solid colour, at rest and under the pointer: for
  // something solid on glass that must read as the glass itself (the ring between the Bots rail's
  // faces). Worked out from the glass's own tokens, so it follows them and the theme.
  "glass-page": { light: throughGlass("light"), dark: throughGlass("dark") },
  "glass-on-surface": { light: glassOnSurface("light"), dark: glassOnSurface("dark") },
  "glass-on-surface-hover": both("color-mix(in srgb, var(--ds-text-ink) 6%, var(--ds-glass-page))"),
  // Page and dialog titles: 16 on a 24px line, medium weight. Empty-state headings stay 20.
  "page-title-size": both("{font.size.16}"),
  "page-title-leading": both("{font.leading.16}"),
  "page-title-weight": both("{font.weight.medium}"),
  // The composer, a soft hero: the raised tone, one faint 1px edge, no shadow and no focus
  // treatment (the caret shows focus). Exempt from the field outline's 3:1: the raised surface
  // already sets it apart from the page.
  "composer-bg": both("var(--ds-surface-raised)"),
  "composer-edge": both("0 0 0 1px var(--ds-border-default)"),
  "composer-radius": both("{radius.xl}"),
  // Measured to what is seen: the text's capitals and first letter, the first tool's glyph and the
  // send button's circle (styles.css: ds-composer-pad takes off what is around them).
  "composer-padding": both("{space.4}"),
  // The text area when empty: two 20px lines and 8, which makes the whole composer 99 tall.
  "composer-text-height": both("{space.12}"),
  // Every button is a pill. The square corner preference still squares them (styles.css).
  "button-radius": both("{radius.pill}"),
  "sidebar-row-height": both("{size.row}"),
  "sidebar-row-radius": both("{radius.sm}"),
  "sidebar-row-text": both("color-mix(in srgb, var(--ds-text-primary) 85%, var(--ds-canvas))"),
  // A hovered row: the faint hover fill in light, a fainter 4% in dark, so the quiet dark
  // selection stays a step above it.
  "sidebar-row-hover": { light: mix("text-ink", "6%"), dark: mix("text-ink", "4%") },
  // The selected row: the selection fill and its white text (see `selected`).
  "sidebar-row-selected": both("var(--ds-selected)"),
  "sidebar-row-selected-text": both("var(--ds-on-selected)"),
  "sidebar-row-selected-muted": both("var(--ds-on-selected-muted)"),
  // The selected tab, over the same window as the sidebar: in dark its fill (fill-active) and its
  // text are the selected row's; in light it stays a light grey with the page's own text.
  "tab-selected-text": { light: "var(--ds-text-primary)", dark: "var(--ds-text-ink)" },
  "tab-selected-muted": { light: "var(--ds-text-secondary)", dark: mix("text-ink", "70%") },
  "segmented-track": both(mix("text-ink", "6%")),
  "segmented-thumb": both("var(--ds-action)"),
  "segmented-thumb-ink": both("var(--ds-text-on-action)"),
  "segmented-thumb-disabled": both("var(--ds-surface-disabled)"),
  "segmented-thumb-ink-disabled": both("var(--ds-text-disabled)"),
  // Your message to a bot, in the bot's colour: its palette colour at this share over the surface,
  // with ink or white text, whichever reaches 4.5:1 (components/ui/own-message.tsx).
  "own-bubble-tint": { light: "28%", dark: "34%" },
  // A one-line own message is a pill; square corners square it, as they square buttons.
  "own-bubble-radius": both("{radius.pill}"),
  "toast-radius": both("{radius.lg}"),
} as const satisfies Record<string, Pair>;

export type SemanticToken = keyof typeof semantic;
export type ComponentToken = keyof typeof component;

const kebab = (path: string[]) => path.join("-");

/** Every primitive as `[css name, value]`. */
export function primitiveEntries(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (node: Tree, path: string[]) => {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === "object") walk(value, [...path, key]);
      else out.push([`--ds-${kebab([...path, key])}`, String(value)]);
    }
  };
  walk(primitive as unknown as Tree, []);
  return out;
}

const REF = /\{([^}]+)\}/g;

/** A semantic or component value with its references as CSS variables. */
export function cssValue(value: Value): string {
  return String(value).replace(REF, (_, path: string) => `var(--ds-${path.replaceAll(".", "-")})`);
}

function lookup(path: string): string {
  let node: unknown = primitive;
  for (const key of path.split(".")) node = (node as Record<string, unknown>)[key];
  if (node === undefined || typeof node === "object") throw new Error(`Unknown token {${path}}`);
  return String(node);
}

/** The literal value of every semantic token in one mode, references followed. */
export function resolveSemantic(mode: "light" | "dark"): Record<SemanticToken, string> {
  const out = {} as Record<SemanticToken, string>;
  for (const [name, pair] of Object.entries(semantic) as [SemanticToken, Pair][])
    out[name] = String(pair[mode]).replace(REF, (_, path: string) => lookup(path));
  return out;
}

/** Tokens as CSS variable references, for code: `style={{ color: ds["text-secondary"] }}`. */
/** Every component token with its references resolved, for one mode. */
export function resolveComponent(mode: "light" | "dark"): Record<ComponentToken, string> {
  const out = {} as Record<ComponentToken, string>;
  for (const [name, pair] of Object.entries(component) as [ComponentToken, Pair][])
    out[name] = String(pair[mode]).replace(REF, (_, path: string) => lookup(path));
  return out;
}

export const ds = Object.fromEntries(
  [...Object.keys(semantic), ...Object.keys(component)].map((name) => [name, `var(--ds-${name})`]),
) as Record<SemanticToken | ComponentToken, string>;

/** One declaration, wrapped the way Prettier wraps a long one, so the file stays format-clean. */
const declaration = (name: string, value: string) =>
  `  ${name}: ${value};`.length > 100 && !value.includes("\n")
    ? `  ${name}:\n    ${value};`
    : `  ${name}: ${value};`;

/**
 * Numeric Tailwind spacing must agree with the ds-* aliases at any root font size.
 * Scope the mapping to whitespace. The global --spacing also sets widths, heights,
 * icon sizes and positioning, which do not follow the page spacing scale.
 */
function spacingUtilities() {
  const steps = [0.5, 1.5, 2.5, 3.5, ...Array.from({ length: 20 }, (_, i) => i + 1)];
  return ["padding", "margin", "gap", "space", "scroll-padding", "scroll-margin"].flatMap(
    (property) =>
      steps.map((step) => {
        // Tailwind stores fractional names like gap-1.5 as --gap-1_5.
        const key = String(step).replace(".", "_");
        const value =
          step in primitive.space ? `var(--ds-space-${step})` : `calc(var(--ds-space-1) * ${step})`;
        return declaration(`--${property}-${key}`, value);
      }),
  );
}

/** The generated stylesheet; `tokens.css` must equal this (tokens.test.ts). */
export function tokensCss(): string {
  const lines = [
    "/*",
    " * GENERATED from tokens.ts by `pnpm --filter @concors/desktop tokens`. Do not edit by hand:",
    " * change tokens.ts and regenerate; tokens.test.ts fails if this file is out of date.",
    " */",
    "",
    "/* Primitive tokens. */",
    ":root {",
    ...primitiveEntries().map(([name, value]) => declaration(name, value)),
    "}",
    "",
    "/* Tailwind numeric spacing aliases. Keep dimensions independent. */",
    "@theme inline {",
    ...spacingUtilities(),
    "}",
    "",
    "/* Layout tokens; the sidebar and gutters narrow on a narrow window. */",
    ":root {",
    ...Object.entries(layout).map(([name, value]) =>
      declaration(`--ds-layout-${name}`, cssValue(value)),
    ),
    "}",
    `@media (width < ${LAYOUT_COMPACT_BELOW}px) {`,
    "  :root {",
    "    --ds-layout-sidebar: var(--ds-layout-sidebar-compact);",
    "    --ds-layout-gutter: var(--ds-layout-gutter-compact);",
    "  }",
    "}",
    "",
  ];
  for (const mode of ["light", "dark"] as const) {
    lines.push(
      mode === "light" ? "/* Semantic and component tokens, light. */" : "/* … and dark. */",
      mode === "light" ? ":root {" : ".dark {",
    );
    for (const [name, pair] of Object.entries({ ...semantic, ...component }) as [string, Pair][])
      lines.push(declaration(`--ds-${name}`, cssValue(pair[mode])));
    lines.push("}", "");
  }
  return lines.join("\n");
}
