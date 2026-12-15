/**
 * A field's states, shared by inputs, textareas, native selects and the field-like boxes built
 * around a bare input. A field is marked by its fill: a quiet tint of the text colour one step
 * above whatever surface it sits on (fill-control), inside a faint 1px edge (border-default).
 * Every edge is 1px: the pointer steps it up one line token (border-hover); focus, by click, Tab
 * or the app, makes it full ink (white in dark), the one edge that reaches 3:1; an invalid field
 * keeps its danger edge, focused or not. Disabled is 40%. No ring and no glow.
 */
export const fieldEdge =
  "border border-border-default bg-fill-control transition-[background-color,border-color] duration-(--ds-motion-duration-hover) hover:not-focus:not-aria-invalid:border-border-hover focus:border-focus aria-invalid:border-status-danger aria-invalid:focus:border-status-danger disabled:cursor-not-allowed disabled:opacity-(--ds-opacity-40)";

/**
 * The same states for a box that holds a bare input (a search field with its icon): the box
 * takes the edge and follows the input's focus, validity and disabled state (not a button's).
 */
export const fieldBoxEdge =
  "border border-border-default bg-fill-control transition-[background-color,border-color] duration-(--ds-motion-duration-hover) hover:not-has-[input:focus,textarea:focus]:border-border-hover has-[input:focus,textarea:focus]:border-focus has-[[aria-invalid=true]]:border-status-danger! has-[input:disabled,textarea:disabled]:opacity-(--ds-opacity-40)";

/**
 * A field on the button scale (design-system/tokens.ts: size.control-*): md 28, the default, and
 * lg 32; the one large field is xl 40 with the 16px text. Radius 8, never a pill.
 */
export const fieldClass = `h-(--ds-size-control) min-w-0 rounded-ds-sm ${fieldEdge} px-(--ds-space-2) text-[length:var(--ds-font-size-14)] text-fg-primary outline-none placeholder:text-fg-tertiary disabled:pointer-events-none`;

export const fieldSize = {
  md: "",
  lg: "h-(--ds-size-control-lg)",
  xl: "h-(--ds-size-control-xl) px-(--ds-space-3) md:text-[length:var(--ds-font-size-16)]",
} as const;

export type FieldSize = keyof typeof fieldSize;
