import { useState, type DragEvent, type KeyboardEvent } from "react";
import { z } from "zod";
import type { Source } from "@/machines/fleet-context";

const layout = z.object({ order: z.array(z.string()), collapsed: z.array(z.string()) });
type Layout = z.infer<typeof layout>;

function load(key: string): Layout {
  try {
    return layout.parse(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return { order: [], collapsed: [] };
  }
}

// FleetProvider remounts on account changes. Only the sidebar uses this order.
export function useMachineRows(scope: string, fleet: Source[]) {
  const key = `concors.machine-rows.v1:${scope}`;
  const [saved, setSaved] = useState(() => load(key));
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const rank = new Map(saved.order.map((id, index) => [id, index]));
  const position = (source: Source) => rank.get(source.host.machineId) ?? saved.order.length;
  const sources = [...fleet].sort((a, b) => position(a) - position(b));
  const ids = sources.map((source) => source.host.machineId);

  function save(next: Layout) {
    setSaved(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Keep the layout for this session when storage is unavailable.
    }
  }

  function move(id: string, to: number) {
    const from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    const visible = ids.filter((item) => item !== id);
    visible.splice(to, 0, id);
    // Offline machines keep their saved positions while the visible ones swap slots around them.
    const slots = [...saved.order, ...ids.filter((item) => !rank.has(item))];
    let next = 0;
    const order = slots.map((item) => (ids.includes(item) ? (visible[next++] ?? item) : item));
    save({ ...saved, order });
  }

  function endDrag() {
    setDragging(null);
    setOver(null);
  }

  return {
    sources,
    over,
    collapsed: saved.collapsed,
    toggle(id: string) {
      const collapsed = saved.collapsed.includes(id)
        ? saved.collapsed.filter((item) => item !== id)
        : [...saved.collapsed, id];
      save({ ...saved, collapsed });
    },
    handle: (id: string) => ({
      draggable: true,
      "aria-keyshortcuts": "Alt+ArrowUp Alt+ArrowDown",
      onKeyDown(event: KeyboardEvent) {
        if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        move(id, ids.indexOf(id) + (event.key === "ArrowUp" ? -1 : 1));
      },
      onDragStart(event: DragEvent) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-concors-machine", id);
        setDragging(id);
      },
      onDragEnd: endDrag,
    }),
    dropTarget: (id: string) => ({
      onDragOver(event: DragEvent) {
        if (!dragging || dragging === id) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(id);
      },
      onDragLeave(event: DragEvent) {
        if (over === id && !event.currentTarget.contains(event.relatedTarget as Node | null))
          setOver(null);
      },
      onDrop(event: DragEvent) {
        if (!dragging) return;
        event.preventDefault();
        move(dragging, ids.indexOf(id));
        endDrag();
      },
    }),
  };
}
