import { useState, type ReactElement, type ReactNode } from "react";
import { Collapse } from "./collapse";

/**
 * What comes and goes: it opens its own room as it arrives, and what it last showed stays until its
 * room has closed. Already there at first, it does not move. Keep the gap to its neighbours inside
 * (padding), so that opens and closes with it.
 */
export function Reveal({
  show,
  className,
  children,
}: {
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
      open={show}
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
  className,
  children,
}: {
  /** Each item's, with the gap that follows it. */
  className?: string;
  children: readonly ReactElement[];
}) {
  const [items, setItems] = useState<Item[]>(() =>
    children.map((node) => ({ key: String(node.key), node, arrives: false })),
  );
  const present = new Map(children.map((node) => [String(node.key), node]));
  // The same elements until the parent draws again, so this settles in one more pass.
  if (children.some((node) => !items.some((item) => item.node === node)))
    setItems(merge(items, present));
  return items.map((item) => (
    <Collapse
      key={item.key}
      open={present.has(item.key)}
      appear={item.arrives}
      onClosed={() => setItems((list) => list.filter((other) => other.key !== item.key))}
      className={className ?? ""}
    >
      {present.get(item.key) ?? item.node}
    </Collapse>
  ));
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
