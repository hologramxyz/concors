import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { TeamView } from "@concors/api-client";
import { cn } from "cn";
import { BotAvatar, PersonAvatar } from "./avatars";

export interface MentionCandidate {
  kind: "bot" | "person";
  id: string;
  name: string;
  handle: string;
  detail: string;
  image?: string | null | undefined;
  appearance?: Record<string, unknown> | null;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * Who can be mentioned: teammates by first name, and bots by name, or `bot:name` where a
 * teammate's first name is the same (the form `MentionText` recognises).
 */
export function mentionCandidates(
  members: TeamView["members"],
  bots: TeamView["bots"],
  user: string | null,
): MentionCandidate[] {
  return [
    ...members
      .filter((m) => m.id !== user)
      .map((m) => ({
        kind: "person" as const,
        id: m.id,
        name: m.name,
        handle: firstName(m.name).toLowerCase(),
        detail: "Teammate",
        image: m.image,
      })),
    ...bots.map((b) => ({
      kind: "bot" as const,
      id: b.id,
      name: b.name,
      handle: members.some((m) => firstName(m.name).toLowerCase() === b.name)
        ? "bot:" + b.name
        : b.name,
      detail: b.role || b.instructions,
      appearance: b.appearance,
    })),
  ];
}

/**
 * `@` autocomplete for a text field: typing `@` and a few letters lists who matches, and the arrow
 * keys, Enter or Tab and Escape pick or dismiss as in a chat. The caller wires `onChange`,
 * `onSelect`/`onClick` (`sync`) and `onKeyDown` (`keyDown`, which says whether it used the key),
 * and draws `menu` inside a positioned parent, above the field.
 */
export function useMentions({
  draft,
  onDraft,
  input,
  candidates,
}: {
  draft: string;
  onDraft: (text: string) => void;
  input: RefObject<HTMLTextAreaElement | null>;
  candidates: readonly MentionCandidate[];
}) {
  const [caret, setCaret] = useState(0);
  const pendingCaret = useRef<{ text: string; position: number } | null>(null);
  // A frame callback can run after the next keystrokes and move them into the middle of a word.
  // Restore the caret as soon as React commits the inserted mention or emoji.
  useLayoutEffect(() => {
    const selection = pendingCaret.current;
    pendingCaret.current = null;
    if (selection?.text !== draft) return;
    input.current?.focus();
    input.current?.setSelectionRange(selection.position, selection.position);
  });
  const insertAt = (next: string, position: number) => {
    pendingCaret.current = { text: next, position };
    setCaret(position);
    onDraft(next);
  };
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);

  const match = /(^|\s)@([\w:-]*)$/.exec(draft.slice(0, caret));
  const query = match && dismissed !== draft ? (match[2] ?? "").toLowerCase() : null;
  const options =
    query === null
      ? []
      : candidates
          .filter(
            (c) => c.name.toLowerCase().includes(query) || c.handle.toLowerCase().startsWith(query),
          )
          .slice(0, 8);
  const current = Math.min(active, options.length - 1);

  const choose = (c: MentionCandidate) => {
    const tag = c.kind === "bot" ? c.handle : firstName(c.name);
    const before = draft.slice(0, caret).replace(/@([\w:-]*)$/, "@" + tag + " ");
    const next = before + draft.slice(caret);
    insertAt(next, before.length);
    setDismissed(next);
  };

  /** After the field's value changes: where the caret is now decides what is being typed. */
  const changed = (position: number) => {
    setCaret(position);
    setActive(0);
  };
  const sync = () => setCaret(input.current?.selectionStart ?? draft.length);
  /** Starts a mention at the end of the text, as the composer's @ button does. */
  const start = () => {
    const next = draft + (draft && !draft.endsWith(" ") ? " @" : "@");
    insertAt(next, next.length);
    setDismissed(null);
  };

  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!options.length || e.nativeEvent.isComposing) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
      return true;
    }
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      const option = options[current];
      if (option) choose(option);
      return true;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setDismissed(draft);
      return true;
    }
    return false;
  };

  const menu = options.length > 0 && (
    <div
      role="listbox"
      aria-label="Mention"
      className="absolute bottom-full left-0 z-30 mb-ds-2 max-h-[min(40dvh,24rem)] w-80 max-w-full overflow-y-auto rounded-ds-lg ds-glass p-ds-1"
    >
      {options.map((c, i) => (
        <button
          key={c.kind + c.id}
          type="button"
          role="option"
          aria-selected={i === current}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => choose(c)}
          className={cn(
            "flex min-h-(--ds-size-menu-item) w-full items-center gap-ds-2 rounded-ds-sm px-ds-2 py-[6px] text-left text-sm leading-[20px]",
            i === current && "bg-accent",
          )}
        >
          {c.kind === "bot" ? (
            <BotAvatar name={c.name} appearance={c.appearance} size={20} />
          ) : (
            <PersonAvatar id={c.id} name={c.name} image={c.image} size={20} />
          )}
          <span className="min-w-0 truncate font-medium">
            {c.kind === "bot" ? "@" + c.handle : c.name}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs text-fg-secondary">{c.detail}</span>
        </button>
      ))}
    </div>
  );

  return { menu, keyDown, changed, sync, start, insertAt };
}
