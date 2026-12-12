const COLORS = ["#c2410c", "#2563eb", "#0f766e", "#7c3aed", "#b45309", "#be185d", "#4d7c0f"];

/** Keep a member recognizable even when their photo is missing or fails to load. */
export function memberPhoto(id: string, image?: string | null) {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return {
    src: image?.startsWith("https://") ? image : null,
    backgroundColor: COLORS[Math.abs(hash) % COLORS.length],
  };
}
