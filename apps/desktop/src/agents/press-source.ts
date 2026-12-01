/**
 * Which control was pressed and how, for the daemon's log of what dismissed a request: a mouse or
 * pen click, or a press with no pointer (a key, or an accessibility action), or one made by a
 * script rather than the person.
 */
export function pressSource(
  event: { detail: number; isTrusted: boolean; nativeEvent: Event },
  control: string,
) {
  const pointer =
    "pointerType" in event.nativeEvent ? String(event.nativeEvent.pointerType || "") : "";
  const how = !event.isTrusted
    ? "made by a script"
    : event.detail === 0
      ? "a key or accessibility press"
      : `${pointer || "mouse"} click`;
  return `${control}, ${how}`.slice(0, 200);
}
