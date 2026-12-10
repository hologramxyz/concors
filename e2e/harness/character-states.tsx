/**
 * Test-only page: customized supervisor characters in every state, for
 * e2e/character-states.gpu.ts (run through playwright.character-states.config.ts). It draws
 * `SupervisorCharacter` from the installed package in the app's own theme and stylesheet. Never
 * bundled: nothing in the app imports it.
 *
 * The spec drives it through `window.characters`: `show` lays out sections of characters, `patch`
 * changes one, and the logs record what each character reported (state, settles, material status).
 */
import { useSyncExternalStore, useRef, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  STATE_LABELS,
  SupervisorCharacter,
  createAppearance,
  type CharacterAppearance,
  type CharacterState,
  type MaterialStatus,
  type SupervisorCharacterHandle,
} from "@concors/supervisor-character";
import { stageInfo } from "@concors/supervisor-character/review";
import "@concors/supervisor-character/styles.css";
import "@/styles.css";
import {
  INITIAL_TASK_MODEL,
  characterView,
  reduceTaskEvent,
  type TaskCharacterModel,
  type TaskEvent,
} from "./task-adapter";

/** Concors's agent statuses (`AgentInfo.status`), as docs/task-events.md maps them to events. */
export type AgentStatus =
  "idle" | "starting" | "working" | "needs_input" | "done" | "failed" | "interrupted";
const STATUS_EVENT: Record<AgentStatus, TaskEvent["type"]> = {
  idle: "task.cancelled",
  starting: "task.received",
  working: "work.progress",
  needs_input: "input.requested",
  done: "task.succeeded",
  failed: "task.failed",
  interrupted: "waiting.started",
};

export interface Look {
  body: string;
  palette: string;
  material: string;
  face: string;
}

export interface Item {
  key: string;
  look: Look;
  state: CharacterState;
  settleTo?: CharacterState | undefined;
  size: number;
  reducedMotion?: boolean | undefined;
  bodyMotion?: boolean | undefined;
  paused?: boolean | undefined;
  /** Shown under the character. */
  caption?: string | undefined;
  /**
   * Driven by Concors statuses through the task adapter: every item of a group shows the group's
   * state, and the group's first item reports its one-shots back (one reporter per agent).
   */
  group?: string | undefined;
}

export interface Section {
  title?: string | undefined;
  /** Grid columns; each cell is `cell` px wide (the largest item's size when absent). */
  columns: number;
  cell?: number | undefined;
  /** Labels above the columns and before the rows. */
  columnLabels?: string[] | undefined;
  rowLabels?: string[] | undefined;
  items: Item[];
}

interface Scene {
  sections: Section[];
  /** Empty space after the sections, so a test can scroll the characters out of view. */
  tail: number;
}

export interface Logs {
  /** Every value of `data-state` each character showed, as it changed. */
  states: { key: string; state: string; t: number }[];
  settles: { key: string; landed: string; t: number }[];
  status: { key: string; status: MaterialStatus; t: number }[];
  /** Each time a character's root element was replaced. */
  roots: { key: string; t: number }[];
}

declare global {
  interface Window {
    characters: {
      show(sections: Section[], tail?: number): void;
      patch(key: string, change: Partial<Item>): void;
      patchAll(change: Partial<Item>, keys?: string[]): void;
      logs: Logs;
      clearLogs(): void;
      handle(key: string): SupervisorCharacterHandle | null;
      stage(): ReturnType<typeof stageInfo>;
      /** The character's eyes and pose as one string: every drawn element's geometry. */
      pose(key: string): string;
      element(key: string): HTMLElement | null;
      /** Sends a Concors status to a group: the adapter's event, then its view on every item. */
      status(group: string, status: AgentStatus): void;
      model(group: string): TaskCharacterModel;
      labels: Record<string, string>;
      /** Each key's pose every `every` ms for `ms`. */
      sample(keys: string[], ms: number, every: number): Promise<Record<string, string[]>>;
    };
  }
}

