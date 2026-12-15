import { createContext } from "react";

/**
 * The band across the top of the window, beside the traffic lights and the sidebar's own top row:
 * where a workspace draws its tabs. Null until it is on screen.
 */
export const WindowBandContext = createContext<HTMLElement | null>(null);
