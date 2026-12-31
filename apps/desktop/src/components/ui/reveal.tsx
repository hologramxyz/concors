import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { contentOpacity, duration, leaveCurve, move, moveCurve, reducedMotion } from "@/lib/motion";
import { cn } from "cn";
import { Collapse } from "./collapse";

/**
 * What comes and goes: it opens its own room as it arrives, and what it last showed stays until its
 * room has closed. Already there at first, it does not move. Keep the gap to its neighbours inside
 * (padding), so that opens and closes with it.
 */
export function Reveal({
  as = "div",
  show,
  glass = false,
  className,
  children,
}: {
  /** A span inside a button. */
  as?: "div" | "span";
  /** It is glass, floating over something (Collapse). */
  glass?: boolean;
  show: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [kept, setKept] = useState(children);
  const [there, setThere] = useState(show);
  const [arrives, setArrives] = useState(!show);
  if (show && kept !== children) setKept(children);
  if (show && !there) setThere(true);
  if (!there) return null;
  return (
    <Collapse
      as={as}
      open={show}
      glass={glass}
      appear={arrives}
      onClosed={() => {
        setThere(false);
        setArrives(true);
      }}
      className={className ?? ""}
    >
      {show ? children : kept}
    </Collapse>
  );
}

interface Item {
  key: string;
  node: ReactElement;
  /** Added after the list was first drawn, so it opens. */
  arrives: boolean;
}

/** A list whose items come and go as a Reveal does. The items carry the keys. */
export function RevealList({
  as = "div",
  inline = false,
  className,
  children,
}: {
  as?: "div" | "li";
  /** Side by side: each opens its width. */
  inline?: boolean;
  /** Each item's, with the gap that follows it. */
  className?: string;
  children: readonly ReactElement[];
}) {
  return useItems(children).map(({ key, node, arrives, open, closed }) =>
    inline ? (
      <RevealInline key={key} show={open} appear={arrives} length="base" onClosed={closed}>
        {node}
      </RevealInline>
    ) : (
      <Collapse
        key={key}
        as={as}
        open={open}
        appear={arrives}
        onClosed={closed}
        className={className ?? ""}
      >
        {node}
      </Collapse>
    ),
  );
}

/** A list's items with those still leaving among them, and whether each has just arrived. */
function useItems(children: readonly ReactElement[]) {
  const [items, setItems] = useState<Item[]>(() =>
    children.map((node) => ({ key: String(node.key), node, arrives: false })),
  );
  const present = new Map(children.map((node) => [String(node.key), node]));
  // The same elements until the parent draws again, so this settles in one more pass.
  if (children.some((node) => !items.some((item) => item.node === node)))
    setItems(merge(items, present));
  return items.map((item) => ({
    ...item,
    node: present.get(item.key) ?? item.node,
    open: present.has(item.key),
    closed: () => setItems((list) => list.filter((other) => other.key !== item.key)),
  }));
}

interface RevealItem {
  open: boolean;
  arrives: boolean;
  onClosed: () => void;
}
export const RevealItemContext = createContext<RevealItem | null>(null);

/**
 * A RevealList whose items are their own boxes, for a list whose rows must stay its own `<li>`: each
 * row opens and shuts itself with useRevealItem.
 */
export function RevealItems({ children }: { children: readonly ReactElement[] }) {
  return useItems(children).map(({ key, node, arrives, open, closed }) => (
    <RevealItemContext key={key} value={{ open, arrives, onClosed: closed }}>
      {node}
    </RevealItemContext>
  ));
}

/** Makes a row of a RevealItems open its height as it arrives and close it as it leaves. */
export function useRevealItem(row: RefObject<HTMLElement | null>) {
  const item = useContext(RevealItemContext);
  const open = item?.open ?? true;
  const [arrives] = useState(item?.arrives ?? false);
  const still = useRef(open && !arrives);
  const closed = useRef(item?.onClosed);
  useLayoutEffect(() => {
    closed.current = item?.onClosed;
  });
  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return;
    if (still.current) {
      still.current = false;
      return;
    }
    return moveRow(element, open, () => closed.current?.());
  }, [row, open]);
}

function moveRow(element: HTMLElement, open: boolean, onClosed: () => void) {
  element.inert = !open;
  const now = element.style.height ? element.getBoundingClientRect().height : null;
  const visible = Number(element.style.opacity || (open ? 0 : 1));
  element.style.cssText = "";
  const full = element.getBoundingClientRect().height;
  const gap = Number.parseFloat(getComputedStyle(element).marginBlockEnd) || 0;
  const from = now === null ? (open ? 0 : 1) : now / full;
  element.style.overflow = "clip";
  const pixel = 1 / devicePixelRatio;
  return move(
    duration("base", !open),
    (progress, time) => {
      const part = from + ((open ? 1 : 0) - from) * progress;
      element.style.height = `${Math.round((full * part) / pixel) * pixel}px`;
      element.style.marginBlockEnd = `${gap * part}px`;
      element.style.opacity = String(contentOpacity(open, time, visible));
    },
    () => {
      if (open) element.style.cssText = "";
      else onClosed();
    },
    open ? moveCurve : leaveCurve,
  );
}

