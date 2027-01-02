import { createContext } from "react";

/**
 * The band across the top of the window, beside the traffic lights and the sidebar's own top row:
 * where a workspace draws its tabs and every other page its header row. Null until it is on screen.
 */
export const WindowBandContext = createContext<HTMLElement | null>(null);

/** The title the band already shows for a Settings page, so the page does not repeat it. */
export const BandTitleContext = createContext<string | null>(null);

/**
 * Where a page's controls go when its title already has a row with room to spare: the end of the
 * phone header's row on a closed Duo held upright, whose buttons are under the clock. Null
 * elsewhere, and the page keeps a row of its own for them.
 */
export const PageActionsContext = createContext<HTMLElement | null>(null);
