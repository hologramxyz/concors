import { createContext } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import type { BotShape } from "./bot-shapes";

/** Each Supervisor's avatar shape by its container ID, for bot mentions and their chips. */
export const BotShapeContext = createContext<ReadonlyMap<string, BotShape>>(new Map());

/**
 * The workspace's Supervisors, for each bot's saved look wherever it is drawn small (cards,
 * mentions, chat rows, owner marks). Null until the workspace is known.
 */
export const BotLooksContext = createContext<Pick<
  WorkspaceSnapshot,
  "supervisor" | "bots" | "supervisorAppearance"
> | null>(null);
