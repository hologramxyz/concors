import { useContext } from "react";
import { cn } from "cn";
import { CompactLayoutContext } from "@/components/compact-layout";
import { useMediaQuery } from "./bot-character-support";

/** Whether a two-pane dialog stacks its panes: a phone, or a narrow window. */
export function useStacked() {
  // The side-by-side layout needs a 400px control column plus room for the avatar.
  const narrow = useMediaQuery("(max-width: 719px)");
  const compact = useContext(CompactLayoutContext);
  return { stacked: compact || narrow, compact };
}

/** The shell Add a bot and Manage bots share: what is chosen on the left, what it is in the well. */
export const twoPane = {
  content: (stacked: boolean) =>
    cn("gap-0 overflow-hidden p-0", stacked ? "max-w-md" : "max-w-[844px]"),
  // As tall as Set up Concors, the tallest dialog there is; in a short window, as tall as fits.
  body: (stacked: boolean) =>
    cn(
      "min-h-0",
      stacked
        ? "flex flex-col gap-ds-3 p-ds-4"
        : "grid h-[min(700px,calc(100dvh-2rem))] grid-cols-[minmax(360px,45%)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto] gap-y-ds-4 p-ds-2",
    ),
  well: "flex min-w-0 flex-col rounded-ds-lg bg-surface-sunken",
  wellPlace: "col-start-2 row-span-2 row-start-1 min-h-0",
};
