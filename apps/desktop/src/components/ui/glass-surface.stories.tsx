import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { MenuShortcutKeys } from "@/shortcuts/shortcut-keys";

import { Button } from "./button";
import { CountMark } from "./count-mark";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { GlassSurface } from "./glass-surface";
import { StatusMark, type Status } from "./status-mark";
import { BotAvatar } from "@/team/avatars";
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

const CODE = `export function SaveSystem({ slots }: Props) {
  const [active, setActive] = useState(slots[0]);
  useEffect(() => persist(active), [active]);
  return slots.map((slot) => (
    <Slot key={slot.id} slot={slot} onPick={setActive} />
  ));
}`;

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
        {/* Busy content of every kind: a code block and an image above the cards. */}
        <div className="mb-ds-3 grid grid-cols-3 gap-ds-3" data-glass-backdrop="">
          <pre className="col-span-2 overflow-hidden rounded-ds-md bg-fill-control p-ds-3 font-mono text-xs leading-[16px] text-fg-primary">
            {CODE}
          </pre>
          <div className="flex items-center justify-center rounded-ds-md bg-surface-raised">
            <BotAvatar name="scout" size={120} />
          </div>
        </div>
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

/**
 * Glass over busy content (the Board's cards, a code block, an image) that scrolls under it: 48%
 * white in light, 64% near-black in dark, a 32px blur at 180% saturation, a little brighter, with a
 * lit hairline rim (brightest at the top left), a soft shade inside its foot and the floating elevation. Text on it keeps 4.5:1 over busy content (contrast.ts).
 * With reduced transparency it is the solid surface. Glass is never used over photos: over a large
 * dark area such as a dark photo, secondary text on light glass falls to about 3:1, which is
 * accepted for that reason.
 */
export const OverContent: Story = {
  render: () => (
    <>
      <Board>
        <GlassSurface className="absolute top-ds-8 left-[44%] flex w-80 flex-col gap-ds-1 p-ds-3 text-[length:var(--text-ui)]">
          <span className="font-medium">A popover on glass</span>
          <span className="text-fg-secondary">Secondary text stays readable.</span>
          <span className="text-xs text-fg-tertiary">Tertiary text too, at 4.5:1 or more.</span>
        </GlassSurface>
      </Board>
      <p className="mt-ds-4 max-w-ds-reading text-[length:var(--text-ui)] text-fg-secondary">
        Glass is never used over photos. Over a large dark area such as a dark photo, secondary text
        on light glass falls to about 3:1; that case is accepted because the app lays glass only
        over its own interface.
      </p>
    </>
  ),
  play: async ({ canvasElement }) => {
    const glass = canvasElement.querySelector<HTMLElement>("[data-slot=glass-surface]");
    if (!glass) throw new Error("No glass");
    const style = getComputedStyle(glass);
    const dark = document.documentElement.classList.contains("dark");
    await expect(style.backgroundColor).toBe(
      dark ? "rgba(38, 38, 38, 0.64)" : "rgba(255, 255, 255, 0.48)",
    );
    await expect(style.backdropFilter).toBe(
      `blur(32px) saturate(1.8) brightness(${dark ? 1.12 : 1.06})`,
    );
    // The rim, drawn once: on the border alone, with no light line among the shadows.
    await expect(style.backgroundClip).toBe("border-area, border-box");
    await expect(style.backgroundImage).toContain(`rgba(255, 255, 255, ${dark ? 0.22 : 0.7})`);
    await expect(style.boxShadow).not.toContain("rgba(255, 255, 255");
  },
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
              New chat <MenuShortcutKeys text="⌘N" />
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
