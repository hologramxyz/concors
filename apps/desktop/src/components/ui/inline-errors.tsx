import * as React from "react";
import { cn } from "cn";

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type Reported = { name: string; message: string; id: string } | null;

const InlineErrorContext = React.createContext<Reported>(null);
/** The fields that have a place for their message; any other keeps the browser's bubble. */
const PlacedContext = React.createContext<Set<string> | null>(null);

/** The browser's own wording, with the field's format hint on a second line as its bubble shows. */
function messageFor(control: Control) {
  const hint = control.validity.patternMismatch ? control.getAttribute("title") : null;
  return hint ? `${control.validationMessage}\n${hint}` : control.validationMessage;
}

/**
 * A form whose required and format checks show the system's inline error instead of the browser's
 * bubble: the same checks, the same wording, at the same moment (a submit with a field that fails
 * them). As the bubble does, it reports the first field that fails, focuses it and keeps the form
 * from submitting; typing in that field or resetting the form clears it. The message renders where that field's
 * InlineError sits, under the field, and the field takes the danger edge.
 */
function InlineErrorForm({ ref, onInputCapture, onReset, ...props }: React.ComponentProps<"form">) {
  const [error, setError] = React.useState<Reported>(null);
  const form = React.useRef<HTMLFormElement | null>(null);
  const marked = React.useRef<Control | null>(null);
  const [placed] = React.useState(() => new Set<string>());
  const base = React.useId();

  const clear = React.useCallback(() => {
    marked.current?.removeAttribute("aria-invalid");
    marked.current?.removeAttribute("aria-describedby");
    marked.current = null;
    setError(null);
  }, []);

  React.useEffect(() => {
    const element = form.current;
    if (!element) return;
    // `invalid` does not bubble, and React listens for it only on the field itself: catch it on
    // the way down instead.
    const onInvalid = (event: Event) => {
      const control = event.target as Control;
      // One submit fires `invalid` on every failing field; only the first is reported. Read from
      // the form each time: a flag would reset between the events of a real click.
      const first = Array.from(element.elements).find(
        (field) => (field as Control).willValidate && !(field as Control).validity.valid,
      );
      if (control !== first) {
        event.preventDefault();
        return;
      }
      // A field with no place for its message keeps the browser's bubble.
      if (!placed.has(control.name)) return;
      event.preventDefault();
      clear();
      const id = `${base}-${control.name}`;
      marked.current = control;
      control.setAttribute("aria-invalid", "true");
      control.setAttribute("aria-describedby", id);
      setError({ name: control.name, message: messageFor(control), id });
      control.focus();
    };
    element.addEventListener("invalid", onInvalid, true);
    return () => element.removeEventListener("invalid", onInvalid, true);
  }, [base, clear, placed]);

  return (
    <PlacedContext.Provider value={placed}>
      <InlineErrorContext.Provider value={error}>
        <form
          {...props}
          ref={(element) => {
            form.current = element;
            if (typeof ref === "function") ref(element);
            else if (ref) ref.current = element;
          }}
          onInputCapture={(event) => {
            onInputCapture?.(event);
            if (event.target === marked.current) clear();
          }}
          onReset={(event) => {
            clear();
            onReset?.(event);
          }}
        />
      </InlineErrorContext.Provider>
    </PlacedContext.Provider>
  );
}

/**
 * Where a field's message shows: 12px danger text under the field, only while it has one. Place it
 * beside the field's label, not inside: the message describes the field, it is not its name.
 */
function InlineError({ name, className }: { name: string; className?: string }) {
  const error = React.useContext(InlineErrorContext);
  const placed = React.useContext(PlacedContext);
  React.useLayoutEffect(() => {
    placed?.add(name);
    return () => void placed?.delete(name);
  }, [placed, name]);
  if (error?.name !== name) return null;
  return (
    <p id={error.id} className={cn("text-xs whitespace-pre-line text-status-danger", className)}>
      {error.message}
    </p>
  );
}

export { InlineErrorForm, InlineError };
