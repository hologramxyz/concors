import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from "react";
import { CrossFade, RevealInline } from "@/components/ui/reveal";
import { cn } from "cn";
import { duration } from "@/lib/motion";
import { StopButton, type StopAction } from "./stop-button";

/**
 * What stands at the end of a composer's row, the same rule in every composer. While a turn runs
 * and there is nothing to send, Send turns into Stop in its own place, so nothing else in the row
 * moves. With a draft Send is back in its place, and Stop slides in beside it so the person can
 * still interrupt. With nothing running it is Send alone.
 *
 * `children` is what stands there otherwise, named by `id`: Send, or a phone's dictation.
 */
export function SendOrStop({
  running,
  empty,
  stop,
  id = "send",
  field,
  children,
}: {
  /** A turn runs, or waits for the person, and could be stopped. */
  running: boolean;
  /** Nothing to send: no text and no attachments. */
  empty: boolean;
  stop: StopAction;
  id?: string;
  /** Takes the keyboard when the button that held it is replaced; none on a phone. */
  field?: RefObject<HTMLElement | null> | undefined;
  children: ReactElement;
}) {
  const inPlace = running && empty;
  const shown = inPlace ? "stop" : id;
  const held = useRef(false);
  // The button that was pressed goes with its focus, which would fall out of the pane (Escape stops
  // the turn only from inside it). It goes to the field, never to the button that took its place: a
  // second Enter must not stop the reply it just asked for.
  useLayoutEffect(() => {
    if (!held.current) return;
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("[inert]")) return;
    held.current = false;
    field?.current?.focus();
  }, [shown, running, field]);
  return (
    <>
      <RevealInline show={running && !empty}>
        <StopButton place="beside" {...stop} />
      </RevealInline>
      <span
        className="inline-flex shrink-0"
        onFocus={() => (held.current = true)}
        onBlur={() => (held.current = false)}
      >
        <CrossFade id={shown}>
          {inPlace ? <FreshStop {...stop} /> : children}
        </CrossFade>
      </span>
    </>
  );
}

/**
 * Stop where Send just was. A second press of Send must not stop the reply it asked for, so presses
 * are ignored until the cross-fade has finished, and so is the second click of a double click
 * however slow the system lets that be.
 */
function FreshStop({ onStop, ...stop }: StopAction) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), duration("quick"));
    return () => clearTimeout(timer);
  }, []);
  return (
    <span
      data-stop-settling={settled ? undefined : ""}
      className={cn("inline-flex", !settled && "pointer-events-none")}
      onClickCapture={(event) => {
        if (!settled || event.detail > 1) event.stopPropagation();
      }}
    >
      <StopButton place="send" {...stop} onStop={onStop} />
    </span>
  );
}
