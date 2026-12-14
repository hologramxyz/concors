/**
 * A field's look, shared by inputs, native selects and the input group: a faint fill of the text
 * colour inside an outline that reaches 3:1 on any surface. Every edge is 1px: a click steps it up a
 * shade; keyboard focus (Tab) makes it full ink (white in dark); an invalid field keeps its 1px
 * danger edge, focused or not. Fields sit on the button scale (design-system/tokens.ts:
 * size.control-*): md 28, the default, and lg 32; the one large field is xl 40 with the 16px text.
 */
export const fieldClass =
  "h-(--ds-size-control) min-w-0 rounded-ds-sm border border-border-field bg-fill-control px-(--ds-space-2) text-[length:var(--ds-font-size-14)] text-fg-primary transition-[background-color,box-shadow] duration-(--ds-motion-duration-hover) outline-none placeholder:text-fg-tertiary hover:bg-fill-active focus:border-border-field-focus disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-status-danger aria-invalid:focus:border-status-danger data-[keyboard-focus]:border-focus aria-invalid:data-[keyboard-focus]:border-status-danger";

export const fieldSize = {
  md: "",
  lg: "h-(--ds-size-control-lg)",
  xl: "h-(--ds-size-control-xl) px-(--ds-space-3) md:text-[length:var(--ds-font-size-16)]",
} as const;

export type FieldSize = keyof typeof fieldSize;
