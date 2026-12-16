/**
 * A choice's label where the app marks it "Recommended" itself: the agent's own trailing
 * "(Recommended)" left out, so the word is said once.
 */
export function withoutRecommended(label: string): string {
  return label.replace(/\s*\(recommended\)\s*$/i, "") || label;
}
