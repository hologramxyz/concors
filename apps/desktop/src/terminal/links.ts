/**
 * A link from a program's output opens only if it is a web address: a terminal shows whatever
 * a program prints, and other schemes (file:, custom app handlers) are not the viewer's to open.
 */
export function openableLink(uri: string): boolean {
  try {
    const { protocol } = new URL(uri);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}
