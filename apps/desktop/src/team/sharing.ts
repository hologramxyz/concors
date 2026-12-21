import { createContext, useContext } from "react";
import type { Sharing } from "./share-types";

export const SharingContext = createContext<Sharing | null>(null);
export const useSharing = () => useContext(SharingContext);
