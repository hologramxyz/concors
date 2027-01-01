import { createContext } from "react";

/**
 * The band across the top of the window, beside the traffic lights and the sidebar's own top row:
 * where a workspace draws its tabs and every other page its header row. Null until it is on screen.
 */
export const WindowBandContext = createContext<HTMLElement | null>(null);

/** The title the band already shows for a Settings page, so the page does not repeat it. */
export const BandTitleContext = createContext<string | null>(null);

/** The end of the band, left of the window's own controls: where the bots sit when placed top right. */
export const BotBarContext = createContext<HTMLElement | null>(null);
