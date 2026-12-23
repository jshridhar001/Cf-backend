type SizeRange = { min: number; max: number };

const NUMBER = "(\\d+(?:\\.\\d+)?)";
const UNIT = "\\s*(?:mm)?";
const BELOW = new RegExp(`^(?:below|under|<)\\s*${NUMBER}${UNIT}$`, "i");
const ABOVE = new RegExp(`^(?:above|over|>)\\s*${NUMBER}${UNIT}$`, "i");
const BETWEEN = new RegExp(`^${NUMBER}${UNIT}\\s*(?:-|–|to)\\s*${NUMBER}${UNIT}$`, "i");

/** Reads names like "Below 50", "40-50" and "Above 50". Other names have no known range. */
function parseSizeRange(name: string): SizeRange | null {
  const text = name.trim();
  const below = BELOW.exec(text);
  if (below) return { min: 0, max: Number(below[1]) };
  const above = ABOVE.exec(text);
  if (above) return { min: Number(above[1]), max: Number.POSITIVE_INFINITY };
  const between = BETWEEN.exec(text);
  if (between) return { min: Number(between[1]), max: Number(between[2]) };
  return null;
}

/** Ranges that only share an endpoint, such as "40-50" and "Above 50", do not overlap. */
export function tuberSizesOverlap(left: string, right: string) {
  const a = parseSizeRange(left);
  const b = parseSizeRange(right);
  return a !== null && b !== null && a.min < b.max && b.min < a.max;
}

/** The first two sizes on a strip that would count the same tubers twice. */
export function findOverlappingTuberSizes(names: string[]): [string, string] | null {
  for (const [index, left] of names.entries()) {
    const right = names.slice(index + 1).find((name) => tuberSizesOverlap(left, name));
    if (right !== undefined) return [left, right];
  }
  return null;
}
