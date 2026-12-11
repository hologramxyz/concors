import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { Button } from "./button";
import { CountMark } from "./count-mark";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { GlassSurface } from "./glass-surface";
import { StatusMark, type Status } from "./status-mark";
import { Toast } from "./toast";

const meta: Meta = { title: "UI/Glass surface", parameters: { layout: "fullscreen" } };
export default meta;
type Story = StoryObj;

const CARDS: [string, string, Status, number][] = [
  ["Save system", "Waiting for your answer on the save format", "needs-you", 2],
  ["Level select", "Picking the colour for locked levels", "needs-you", 1],
  ["HUD polish", "Running the snapshot tests", "working", 0],
  ["Star field", "Tuned the parallax and the twinkle", "done", 0],
  ["Audio mix", "Lowered the music under dialogue", "ready", 0],
  ["Physics", "A test failed on the slope", "failed", 0],
];

/**
 * A Board-like page to put glass over: columns of cards with text, yellow counts and status
 * marks, taller than the frame so it scrolls under the glass.
 */
function Board({ children, toolbar }: { children?: React.ReactNode; toolbar?: React.ReactNode }) {
  return (
    <div className="relative flex h-[520px] w-[760px] flex-col overflow-hidden bg-canvas">
      {toolbar && <div className="flex shrink-0 items-center px-ds-4 pt-ds-4">{toolbar}</div>}
      <div
        className="min-h-0 flex-1 overflow-y-auto p-ds-4"
        tabIndex={0}
        role="region"
        aria-label="Board"
      >
        <div className="grid grid-cols-3 gap-ds-3">
          {Array.from({ length: 4 }, (_, round) =>
            CARDS.map(([title, line, status, count]) => (
              <div
                key={`${round}-${title}`}
                className="flex flex-col gap-ds-1 rounded-ds-lg bg-surface-raised p-ds-3 text-[length:var(--text-ui)]"
              >
                <div className="flex items-center gap-ds-2">
                  <StatusMark status={status} label={status} />
                  <span className="flex-1 truncate font-medium">{title}</span>
                  {count > 0 && <CountMark count={count} tone="needs-you" label="need you" />}
                </div>
                <p className="text-fg-secondary">{line}</p>
                <p className="text-xs text-fg-tertiary">{round + 2}m ago</p>
              </div>
            )),
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

/** Glass over a busy Board that scrolls under it: translucent, blurred, a light 1px inner edge. */
export const OverContent: Story = {
  render: () => (
    <Board>
      <GlassSurface className="absolute top-ds-8 right-ds-8 flex w-64 flex-col gap-ds-1 p-ds-3 text-[length:var(--text-ui)]">
        <span className="font-medium">A popover on glass</span>
        <span className="text-fg-secondary">Secondary text stays readable.</span>
        <span className="text-xs text-fg-tertiary">Tertiary text too, at 4.5:1 or more.</span>
      </GlassSurface>
    </Board>
  ),
};

/** A menu, open over the Board: the same glass. */
export const MenuOverContent: Story = {
  render: () => (
    <Board
      toolbar={
        <DropdownMenu open modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary">Board options</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem>
              New chat <DropdownMenuShortcut>⌘N</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem>Group by status</DropdownMenuItem>
            <DropdownMenuItem>Show finished chats</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  ),
  play: async () => {
    await expect(document.querySelector('[data-slot="dropdown-menu-content"]')).not.toBeNull();
  },
};

/** A toast over the Board: the same glass. */
export const ToastOverContent: Story = {
  render: () => (
    <Board>
      <div className="absolute top-ds-4 right-ds-4">
        <Toast
          open
          title="Chat deleted"
          description="Save system was moved to the bin."
          action={<Button variant="secondary">Undo</Button>}
        />
      </div>
    </Board>
  ),
};
