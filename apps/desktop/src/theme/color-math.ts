/** Theme colors are schema-validated six/eight-digit hex values. */
function rgb(color: string): [number, number, number] {
  return [
    parseInt(color.slice(1, 3), 16),
    parseInt(color.slice(3, 5), 16),
    parseInt(color.slice(5, 7), 16),
  ];
}

export function mixColor(color: string, toward: string, amount: number): string {
  const target = rgb(toward);
  return `#${rgb(color)
    .map((channel, index) =>
      Math.round(channel + (target[index as 0 | 1 | 2] - channel) * amount)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

export function opaqueColor(color: string, background: string): string {
  return color.length === 9
    ? mixColor(background, color, parseInt(color.slice(7), 16) / 255)
    : color;
}

function luminance(color: string): number {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb(color);
  return linear(r) * 0.2126 + linear(g) * 0.7152 + linear(b) * 0.0722;
}

export function contrastRatio(color: string, background: string): number {
  const a = luminance(opaqueColor(color, background));
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * How strongly `text` reads on `background` to the eye: the lightness contrast Lc of APCA (0.0.98G,
 * the constants of its public W3 version), as a size from 0 to about 106. Unlike the ratio above it
 * knows that light on dark and dark on light do not look alike.
 */
export function perceivedContrast(text: string, background: string): number {
  const lightness = (color: string) => {
    const [r, g, b] = rgb(color).map((channel) => (channel / 255) ** 2.4) as [
      number,
      number,
      number,
    ];
    const y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
    return y > 0.022 ? y : y + (0.022 - y) ** 1.414;
  };
  const [front, back] = [lightness(opaqueColor(text, background)), lightness(background)];
  if (Math.abs(back - front) < 0.0005) return 0;
  const contrast =
    back > front
      ? (back ** 0.56 - front ** 0.57) * 1.14 - 0.027
      : (front ** 0.62 - back ** 0.65) * 1.14 - 0.027;
  return contrast < 0.073 ? 0 : contrast * 100;
}

/** Adjust derived colors only; explicit terminal overrides remain untouched. */
export function readableColor(color: string, background: string): string {
  const opaque = opaqueColor(color, background);
  if (contrastRatio(opaque, background) >= 4.5) return opaque;
  const target =
    contrastRatio("#000000", background) > contrastRatio("#ffffff", background)
      ? "#000000"
      : "#ffffff";
  for (let step = 1; step <= 100; step++) {
    const candidate = mixColor(opaque, target, step / 100);
    if (contrastRatio(candidate, background) >= 4.5) return candidate;
  }
  return target;
}
