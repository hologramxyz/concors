import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { primitive } from "../tokens";
import { Page } from "./page";
import { scrollsToEnd } from "./scroll";

const meta: Meta = {
  title: "Foundations/Motion",
  parameters: { layout: "fullscreen" },
  play: ({ canvasElement }) => scrollsToEnd(canvasElement),
};
export default meta;
type Story = StoryObj;

const USES: Record<string, string> = {
  instant: "Reduced motion: every duration becomes this",
  fast: "Small feedback",
  hover: "Hover, press, focus, selected fills",
  exit: "Overlays leaving (faster than arriving)",
  pane: "A pane's content after a switch",
  enter: "Overlays arriving, a thumb or indicator sliding",
  done: "A completion moment",
};

/** Press Play: each bar moves on its token. Under reduced motion they jump. */
export const Durations: Story = {
  render: () => {
    function Demo() {
      const [moved, setMoved] = useState(false);
      return (
        <Page
          title="Motion"
          lead="Gentle and short: 120 to 220ms, ease-out to arrive, ease-in to leave, no bounce. Every component reads its timing from these tokens."
        >
          <div>
            <Button onClick={() => setMoved((value) => !value)}>{moved ? "Back" : "Play"}</Button>
          </div>
          {Object.entries(primitive.motion.duration).map(([name, duration]) => (
            <div key={name} className="flex items-center gap-ds-4 text-xs">
              <span className="w-56 shrink-0">
                <span className="font-mono">{name}</span> {duration}
                <br />
                <span className="text-fg-secondary">{USES[name]}</span>
              </span>
              <span className="relative h-2 flex-1 rounded-ds-pill bg-fill-control">
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-0 size-2 rounded-ds-pill bg-fg-primary motion-reduce:transition-none"
                  style={{
                    transform: moved ? "translateX(calc(560px - 8px))" : "none",
                    transition: `transform ${duration} ${primitive.motion.easing.standard}`,
                  }}
                />
              </span>
            </div>
          ))}
          <p className="text-xs text-fg-secondary">
            Easings: standard and enter {primitive.motion.easing.standard}; exit{" "}
            {primitive.motion.easing.exit}.
          </p>
        </Page>
      );
    }
    return <Demo />;
  },
};
