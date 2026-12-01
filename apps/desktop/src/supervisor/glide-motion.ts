/** How the Supervisor's avatar glides between Chat and Kanban (see `useKanbanGlide`). */

/** As the sidebar and the Overview panel move (styles.css): 240ms on the same curve. */
export const MOVE = { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" } as const;

/** One glide: where the avatar starts and lands, in the window. */
export interface Glide {
  from: DOMRect;
  to: DOMRect;
  /** The view leaving, kept on screen while it fades out. */
  leaving: "chat" | "kanban";
}
