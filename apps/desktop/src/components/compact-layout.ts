import { createContext } from "react";
/** Shared UI keeps desktop behavior by default; phone hosts opt into touch/keyboard adaptations. */
export const CompactLayoutContext = createContext(false);
export const PaneVisibilityContext = createContext(true);
/** A pane on screen beside the selected one: it works, and its composer steps back. */
export const PaneAsideContext = createContext(false);
/** The reply box stands beside a column of buttons and is as thin as its one row allows. */
export const SlimComposerContext = createContext(false);
/** Sent from inside a pane for a tap the page never saw, such as one on a native control. */
export const PANE_TOUCH_EVENT = "concors:pane-touch";
