import { createContext } from "react";

/**
 * Brings up Overview from the Supervisor: its popup shuts over it; the phone's sheet gives way to
 * it. An answer's "and N more" cards open it.
 */
export const OpenOverviewContext = createContext<(() => void) | null>(null);
