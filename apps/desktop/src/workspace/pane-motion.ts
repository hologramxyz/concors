import { useLayoutEffect, useState, type RefObject } from "react";
import type { LayoutNode } from "@concors/protocol";
import { contentOpacity, duration, move } from "@/lib/motion";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
/** The edge a pane comes from and goes to: its split's far side. */
type Edge = "left" | "right" | "top" | "bottom";
interface Change {
  from: ReadonlyMap<string, Box>;
  gone: readonly { box: Box; edge: Edge; picture: HTMLElement }[];
}

/**
 * Splitting and closing as one move: the pane that stays gives its room to the new one, or takes the
 * closed one's back, and the other slides in or out with the line between them. The new pane keeps
 * its final width while it opens. The layout is already the new one; only the boxes are drawn on
 * their way to it, so nothing waits for this.
 */
export function usePaneMotion(
  container: RefObject<HTMLElement | null>,
  nodes: readonly LayoutNode[],
  hosts: ReadonlyMap<string, HTMLElement>,
) {
  const ids = nodes.flatMap((node) => (node.kind === "pane" ? [node.id] : []));
  const key = ids.join();
  const [shown, setShown] = useState({ key, ids, nodes });
  const [change, setChange] = useState<Change | null>(null);
  if (shown.key !== key) {
    // Where everything is now, read before React draws the new layout, and a picture of what is
    // about to go: it closes by itself, with nothing of the app's left in it.
    setShown({ key, ids, nodes });
    const from = new Map<string, Box>();
    for (const id of shown.ids) {
      const pane = hosts.get(id)?.firstElementChild;
      const box = pane?.getBoundingClientRect();
      if (box?.width) from.set(id, box);
    }
    setChange({
      from,
      gone: shown.ids.flatMap((id) => {
        const box = from.get(id);
        const pane = hosts.get(id)?.firstElementChild;
        return !box || ids.includes(id) || !(pane instanceof HTMLElement)
          ? []
          : [{ box, edge: edgeOf(shown.nodes, id), picture: pictureOf(pane) }];
      }),
    });
  } else if (shown.nodes !== nodes) setShown({ key, ids, nodes });

  useLayoutEffect(() => {
    if (container.current && change?.from.size)
      return animate(container.current, change, nodes, hosts);
    // Only a pane coming or going moves anything; the nodes are read as they were drawn then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [change]);
}

function animate(
  root: HTMLElement,
  change: Change,
  nodes: readonly LayoutNode[],
  hosts: ReadonlyMap<string, HTMLElement>,
) {
  const origin = root.getBoundingClientRect();
  if (!origin.width) return;
  const opening = change.gone.length === 0;
  const drawn: ((progress: number, time: number) => void)[] = [];
  const undo: (() => void)[] = [];
  for (const node of nodes) {
    if (node.kind !== "pane") continue;
    const pane = hosts.get(node.id)?.firstElementChild;
    const slot = hosts.get(node.id)?.parentElement;
    if (!slot || !(pane instanceof HTMLElement)) continue;
    const to: Box = slot.getBoundingClientRect();
    const before = change.from.get(node.id);
    const edge = edgeOf(nodes, node.id);
    const start = before ?? shut(to, edge);
    undo.push(() => {
      slot.style.cssText = "";
      pane.style.cssText = "";
    });
    slot.style.position = "relative";
    if (!before) slot.style.zIndex = "1";
    // A terminal takes its new size once: its shell draws its prompt again at every one it is told.
    if (!before || node.profile !== "chat") {
      slot.style.overflow = "clip";
      slot.style.backgroundColor = getComputedStyle(pane).backgroundColor;
      pane.style.width = `${to.width}px`;
      pane.style.height = `${to.height}px`;
    }
    drawn.push((progress, time) => {
      const box = between(start, to, progress);
      slot.style.left = `${box.left - to.left}px`;
      slot.style.top = `${box.top - to.top}px`;
      slot.style.width = `${box.width}px`;
      slot.style.height = `${box.height}px`;
      if (before) return;
      // What is in it rides on the edge that moves.
      if (edge === "left") pane.style.marginLeft = `${box.width - to.width}px`;
      if (edge === "top") pane.style.marginTop = `${box.height - to.height}px`;
      pane.style.opacity = String(contentOpacity(true, time, 0));
    });
  }
  for (const { box, edge, picture } of change.gone) {
    const frame = document.createElement("div");
    frame.setAttribute("aria-hidden", "true");
    frame.inert = true;
    frame.style.cssText = "position:absolute;z-index:1;overflow:clip;pointer-events:none";
    picture.style.width = `${box.width}px`;
    picture.style.height = `${box.height}px`;
    frame.append(picture);
    root.append(frame);
    restoreScroll(picture);
    undo.push(() => frame.remove());
    const end = shut(box, edge);
    drawn.push((progress, time) => {
      const now = between(box, end, progress);
      frame.style.left = `${now.left - origin.left}px`;
      frame.style.top = `${now.top - origin.top}px`;
      frame.style.width = `${now.width}px`;
      frame.style.height = `${now.height}px`;
      if (edge === "left") picture.style.marginLeft = `${now.width - box.width}px`;
      if (edge === "top") picture.style.marginTop = `${now.height - box.height}px`;
      picture.style.opacity = String(contentOpacity(false, time, 1));
    });
  }
  root.dataset["panesMoving"] = "";
  const finish = () => {
    for (const part of undo) part();
    delete root.dataset["panesMoving"];
  };
  const stop = move(
    duration("slow", !opening),
    (progress, time) => {
      for (const draw of drawn) draw(progress, time);
    },
    finish,
  );
  return () => {
    stop();
    finish();
  };
}

function edgeOf(nodes: readonly LayoutNode[], id: string): Edge {
  for (const node of nodes) {
    if (node.kind !== "split") continue;
    if (node.first === id) return node.axis === "horizontal" ? "left" : "top";
    if (node.second === id) return node.axis === "horizontal" ? "right" : "bottom";
  }
  return "right";
}

/** A box with no room left, at the edge it goes to. */
function shut(box: Box, edge: Edge): Box {
  const { left, top, width, height } = box;
  if (edge === "left") return { left, top, width: 0, height };
  if (edge === "right") return { left: left + width, top, width: 0, height };
  if (edge === "top") return { left, top, width, height: 0 };
  return { left, top: top + height, width, height: 0 };
}

/** On whole device pixels, so the edges two panes share never show a seam. */
function between(from: Box, to: Box, progress: number): Box {
  const at = (a: number, b: number) =>
    Math.round((a + (b - a) * progress) * devicePixelRatio) / devicePixelRatio;
  const left = at(from.left, to.left);
  const top = at(from.top, to.top);
  return {
    left,
    top,
    width: at(from.left + from.width, to.left + to.width) - left,
    height: at(from.top + from.height, to.top + to.height) - top,
  };
}

/** A copy of a pane as it looks, that nothing finds, reads or types in. */
function pictureOf(pane: HTMLElement): HTMLElement {
  const copy = pane.cloneNode(true) as HTMLElement;
  const originals = [pane, ...pane.querySelectorAll<HTMLElement>("*")];
  [copy, ...copy.querySelectorAll<HTMLElement>("*")].forEach((element, index) => {
    const original = originals[index];
    if (!original) return;
    if (original.scrollTop || original.scrollLeft)
      element.dataset["scrolled"] = `${original.scrollTop} ${original.scrollLeft}`;
    if (original instanceof HTMLCanvasElement && element instanceof HTMLCanvasElement) {
      if (original.width && original.height) element.getContext("2d")?.drawImage(original, 0, 0);
    } else if (original instanceof HTMLTextAreaElement && element instanceof HTMLTextAreaElement)
      element.value = original.value;
    for (const { name } of [...element.attributes])
      if (name === "id" || name === "data-pane-id") element.removeAttribute(name);
  });
  return copy;
}

function restoreScroll(picture: HTMLElement) {
  for (const element of picture.querySelectorAll<HTMLElement>("[data-scrolled]")) {
    const [top = 0, left = 0] = (element.dataset["scrolled"] ?? "").split(" ").map(Number);
    element.scrollTop = top;
    element.scrollLeft = left;
  }
}
