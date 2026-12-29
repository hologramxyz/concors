import { useState, type DragEvent, type KeyboardEvent } from "react";
import { z } from "zod";
import type { Fleet } from "@/machines/fleet-context";

const layout = z.object({ order: z.array(z.string()) });
type Layout = z.infer<typeof layout>;

function load(key: string): Layout {
  try {
    return layout.parse(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return { order: [] };
  }
}

// Reorder only the connected machines. When one comes back, it keeps its slot.
export function placeMachines(saved: string[], visible: string[]) {
  const connected = new Set(visible);
  const slots = [...new Set([...saved, ...visible])];
  let next = 0;
  return slots.map((item) => (connected.has(item) ? (visible[next++] ?? item) : item));
}

// FleetProvider remounts on account changes. Only the sidebar uses this order.
export function useMachineRows(scope: string, fleet: Fleet | null, showEmpty: boolean) {
  const key = `concors.machine-rows.v1:${scope}`;
  const [saved, setSaved] = useState(() => load(key));
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const rank = new Map(saved.order.map((id, index) => [id, index]));
  const position = (id: string) => rank.get(id) ?? saved.order.length;
  const sources = [...(fleet?.sources ?? [])].sort(
    (a, b) => position(a.host.machineId) - position(b.host.machineId),
  );
  // Keep all machines in the Add project menu. In the tree only skip confirmed
  // empty machines, and only once there is a project to show elsewhere.
  // Resources also uses the machine headers to switch hosts.
  const connected =
    !showEmpty && sources.some(({ connection }) => connection.workspace?.projects.length)
      ? sources.filter(
          ({ connection }) =>
            connection.state.status !== "ready" || connection.workspace?.projects.length !== 0,
        )
      : sources;
  const ids = connected.map((source) => source.host.machineId);
  // Status rows occupy their saved slots, but cannot accept project actions or drops.
  const groups = [
    ...connected.map((source) => ({ id: source.host.machineId, source })),
    ...(fleet?.unavailable ?? []),
  ].sort((a, b) => position(a.id) - position(b.id));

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
    save({
      order: placeMachines([...saved.order, ...sources.map(({ host }) => host.machineId)], visible),
    });
  }

  function endDrag() {
    setDragging(null);
    setOver(null);
  }

  return {
    sources,
    groups,
    over,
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
