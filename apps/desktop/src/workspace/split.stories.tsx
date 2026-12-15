import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";

import { paneHeaderClass } from "./pane-header-class";
import { Split } from "./split";

const meta = {
  title: "Workspace/Split panes",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Pane({ title }: { title: string }) {
  return (
    <section aria-label={title} className="flex h-full min-h-0 flex-col bg-surface">
      <header className={paneHeaderClass}>
        <span className="truncate px-ds-1 text-ui">{title}</span>
      </header>
      <p className="px-ds-3 py-ds-2 text-sm text-fg-secondary">The pane’s chat or terminal.</p>
    </section>
  );
}

function Example({ axis }: { axis: "horizontal" | "vertical" }) {
  const [ratio, setRatio] = useState(0.5);
  return (
    <div className="h-[420px]">
      <Split
        node={{ kind: "split", id: "split", axis, ratio, first: "a", second: "b" }}
        canEdit
        arrivingRatio={undefined}
        onResize={setRatio}
        first={<Pane title="Game QA" />}
        second={<Pane title="Release editor" />}
      />
    </div>
  );
}

/** The line's colour, and its grab area: 10px, centred on the 1px line. */
async function quietLine(handle: HTMLElement, across: "width" | "height") {
  const probe = document.createElement("span");
  probe.style.backgroundColor = "var(--ds-border-subtle)";
  document.body.append(probe);
  const faintest = getComputedStyle(probe).backgroundColor;
  probe.remove();
  await expect(getComputedStyle(handle).backgroundColor).toBe(faintest);
  await expect(handle.getBoundingClientRect()[across]).toBe(1);
  await expect(getComputedStyle(handle, "::before")[across]).toBe("10px");
  await expect(getComputedStyle(handle, "::after").opacity).toBe("0");
}

/**
 * Side by side: the faintest line, the full height of the split, with both header rows at one
 * height. It is the resize handle; under the pointer it brightens one step, its ends faded.
 */
export const SideBySide: Story = {
  render: () => <Example axis="horizontal" />,
  play: async ({ canvas, userEvent }) => {
    const handle = canvas.getByRole("separator", { name: "Resize split" });
    await quietLine(handle, "width");
    const split = handle.parentElement as HTMLElement;
    await expect(handle.getBoundingClientRect().height).toBe(split.getBoundingClientRect().height);
    const [first, second] = [...split.querySelectorAll("header")].map((header) =>
      header.getBoundingClientRect(),
    );
    await expect([first?.top, first?.height]).toEqual([second?.top, second?.height]);
    await expect(getComputedStyle(handle).cursor).toBe("col-resize");
    // The arrow keys still resize, 5% at a time.
    await userEvent.tab();
    await expect(handle).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => expect(handle).toHaveAttribute("aria-valuenow", "55"));
    await userEvent.keyboard("{ArrowLeft}");
    await waitFor(() => expect(handle).toHaveAttribute("aria-valuenow", "50"));
    handle.blur();
  },
};

/** Stacked: the same line, across the full width. */
export const Stacked: Story = {
  render: () => <Example axis="vertical" />,
  play: async ({ canvas }) => {
    const handle = canvas.getByRole("separator", { name: "Resize split" });
    await quietLine(handle, "height");
    await expect(getComputedStyle(handle).cursor).toBe("row-resize");
  },
};
