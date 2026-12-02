/**
 * The two Comparison sides are a pair of Model slugs. The pair lives in the URL
 * as `?l` and `?r`, and in client state as `left`/`right`; both are kept in the
 * same shape here so the page can move between them without a router round trip.
 *
 * A side can be empty: the right column keeps its add-a-model state when only
 * one Model is visible, and a Comparison can briefly have no visible Models.
 * The two sides never show the same Model.
 */
export type ComparisonSide = 'left' | 'right';

/** The side opposite `side`; the pair always has exactly two. */
export function otherSide(side: ComparisonSide): ComparisonSide {
  return side === 'left' ? 'right' : 'left';
}

export type SidePair = {
  left: string | null;
  right: string | null;
};

/** The raw `?l`, `?r` and legacy `?model` parameters from the page. */
export type SideQuery = {
  l?: string | string[] | null;
  r?: string | string[] | null;
  model?: string | string[] | null;
};

function firstParam(value: string | string[] | null | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function uniqueSlugs(visibleSlugs: readonly string[]): string[] {
  return [...new Set(visibleSlugs)];
}

/** The first visible Model after `slug` in `model_position` order, wrapping. */
function nextVisible(visibleSlugs: readonly string[], slug: string): string | null {
  if (visibleSlugs.length === 0) return null;
  const index = visibleSlugs.indexOf(slug);
  const start = index < 0 ? 0 : index + 1;
  for (let step = 0; step < visibleSlugs.length; step += 1) {
    const candidate = visibleSlugs[(start + step) % visibleSlugs.length];
    if (candidate && candidate !== slug) return candidate;
  }
  return null;
}

/** The default pair: the first visible Model, then the next one. */
export function defaultSides(visibleSlugs: readonly string[]): SidePair {
  const visible = uniqueSlugs(visibleSlugs);
  return { left: visible[0] ?? null, right: visible[1] ?? null };
}

/**
 * Read the URL pair against the Models a reader can actually see. An explicit
 * `?l`/`?r` wins; an unknown or missing side falls back to the legacy `?model`
 * (the right side) and then to the default pair. A legacy link without `?l`
 * opens on the default left, so old links keep their familiar right-hand model.
 */
export function resolveSides(
  query: SideQuery,
  visibleSlugs: readonly string[],
): SidePair {
  const visible = uniqueSlugs(visibleSlugs);
  const available = new Set(visible);
  const valid = (slug: string | null) => (slug && available.has(slug) ? slug : null);

  let left = valid(firstParam(query.l));
  let right = valid(firstParam(query.r));
  const legacy = valid(firstParam(query.model));

  if (left && right) {
    if (left !== right) return { left, right };
    // A duplicated pair is malformed; keep the left and derive the right.
    right = null;
  }

  if (!left && !right) {
    if (!legacy) return defaultSides(visible);
    left = visible[0] ?? null;
    if (left === legacy) right = nextVisible(visible, left);
    else right = legacy;
    return { left, right };
  }

  if (!left) {
    left = visible.find((slug) => slug !== right) ?? null;
  }

  if (!right) {
    if (legacy && legacy !== left) right = legacy;
    else right = nextVisible(visible, left ?? '') ?? null;
  }

  if (right === left) right = nextVisible(visible, left ?? '') ?? null;
  return { left, right };
}

/**
 * Put a Model on one side. Choosing the Model already on the other side swaps
 * the two sides rather than duplicating it.
 */
export function assignSide(pair: SidePair, side: ComparisonSide, slug: string): SidePair {
  if (pair[side] === slug) return pair;
  if (pair[otherSide(side)] === slug) return swapSides(pair);
  return { ...pair, [side]: slug };
}

/** Exchange the two sides. */
export function swapSides(pair: SidePair): SidePair {
  return { left: pair.right, right: pair.left };
}

/**
 * Repair a pair against the Models that are currently visible, after a Replay
 * finishes or a Model is added. Unknown Models fall back to the default pair,
 * the left side is preferred when one side is empty, and duplicate sides are
 * split apart.
 */
export function reconcileSides(
  pair: SidePair,
  visibleSlugs: readonly string[],
): SidePair {
  const visible = uniqueSlugs(visibleSlugs);
  const available = new Set(visible);
  let left = pair.left && available.has(pair.left) ? pair.left : null;
  let right = pair.right && available.has(pair.right) ? pair.right : null;

  if (left && right === left) right = null;

  if (!left) {
    left = visible.find((slug) => slug !== right) ?? visible[0] ?? null;
  }
  if (right === left) right = null;
  if (!right && left) {
    right = visible.find((slug) => slug !== left) ?? null;
  }

  return { left, right };
}
