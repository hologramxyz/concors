import { createContext } from "react";

/**
 * Set where sections with an action and without one are seen by turns, in one narrow pane (Manage
 * bots): each title row is then as tall as a button, so what is under it does not move.
 */
export const EvenTitleRows = createContext(false);
