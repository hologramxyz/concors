import { useEffect, useRef, useState } from "react";
import type { LayoutNode } from "@concors/protocol";
import { clampRatio, splitRatio } from "./split-ratio";

/**
 * Two panes and the line between them. The line is the quietest border token, the full length of
 * the split, and it is the resize handle (styles.css: .pane-resize-handle): a 10px invisible grab
 * area centred on it, one step brighter with faded ends under the pointer or while dragged.
 */
export function Split({
  node,
  first,
  second,
  canEdit,
  arrivingRatio,
  onResize,
}: {
  node: Extract<LayoutNode, { kind: "split" }>;
  first: React.ReactNode;
  second: React.ReactNode;
  canEdit: boolean;
  arrivingRatio: number | undefined;
  onResize: (ratio: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const drag = useRef<{ ratio: number; grab: number; frame: number | null } | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  // The ratio just committed, shown until the workspace reports it: the resize goes through the
  // daemon (over the network for a cloud machine), and without this the split snapped back to
  // where it was for that round trip.
  const [committed, setCommitted] = useState<{ ratio: number; from: number } | null>(null);
  useEffect(() => {
    if (!committed) return;
    // A rejected resize never comes back, and this split cannot see the rejection; fall back to the
    // workspace's own ratio, but only long after any slow round trip would have answered.
    const timer = setTimeout(() => setCommitted(null), 15_000);
    return () => clearTimeout(timer);
  }, [committed]);
  // Once the workspace's ratio moves, it is the answer, whether it is ours or another client's;
  // forget ours then, so a later move back to the old ratio is not mistaken for the wait.
  if (committed && committed.from !== node.ratio) setCommitted(null);
  const horizontal = node.axis === "horizontal";
  const pending = committed?.from === node.ratio ? committed.ratio : null;
  // Every new split starts at half, so any other ratio means the resize has landed.
  const ratio =
    preview ?? pending ?? (node.ratio === 0.5 ? arrivingRatio : undefined) ?? node.ratio;
  const resize = (value: number) => {
    if (value === (pending ?? node.ratio)) return;
    setCommitted({ ratio: value, from: node.ratio });
    onResize(value);
  };
  const end = (commit: boolean) => {
    const current = drag.current;
    if (!current) return;
    if (current.frame !== null) cancelAnimationFrame(current.frame);
    drag.current = null;
    delete document.documentElement.dataset["paneResizing"];
    setPreview(null);
    if (commit && canEdit) resize(current.ratio);
  };
  // A drag still running when the split goes away must not leave the whole app unselectable.
  useEffect(
    () => () => {
      if (drag.current?.frame != null) cancelAnimationFrame(drag.current.frame);
      if (drag.current) delete document.documentElement.dataset["paneResizing"];
    },
    [],
  );
  return (
    <div
      ref={container}
      className={`flex h-full min-h-0 min-w-0 ${horizontal ? "flex-row" : "flex-col"}`}
    >
      <div className="min-h-0 min-w-0" style={{ flex: `${ratio} 1 0%` }}>
        {first}
      </div>
      <div
        role="separator"
        aria-label="Resize split"
        aria-orientation={horizontal ? "vertical" : "horizontal"}
        aria-valuenow={Math.round(ratio * 100)}
        aria-valuemin={10}
        aria-valuemax={90}
        aria-disabled={!canEdit}
        data-resizing={preview !== null || undefined}
        tabIndex={canEdit ? 0 : -1}
        className={`pane-resize-handle shrink-0 touch-none ${horizontal ? "w-px cursor-col-resize" : "h-px cursor-row-resize"}`}
        onPointerDown={(event) => {
          if (!canEdit || event.button !== 0) return;
          // Otherwise the press starts a text selection that sweeps across both panes as the
          // pointer moves; the handle is still focused for the arrow keys.
          event.preventDefault();
          window.getSelection()?.removeAllRanges();
          event.currentTarget.focus({ preventScroll: true });
          const handle = event.currentTarget.getBoundingClientRect();
          drag.current = {
            ratio: ratio,
            grab: horizontal
              ? event.clientX - (handle.left + handle.width / 2)
              : event.clientY - (handle.top + handle.height / 2),
            frame: null,
          };
          // Keeps the resize cursor and blocks selection everywhere, not only over the handle.
          document.documentElement.dataset["paneResizing"] = horizontal ? "column" : "row";
          setPreview(ratio);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const current = drag.current;
          if (!current || !container.current) return;
          const split = container.current.getBoundingClientRect();
          const handle = event.currentTarget.getBoundingClientRect();
          current.ratio = splitRatio({
            pointer: horizontal ? event.clientX : event.clientY,
            start: horizontal ? split.left : split.top,
            size: horizontal ? split.width : split.height,
            handle: horizontal ? handle.width : handle.height,
            grab: current.grab,
          });
          // Laying out two chat panes is the expensive part; do it at most once per frame.
          current.frame ??= requestAnimationFrame(() => {
            current.frame = null;
            if (drag.current === current) setPreview(current.ratio);
          });
        }}
        onPointerUp={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
          end(true);
        }}
        onPointerCancel={() => end(false)}
        onLostPointerCapture={() => end(true)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && drag.current) {
            event.preventDefault();
            end(false);
            return;
          }
          if (!canEdit) return;
          const backward = horizontal ? "ArrowLeft" : "ArrowUp",
            forward = horizontal ? "ArrowRight" : "ArrowDown";
          if (event.key === backward || event.key === forward) {
            event.preventDefault();
            resize(clampRatio(ratio + (event.key === forward ? 0.05 : -0.05)));
          }
        }}
      />
      <div className="min-h-0 min-w-0" style={{ flex: `${1 - ratio} 1 0%` }}>
        {second}
      </div>
    </div>
  );
}
