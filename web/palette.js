/* Rose palette shared by the picker, the shader and the archive.
 *
 * ``hue``/``sat``/``val`` are shader parameters, not CSS colours: the shader
 * keeps the per-particle lightness variation of the original rose and remaps
 * its hue. Red is the original and is rendered without any remapping, so a
 * gift created before the palette existed looks exactly as it always did.
 */

export const ROSE_PALETTE = [
  { key: "red", label: "красный", hex: "#ff2e52", hue: 0.978, sat: 1.0, val: 1.0 },
  { key: "pink", label: "розовый", hex: "#ff8fb8", hue: 0.938, sat: 0.55, val: 1.02 },
  { key: "white", label: "белый", hex: "#f6eef0", hue: 0.95, sat: 0.08, val: 1.2 },
  { key: "blue", label: "синий", hex: "#5f8dff", hue: 0.61, sat: 0.95, val: 0.92 },
  { key: "purple", label: "фиолетовый", hex: "#a86bff", hue: 0.752, sat: 0.88, val: 1.0 },
  { key: "gold", label: "золотой", hex: "#ffc65c", hue: 0.108, sat: 0.88, val: 1.18 },
];

export const DEFAULT_COLOR = "red";

const BY_KEY = new Map(ROSE_PALETTE.map((entry) => [entry.key, entry]));

const FEMININE = {
  red: "красная",
  pink: "розовая",
  white: "белая",
  blue: "синяя",
  purple: "фиолетовая",
  gold: "золотая",
};

export function paletteEntry(key) {
  const clean = String(key || "").trim().toLowerCase();
  return BY_KEY.get(clean) || BY_KEY.get(DEFAULT_COLOR);
}

export function paletteKey(key) {
  return paletteEntry(key).key;
}

/** Feminine form for phrases like «синяя роза». */
export function roseColorName(key) {
  return FEMININE[paletteKey(key)] || paletteEntry(key).label;
}

/** Merge the server palette (labels/hex may change) with local tint values. */
export function paletteFromConfig(colors) {
  if (!Array.isArray(colors) || !colors.length) return ROSE_PALETTE.slice();
  const merged = [];
  for (const item of colors) {
    const base = BY_KEY.get(String(item && item.key || "").trim().toLowerCase());
    if (!base) continue;
    merged.push({
      ...base,
      label: item.label || base.label,
      hex: item.hex || base.hex,
    });
  }
  return merged.length ? merged : ROSE_PALETTE.slice();
}
