export function clampCaret(text: string, offset: number) {
  const position = Math.min(offset, text.length);
  const before = text.charCodeAt(position - 1);
  const after = text.charCodeAt(position);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff
    ? position - 1
    : position;
}
