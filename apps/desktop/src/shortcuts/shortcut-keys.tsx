import { Fragment } from "react";
import { cn } from "cn";
import {
  ArrowBigUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronUp,
  Command,
  CornerDownLeft,
  Delete,
  Option,
  type LucideIcon,
} from "lucide-react";
import { Kbd } from "@/components/ui/kbd";
import { isMac, type CommandId } from "./bindings";
import type { ShortcutStroke } from "@concors/client-core";
import { parseShortcutText, strokeLabel, strokeSymbols } from "./keymap";
import { useMainBinding, useShortcutPreferences } from "./preferences-context";

/** The letter's size, which the modifiers take too: 12 in menus and tooltips, 14 in Settings. */
const SIZE = { sm: 12, md: 14 } as const;
const TEXT = { sm: "text-xs", md: "text-sm" } as const;

type Keys =
  | { strokes: readonly ShortcutStroke[]; mac: boolean; text?: never }
  /** A fixed shortcut, written as "Shift+Tab" or, for a Mac, as "⌥⌘C". */
  | { text: string; strokes?: never; mac?: never };

/**
 * The one way the app shows a shortcut: in menus, tooltips, the command palette and Settings. One
 * chip per stroke, so a sequence such as ⌃⇧P then → reads as two presses. Mac symbols on a Mac, drawn
 * as icons in the Mac's order (⌃ ⌥ ⇧ ⌘, then the key); "Ctrl+Shift+P" elsewhere.
 */
export function ShortcutKeys({
  size = "sm",
  plain = false,
  ...keys
}: Keys & {
  size?: keyof typeof SIZE;
  /** Within a sentence: the same keys in its colour, without a chip. */
  plain?: boolean;
}) {
  const strokes = keys.strokes
    ? keys.strokes.map((stroke) => (keys.mac ? strokeSymbols(stroke) : strokeLabel(stroke)))
    : textStrokes(keys.text);
  const symbols = keys.strokes ? keys.mac : isMac();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap",
        plain ? "gap-1 align-middle" : "gap-1.5",
        TEXT[size],
      )}
    >
      {strokes.map((stroke, index) => {
        const drawn = symbols ? <Symbols text={stroke} size={SIZE[size]} /> : stroke;
        return (
          <Fragment key={index}>
            {index > 0 && " then "}
            {plain ? (
              <span className="inline-flex items-center">{drawn}</span>
            ) : (
              <Kbd className={cn("shrink-0", size === "md" && "h-6 px-1.5 text-sm")}>{drawn}</Kbd>
            )}
          </Fragment>
        );
      })}
    </span>
  );
}

/** A fixed shortcut's strokes, as symbols on a Mac and as written elsewhere. */
function textStrokes(text: string): string[] {
  const parsed = isMac() ? parseShortcutText(text) : null;
  return parsed ? parsed.map(strokeSymbols) : [text];
}

/** A command's main shortcut. Nothing when the command has no binding here. */
export function BoundShortcutKeys({ id }: { id: CommandId }) {
  const { mac } = useShortcutPreferences();
  const binding = useMainBinding(id);
  return binding ? <ShortcutKeys strokes={binding.keys} mac={mac} /> : null;
}

/**
 * A menu row's shortcut, at the row's end. Hidden from screen readers so the row's name stays its
 * label.
 */
export function MenuShortcutKeys(props: { id: CommandId } | { text: string }) {
  return (
    <span aria-hidden="true" className="-my-1 ml-auto flex shrink-0 pl-4">
      {"id" in props ? <BoundShortcutKeys id={props.id} /> : <ShortcutKeys text={props.text} />}
    </span>
  );
}

// Each icon's box is the letter's size. The number is the blank space Lucide leaves each side of the
// shape, in its 24-unit grid, so the icons are spaced by their shapes rather than their boxes.
const KEY_ICONS: Record<string, [LucideIcon, string, number]> = {
  "⌃": [ChevronUp, "Control", 6],
  "⌥": [Option, "Option", 3],
  "⇧": [ArrowBigUp, "Shift", 4],
  "⌘": [Command, "Command", 3],
  "↩": [CornerDownLeft, "Return", 4],
  "⌫": [Delete, "Delete", 2],
  "←": [ArrowLeft, "Left arrow", 5],
  "→": [ArrowRight, "Right arrow", 5],
  "↑": [ArrowUp, "Up arrow", 5],
  "↓": [ArrowDown, "Down arrow", 5],
};
/** Every icon's line, at any size (styles.css). */
const KEY_STROKE = 1.5;
/** The blank space a letter of the chip's font leaves each side of its shape. */
const KEY_SIDE_BEARING = 1;

/**
 * Key symbols as icons rather than text: the font draws each symbol at its own size and height (⌃
 * small and high, ⇧ large), so as text they never line up with the letter beside them.
 */
function Symbols({ text, size }: { text: string; size: number }) {
  return (
    <span className="inline-flex items-center gap-0.5 leading-none">
      {/* Letters stay together, so a named key reads as F2 rather than F 2. */}
      {(text.match(/[^\p{Script=Latin}\d]|[\p{Script=Latin}\d]+/gu) ?? []).map((part, index) => {
        const icon = KEY_ICONS[part];
        if (!icon) return <span key={index}>{part}</span>;
        const [Icon, name, inset] = icon;
        // Trim the box to the shape plus a letter's side bearing, so the gaps match the letter's.
        const margin = KEY_SIDE_BEARING + KEY_STROKE / 2 - (inset * size) / 24;
        return (
          <Icon
            key={index}
            role="img"
            aria-label={name}
            size={size}
            style={{ width: size, height: size, marginInline: margin }}
          />
        );
      })}
    </span>
  );
}
