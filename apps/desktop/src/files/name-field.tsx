import { useContext, useEffect, useId, useRef, useState } from "react";
import { Check, Folder, X } from "lucide-react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { FileTypeIcon } from "./file-type-icon";

/** The row where a new entry, or a new name for one, is typed: in the tree, where it will be. */
export function NameField({
  kind,
  label,
  initial = "",
  indent,
  check,
  onSubmit,
  onCancel,
}: {
  kind: "file" | "directory";
  label: string;
  initial?: string;
  indent: number;
  /** Answers while typing: an error stops it, a hint says what else will happen. */
  check(value: string): { error?: string; hint?: string };
  /** Rejects with a message to show. */
  onSubmit(value: string): Promise<void>;
  onCancel(): void;
}) {
  const compact = useContext(CompactLayoutContext);
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const active = useRef(true);
  const id = useId();
  useEffect(() => {
    active.current = true;
    const field = input.current;
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "nearest" });
    // The name without its ending, so typing keeps the file's type.
    const dot = initial.lastIndexOf(".");
    field?.setSelectionRange(0, kind === "file" && dot > 0 ? dot : initial.length);
    return () => {
      active.current = false;
    };
  }, [initial, kind]);
  const checked = check(value);
  const error = failure ?? checked.error;
  const note = error ?? checked.hint;
  const submit = async () => {
    if (busy || error || !value.trim()) return;
    setBusy(true);
    try {
      await onSubmit(value.trim());
    } catch (cause) {
      if (!active.current) return;
      setFailure(cause instanceof Error ? cause.message : "Could not save this name.");
      requestAnimationFrame(() => input.current?.focus());
    } finally {
      if (active.current) setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDown={(event) => {
        // The tree's own keys would move the selection while a name is typed.
        event.stopPropagation();
        if (event.key === "Escape" && !busy) {
          event.preventDefault();
          onCancel();
        }
      }}
      // The menu and drags belong to rows; this one keeps the field's own.
      onContextMenu={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      style={{ paddingLeft: indent }}
      className="pr-2"
    >
      <div className="flex min-h-[30px] items-center gap-1.5">
        <span className="w-3 shrink-0" />
        {kind === "file" ? (
          <FileTypeIcon path={value.trim() || "file"} />
        ) : (
          <Folder aria-hidden className="size-[20px] shrink-0 text-muted-foreground" />
        )}
        <input
          ref={input}
          aria-label={label}
          value={value}
          readOnly={busy}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          aria-invalid={!!error}
          aria-describedby={note ? id : undefined}
          onChange={(event) => {
            setValue(event.target.value);
            setFailure(null);
          }}
          onBlur={() => {
            // Clicking away from an empty or untouched name means never mind. A typed one stays.
            if (!busy && !compact && (!value.trim() || value === initial)) onCancel();
          }}
          className="h-[26px] w-full min-w-0 rounded-sm border border-ring bg-transparent px-1.5 text-ui text-foreground outline-none aria-invalid:border-destructive"
        />
        {compact && (
          // A phone's keyboard has no Escape, and may be put away before the name is done.
          <>
            <button
              type="submit"
              aria-label={initial ? "Rename" : "Create"}
              disabled={busy || !!error || !value.trim()}
              className="flex w-[44px] shrink-0 items-center justify-center disabled:opacity-40"
            >
              <Check className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Cancel"
              disabled={busy}
              onClick={onCancel}
              className="flex w-[44px] shrink-0 items-center justify-center"
            >
              <X className="size-4" />
            </button>
          </>
        )}
      </div>
      {note && (
        <p
          id={id}
          role={error ? "alert" : undefined}
          className={`pb-1.5 pl-[44px] text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}
        >
          {note}
        </p>
      )}
    </form>
  );
}
