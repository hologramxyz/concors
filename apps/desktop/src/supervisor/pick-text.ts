/** A paragraph that is only the Supervisor's pick, as its status message writes one. */
const PICK_PARAGRAPH = /^My pick: (\S.*)$/;

/**
 * A status message's text in its parts: the Supervisor's pick, which the daemon writes as a
 * paragraph of its own ("My pick: allow"), and the Markdown around it, kept whole between picks.
 */
export function answerParts(text: string): { text: string; pick?: string }[] {
  const parts: { text: string; pick?: string }[] = [];
  for (const block of text.split(/\n\s*\n/)) {
    const pick = PICK_PARAGRAPH.exec(block.trim())?.[1];
    const last = parts.at(-1);
    if (pick) parts.push({ text: block, pick });
    else if (last && !last.pick) last.text += `\n\n${block}`;
    else parts.push({ text: block });
  }
  return parts;
}
