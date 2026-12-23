/**
 * A working row's accessible name, with what the turn says it is doing when it says. The row is a
 * status, but its words are hidden from screen readers, so a change of step renames it quietly
 * rather than being announced every time a tool starts.
 */
export function workingLabel(label: string | undefined) {
  return label ? "Agent is working: " + label : "Agent is working";
}
