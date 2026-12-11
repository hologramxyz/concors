import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, waitFor } from "storybook/test";

import { CompactLayoutContext } from "@/components/compact-layout";
import { Button } from "./button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./dialog";

const meta: Meta = { title: "UI/Mobile drawer" };
export default meta;
type Story = StoryObj;

/**
 * On a phone every dialog is a bottom sheet with a handle (dialog.tsx with CompactLayoutContext;
 * the drag gesture is mobile-drawer.ts). This shows its surface and type from the tokens; its
 * place at the bottom of the screen comes from the phone layout's own stylesheet, so see the phone
 * screenshots in screens/design-system/app for the sheet in place.
 */
export const Sheet: Story = {
  render: () => (
    <CompactLayoutContext value={true}>
      <Dialog defaultOpen>
        <DialogTrigger asChild>
          <Button variant="outline">Open</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move to workspace</DialogTitle>
            <DialogDescription>Pick where this chat lives.</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    </CompactLayoutContext>
  ),
  play: async () => {
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveAttribute("data-mobile-drawer"));
  },
};