const root = document.documentElement;
root.classList.toggle("dark", matchMedia("(prefers-color-scheme: dark)").matches);
document.body.style.background = "var(--background)";

let scene: Scene = { sections: [], tail: 0 };
const models = new Map<string, TaskCharacterModel>();
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};
const handles = new Map<string, SupervisorCharacterHandle>();
const logs: Logs = { states: [], settles: [], status: [], roots: [] };
const appearances = new Map<string, CharacterAppearance>();

/** One appearance object per look, so an unchanged look is not a new prop. */
function appearanceOf(look: Look): CharacterAppearance {
  const id = `${look.body}/${look.palette}/${look.material}/${look.face}`;
  let appearance = appearances.get(id);
  if (!appearance) {
    appearance = createAppearance(look as Parameters<typeof createAppearance>[0]);
    appearances.set(id, appearance);
  }
  return appearance;
}

function dispatch(group: string, event: TaskEvent) {
  const before = models.get(group) ?? INITIAL_TASK_MODEL;
  const after = reduceTaskEvent(before, event);
  models.set(group, after);
  if (after === before) return;
  const { state, settleTo } = characterView(after);
  update((item) => (item.group === group ? { ...item, state, settleTo } : item));
}

function update(change: (item: Item) => Item) {
  scene = {
    ...scene,
    sections: scene.sections.map((section) => ({ ...section, items: section.items.map(change) })),
  };
  emit();
}

const elementOf = (key: string) =>
  document.querySelector<HTMLElement>(`[data-cell="${CSS.escape(key)}"] .supervisor-character`);

/** Attributes that place or shape what is drawn. */
const GEOMETRY = [
  "d",
  "transform",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "width",
  "height",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "opacity",
  "style",
];

window.characters = {
  show(sections, tail = 0) {
    models.clear();
    reporters.clear();
    scene = { sections, tail };
    emit();
  },
  patch(key, change) {
    update((item) => (item.key === key ? { ...item, ...change } : item));
  },
  patchAll(change, keys) {
    update((item) => (!keys || keys.includes(item.key) ? { ...item, ...change } : item));
  },
  logs,
  clearLogs() {
    logs.states.length = 0;
    logs.settles.length = 0;
    logs.status.length = 0;
    logs.roots.length = 0;
  },
  handle: (key) => handles.get(key) ?? null,
  stage: () => stageInfo(),
  pose(key) {
    const element = elementOf(key);
    if (!element) return "";
    const parts: string[] = [];
    for (const node of element.querySelectorAll("*")) {
      // The canvas is the body's picture; clip paths in defs are the eyes' fixed housings.
      if (node instanceof HTMLCanvasElement || node.closest("defs")) continue;
      const values = GEOMETRY.map((name) => node.getAttribute(name)).filter(Boolean);
      if (values.length) parts.push(`${node.tagName}:${values.join(",")}`);
    }
    return parts.join("|");
  },
  element: elementOf,
  status(group, status) {
    dispatch(group, { type: STATUS_EVENT[status] });
  },
  model: (group) => models.get(group) ?? INITIAL_TASK_MODEL,
  labels: STATE_LABELS,
  async sample(keys, ms, every) {
    const out: Record<string, string[]> = Object.fromEntries(keys.map((key) => [key, []]));
    const end = performance.now() + ms;
    while (performance.now() < end) {
      for (const key of keys) out[key]?.push(window.characters.pose(key));
      await new Promise((resolve) => setTimeout(resolve, every));
    }
    return out;
  },
};

/** The first item of each group, which reports its one-shots to the group's model. */
const reporters = new Map<string, string>();