/** The items there are now, and those leaving, each still after the one it followed. */
function merge(items: readonly Item[], present: ReadonlyMap<string, ReactElement>): Item[] {
  const next: Item[] = [...present].map(([key, node]) => ({
    key,
    node,
    arrives: items.find((item) => item.key === key)?.arrives ?? true,
  }));
  items.forEach((item, index) => {
    if (present.has(item.key)) return;
    const before = items[index - 1]?.key;
    next.splice(next.findIndex((other) => other.key === before) + 1, 0, item);
  });
  return next;
}

/**
 * A control that comes and goes in a row: it opens its own width, and the row's gap with it, so its
 * neighbours make way rather than jump.
 */
export function RevealInline({
  show,
  appear = false,
  length = "quick",
  onClosed,
  children,
}: {
  show: boolean;
  /** Opens as it arrives, rather than being there already. */
  appear?: boolean;
  length?: "quick" | "base" | "slow";
  onClosed?: () => void;
  children: ReactNode;
}) {
  const [kept, setKept] = useState(children);
  const [there, setThere] = useState(show);
  const still = useRef(show && !appear);
  const closed = useRef(onClosed);
  useLayoutEffect(() => {
    closed.current = onClosed;
  });
  const box = useRef<HTMLSpanElement>(null);
  if (show && kept !== children) setKept(children);
  if (show && !there) setThere(true);
  useLayoutEffect(() => {
    const element = box.current;
    const inner = element?.firstElementChild;
    if (!element || !(inner instanceof HTMLElement) || !there) return;
    if (still.current) {
      still.current = false;
      return;
    }
    element.inert = !show;
    // On its way out it is no longer a control to anyone, as what a CrossFade replaces is not.
    if (show) element.removeAttribute("aria-hidden");
    else element.setAttribute("aria-hidden", "true");
    // Cut at its edge only while it moves: at rest a small button's tap area reaches past it.
    element.style.overflow = "clip";
    const full = inner.offsetWidth;
    const from = element.style.width ? element.getBoundingClientRect().width / full : show ? 0 : 1;
    const visible = Number(element.style.opacity || from);
    const gap =
      Number.parseFloat(getComputedStyle(element.parentElement ?? element).columnGap) || 0;
    return move(
      duration(length, !show),
      (progress, time) => {
        const part = from + ((show ? 1 : 0) - from) * progress;
        element.style.width = `${full * part}px`;
        element.style.marginInlineEnd = `${gap * (part - 1)}px`;
        element.style.opacity = String(contentOpacity(show, time, visible));
      },
      () => {
        if (!show) {
          // Left shut: the browser can paint once more before React takes it away.
          setThere(false);
          closed.current?.();
          return;
        }
        for (const name of ["width", "margin-inline-end", "opacity", "overflow"])
          element.style.removeProperty(name);
      },
      show ? moveCurve : leaveCurve,
    );
  }, [show, there, length]);
  if (!there) return null;
  return (
    <span ref={box} className="inline-flex shrink-0">
      <span className="inline-flex shrink-0">{show ? children : kept}</span>
    </span>
  );
}

/**
 * One control taking another's place: the old one fades out as the new one fades in over it. The
 * fades are transitions on elements that keep their keys, so a change back halfway carries on from
 * how visible each one is. Reduced motion: the new one is simply there.
 */
export function CrossFade({ id, children }: { id: string; children: ReactElement }) {
  const [current, setCurrent] = useState({ id, node: children });
  const [leaving, setLeaving] = useState<{ id: string; node: ReactElement } | null>(null);
  if (current.node !== children) {
    if (current.id !== id) setLeaving(reducedMotion() ? null : current);
    setCurrent({ id, node: children });
  }
  useEffect(() => {
    if (!leaving) return;
    // Not on transitionend, which never comes for one that had not begun to show.
    const timer = setTimeout(() => setLeaving(null), duration("quick"));
    return () => clearTimeout(timer);
  }, [leaving]);
  const layers = [{ id, node: children, leaves: false }];
  if (leaving) layers.push({ ...leaving, leaves: true });
  // Always in the same order: an element that moves in the page starts its fade again.
  layers.sort((a, b) => (a.id < b.id ? -1 : 1));
  return (
    <span className="inline-grid shrink-0 *:col-start-1 *:row-start-1">
      {layers.map((layer) => (
        <span
          key={layer.id}
          inert={layer.leaves}
          aria-hidden={layer.leaves || undefined}
          className={cn(
            "inline-flex",
            layer.leaves
              ? "opacity-0 transition-opacity duration-(--ds-motion-duration-quick-out) ease-ds-in"
              : leaving &&
                  "opacity-100 transition-opacity duration-(--ds-motion-duration-quick) ease-ds-out starting:opacity-0",
          )}
        >
          {layer.node}
        </span>
      ))}
    </span>
  );
}
