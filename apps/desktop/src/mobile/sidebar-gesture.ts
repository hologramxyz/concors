import { useEffect, useRef, useState, type PointerEvent } from "react";
import { duration } from "@/lib/motion";

/** Cancels a claimed drag sends to the element it started on, which the gestures ignore. */
const handoffs = new WeakSet<Event>();

/** The finger's speed is read over this much of its way, in milliseconds. */
const SPEED_OVER = 80;

/**
 * The curve a swipe settles on once let go of: it starts at the finger's speed and ends as `out` does, so
 * the panel neither stops nor jumps under the finger. `speed` is in lengths of the settle per length
 * of its time; a finger already at rest still starts the panel moving at once.
 */
export function settleCurve(speed: number) {
  const start = Math.max(1, speed);
  // The first handle points along the starting speed, no further than the curve's top.
  const x = Math.min(0.2, 1 / start);
  return `cubic-bezier(${x.toFixed(3)}, ${(x * start).toFixed(3)}, 0.2, 1)`;
}

export function useSidebarGesture(
  open: boolean,
  onChange: (open: boolean) => void,
  width: number,
  {
    direction = 1,
    enabled = true,
    protectInputs = false,
    beside = false,
  }: {
    direction?: 1 | -1;
    enabled?: boolean;
    protectInputs?: boolean;
    /** Open, the panel stays beside the content instead of over it, so the content is still in use. */
    beside?: boolean;
  } = {},
) {
  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    start: number;
    moved: boolean;
    time: number;
    target: HTMLElement;
    /** Where the finger was lately, for its speed as it lets go. */
    trail: { x: number; time: number }[];
  } | null>(null);
  const [settle, setSettle] = useState<string>();
  // Only this swipe's own settle: opened from a button, the panel moves as everything does.
  useEffect(() => {
    if (!settle) return;
    const timer = setTimeout(() => setSettle(undefined), duration("slow"));
    return () => clearTimeout(timer);
  }, [settle]);
  const [offset, setOffset] = useState<number | null>(null);
  const suppressClickUntil = useRef(0);
  const finish = (event: PointerEvent, cancelled = false) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId || handoffs.has(event.nativeEvent)) return;
    if (!cancelled && current.moved) {
      suppressClickUntil.current = performance.now() + 400;
      const delta = (event.clientX - current.x) * direction;
      const travel = open ? -delta : delta;
      const velocity = travel / Math.max(1, performance.now() - current.time);
      const committed = travel > width * 0.25 || (travel > 40 && velocity > 0.5);
      onChange(committed ? !open : open);
      const at = Math.min(width, Math.max(0, current.start + delta));
      const end = committed !== open ? width : 0;
      const now = performance.now();
      const from = current.trail.find((point) => now - point.time <= SPEED_OVER);
      const speed = from
        ? ((event.clientX - from.x) * direction) / Math.max(1, now - from.time)
        : 0;
      const left = end - at;
      if (left) setSettle(settleCurve((speed / left) * duration("slow")));
    }
    gesture.current = null;
    setOffset(null);
  };
  return {
    offset: offset ?? (open ? width : 0),
    dragging: offset !== null,
    /** The curve of the swipe just let go of, until it has settled (--mobile-settle). */
    settle,
    handlers: {
      onPointerDown(event: PointerEvent) {
        // A new deliberate tap is not the synthetic click following the last drag.
        if (event.isPrimary) suppressClickUntil.current = 0;
        if (!enabled || event.pointerType === "mouse" || event.button !== 0) return;
        if (!event.isPrimary) {
          gesture.current = null;
          setOffset(null);
          return;
        }
        const target = event.target as HTMLElement;
        // React portals bubble through this shell, but their popups own their gestures.
        if (!event.currentTarget.contains(target)) return;
        // Popup triggers can open on pointer-down, before a drag is recognized.
        // They must keep the entire gesture instead of leaving a menu behind a closed sidebar.
        if (target.closest('[aria-haspopup]:not([aria-haspopup="false"])')) return;
        // xterm's hidden textarea is part of its surface, not a composer/editor.
        // Navigation can start there too; only claim a clear horizontal gesture.
        const terminal = target.closest(".concors-terminal");
        // The Files title/back controls also act as a drag handle. A tap still
        // reaches the button; an intentional swipe suppresses its trailing click.
        const fileHeader = target.closest(".mobile-files-header");
        const closingFiles = open && protectInputs ? target.closest(".mobile-files") : null;
        // Directory rows and preview links are click actions, not text inputs.
        // Let them start a closing drag without following their trailing click.
        // Editors keep text selection/scrolling, with an always-available back
        // gesture at the left edge, including the line-number gutter.
        const edgeX = closingFiles ? event.clientX - closingFiles.getBoundingClientRect().left : -1;
        const editorEdge = edgeX >= 0 && edgeX <= 28;
        // Sideways strips (file tabs, the header's tab strip) scroll under the finger instead.
        // Beside a docked sidebar the chat is still live: only the sidebar itself is all handle.
        const live = !open || protectInputs || (beside && !target.closest(".mobile-sidebar"));
        if (
          live &&
          (target.closest('[role="dialog"], [role="menu"], .mobile-file-tabs, .mobile-tab-strip') ||
            (!editorEdge &&
              target.closest(".cm-editor, pre, [contenteditable], [data-media-preview]")) ||
            (!closingFiles && !fileHeader && target.closest("button, a")) ||
            (!terminal && target.closest("input, textarea, select")))
        )
          return;
        gesture.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          start: open ? width : 0,
          moved: false,
          time: performance.now(),
          target,
          trail: [],
        };
      },
      onPointerMove(event: PointerEvent) {
        const current = gesture.current;
        if (!current || current.id !== event.pointerId) return;
        const x = (event.clientX - current.x) * direction,
          y = event.clientY - current.y;
        if (!current.moved && (open ? x > 8 : x < -8)) {
          gesture.current = null;
          return;
        }
        if (!current.moved && Math.abs(y) > Math.abs(x) && Math.abs(y) > 8) {
          gesture.current = null;
          return;
        }
        if (Math.abs(x) < 12 && !current.moved) return;
        if (!current.moved && Math.abs(x) < Math.abs(y) * 1.5) return;
        if (!current.moved) {
          // Claiming the pointer hides the rest of the drag from where it started, so a long-press
          // there (a link's menu) would still open after the swipe. Cancel it, as a native pan does.
          const cancel = new window.PointerEvent("pointercancel", {
            bubbles: true,
            pointerId: event.pointerId,
            pointerType: event.pointerType,
          });
          handoffs.add(cancel);
          current.target.dispatchEvent(cancel);
        }
        current.moved = true;
        // Run in the shell's capture phase, before terminal handlers can consume
        // the gesture. Vertical scrolling, taps and input are left untouched.
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        const now = performance.now();
        current.trail = [
          ...current.trail.filter((point) => now - point.time <= SPEED_OVER),
          { x: event.clientX, time: now },
        ];
        setOffset(Math.min(width, Math.max(0, current.start + x)));
      },
      onPointerUp: finish,
      onPointerCancel: (event: PointerEvent) => finish(event, true),
      onLostPointerCapture: (event: PointerEvent) => {
        // Claiming a touch releases its original row's implicit capture. That event bubbles
        // through the shell too; only losing the shell's own capture cancels navigation.
        if (event.target === event.currentTarget) finish(event, true);
      },
      onClickCapture(event: React.MouseEvent) {
        if (offset !== null || performance.now() < suppressClickUntil.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
    },
  };
}