function Character({ item }: { item: Item }) {
  if (item.group && !reporters.has(item.group)) reporters.set(item.group, item.key);
  const ref = useRef<SupervisorCharacterHandle>(null);
  const cell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) handles.set(item.key, ref.current);
  });
  useEffect(
    () => () => {
      handles.delete(item.key);
    },
    [item.key],
  );
  useEffect(() => {
    const box = cell.current;
    if (!box) return;
    // Watches the whole cell, so the log follows the character's root element if it is replaced
    // (each replacement is logged too).
    let element = box.querySelector(".supervisor-character");
    let last = element?.getAttribute("data-state") ?? "";
    logs.states.push({ key: item.key, state: last, t: performance.now() });
    const observer = new MutationObserver(() => {
      const now = box.querySelector(".supervisor-character");
      if (now !== element) {
        element = now;
        logs.roots.push({ key: item.key, t: performance.now() });
      }
      const state = now?.getAttribute("data-state") ?? "";
      if (state === last) return;
      last = state;
      logs.states.push({ key: item.key, state, t: performance.now() });
    });
    observer.observe(box, {
      attributes: true,
      attributeFilter: ["data-state"],
      subtree: true,
      childList: true,
    });
    return () => observer.disconnect();
  }, [item.key]);
  return (
    <div ref={cell} data-cell={item.key} className="flex flex-col items-center gap-1">
      <SupervisorCharacter
        ref={ref}
        appearance={appearanceOf(item.look)}
        state={item.state}
        settleTo={item.settleTo}
        size={item.size}
        reducedMotion={item.reducedMotion}
        bodyMotion={item.bodyMotion ?? true}
        paused={item.paused ?? false}
        label="Supervisor"
        onSettle={(landed) => {
          logs.settles.push({ key: item.key, landed, t: performance.now() });
          if (item.group && reporters.get(item.group) === item.key)
            dispatch(item.group, { type: "reaction.settled" });
        }}
        onMaterialStatus={(status) =>
          logs.status.push({ key: item.key, status, t: performance.now() })
        }
      />
      {item.caption !== undefined && (
        <span data-caption="" className="text-xs text-muted-foreground tabular-nums">
          {item.caption}
        </span>
      )}
    </div>
  );
}

function Grid({ section }: { section: Section }) {
  const cell = section.cell ?? Math.max(...section.items.map((item) => item.size));
  const label = (text: string): ReactNode => (
    <span className="text-xs font-medium text-muted-foreground">{text}</span>
  );
  return (
    <section className="flex flex-col gap-2" data-section={section.title ?? ""}>
      {section.title && <h2 className="text-sm font-medium text-foreground">{section.title}</h2>}
      <div
        className="grid items-center gap-x-3 gap-y-2"
        style={{
          gridTemplateColumns: `${section.rowLabels ? "max-content " : ""}repeat(${section.columns}, ${cell}px)`,
        }}
      >
        {section.columnLabels && (
          <>
            {section.rowLabels && <span />}
            {section.columnLabels.map((text) => (
              <div key={text} className="text-center">
                {label(text)}
              </div>
            ))}
          </>
        )}
        {section.items.map((item, index) => (
          <Row key={item.key} section={section} index={index} label={label}>
            <div className="flex justify-center">
              <Character item={item} />
            </div>
          </Row>
        ))}
      </div>
    </section>
  );
}

function Row({
  section,
  index,
  label,
  children,
}: {
  section: Section;
  index: number;
  label: (text: string) => ReactNode;
  children: ReactNode;
}) {
  const rowLabel =
    section.rowLabels && index % section.columns === 0
      ? section.rowLabels[index / section.columns]
      : undefined;
  return (
    <>
      {rowLabel !== undefined && <div className="pr-2">{label(rowLabel)}</div>}
      {children}
    </>
  );
}

function Page() {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => scene,
  );
  return (
    <main className="flex w-max flex-col gap-6 p-5 text-foreground">
      {/* The Supervisor's sidebar row mark (nav.tsx, ROW_MARK), measured by the spec. */}
      <span data-size-probe="sidebar" className="shrink-0" style={{ width: 36, height: 36 }} />
      {current.sections.map((section, index) => (
        <Grid key={`${index}-${section.title ?? ""}`} section={section} />
      ))}
      {current.tail > 0 && <div style={{ height: current.tail }} />}
    </main>
  );
}

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");
createRoot(container).render(<Page />);
