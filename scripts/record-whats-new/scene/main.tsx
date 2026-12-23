// A recording scene's page: `?scene=<name>&theme=light|dark`. It draws the scene at the time the
// recorder asks for (`window.scene.seek`), and answers once that frame is on screen, so every
// frame of the clip is exactly on time however long the page takes to draw it.
import "./scene.css";
import { useEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { BotFromCharacter, botFromCharacter } from "./bot-from-character";

export interface SceneTiming {
  /** Milliseconds from one loop to the next. */
  duration: number;
  /** A moment that shows the result: where the file opens, so its first frame, the still, does. */
  result: number;
  /**
   * Names what at time `t` takes a while to build once it changes (a character's new body): when
   * it differs from the frame before, the recorder gives the page time to finish it.
   */
  look?: (t: number) => string;
}

/** What a scene draws at time `t`; it calls `drawn` once the picture for `t` is on screen. */
export type SceneView = (props: { t: number; drawn: () => void }) => ReactNode;

const SCENES: Record<string, { view: SceneView; timing: SceneTiming }> = {
  "bot-from-character": { view: BotFromCharacter, timing: botFromCharacter },
};

declare global {
  interface Window {
    scene?: SceneTiming & { seek: (t: number) => Promise<void> };
  }
}

const query = new URLSearchParams(location.search);
const chosen = SCENES[query.get("scene") ?? ""];
if (!chosen) throw new Error(`No scene "${query.get("scene")}"`);
const scene = chosen;
document.documentElement.classList.toggle("dark", query.get("theme") === "dark");

let waiting: (() => void) | undefined;
let setTime: ((t: number) => void) | undefined;

function Stage() {
  // A new object each time, so asking for the same moment twice still draws and answers.
  const [at, setAt] = useState({ t: 0 });
  useEffect(() => {
    setTime = (t) => setAt({ t });
  }, []);
  const View = scene.view;
  return (
    <View
      t={at.t}
      drawn={() => {
        // Two frames: the one that commits the picture, and the one that shows it.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            waiting?.();
            waiting = undefined;
          }),
        );
      }}
    />
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("No root");
createRoot(root).render(<Stage />);

window.scene = {
  ...scene.timing,
  seek: (t) =>
    new Promise<void>((done) => {
      waiting = done;
      flushSync(() => setTime?.(t));
    }),
};
