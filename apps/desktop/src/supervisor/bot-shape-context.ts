import { createContext } from "react";
import type { BotShape } from "./bot-shapes";

/** Each Supervisor's avatar shape by its container ID, for bot mentions and their chips. */
export const BotShapeContext = createContext<ReadonlyMap<string, BotShape>>(new Map());
