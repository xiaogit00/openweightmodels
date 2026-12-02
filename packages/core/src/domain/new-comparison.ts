/** Creation rules shared by the New Comparison form and its tests. */

/** Two to four Models, counting the author-supplied Model when there is one. */
export const DEFAULT_MAX_MODELS = 4;
export const MIN_MODELS = 2;

export type SelectableModel = {
  id: string;
  slug: string;
  displayName: string;
  etaSeconds: number;
};

/** Server and form both derive the Model cap from the same env value. */
export function resolveMaxModels(value: string | number | null | undefined): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_MODELS;
}

function normalise(value: string) {
  return value.trim().toLowerCase();
}

/**
 * Front-matter `model:` may name a registry slug or a display name. An
 * unrecognised value returns null so the form can prompt the author to pick.
 */
export function matchModelFromFrontMatter<T extends SelectableModel>(
  value: string | null | undefined,
  models: readonly T[],
): T | null {
  const key = normalise(value ?? '');
  if (!key) return null;
  return (
    models.find(
      (model) =>
        normalise(model.slug) === key || normalise(model.displayName) === key,
    ) ?? null
  );
}

/**
 * An exporter header names a vendor, not a version. Match it against the
 * registry's display names and slugs; the caller pre-selects only an exact
 * single match and otherwise hints that the author must choose.
 */
export function matchVendorModels<T extends SelectableModel>(
  vendor: string | null | undefined,
  models: readonly T[],
): T[] {
  const key = normalise(vendor ?? '');
  if (!key) return [];
  return models.filter(
    (model) =>
      normalise(model.displayName).startsWith(key) ||
      normalise(model.slug).startsWith(key),
  );
}

/**
 * A Model is disabled when it is the author-supplied Model (which cannot be
 * removed from the peer set) or when the cap is full and it is not selected.
 * Selected tiles stay clickable at the cap so the author can deselect.
 */
export function modelDisabled(
  modelId: string,
  authorModelId: string | null,
  modelIds: readonly string[],
  maxModels = DEFAULT_MAX_MODELS,
) {
  if (modelId === authorModelId) return true;
  return !modelIds.includes(modelId) && modelIds.length >= maxModels;
}

export function toggleModel(
  modelId: string,
  authorModelId: string | null,
  modelIds: readonly string[],
  maxModels = DEFAULT_MAX_MODELS,
): string[] {
  if (modelId === authorModelId) return [...modelIds];
  if (modelIds.includes(modelId)) {
    return modelIds.filter((id) => id !== modelId);
  }
  if (modelIds.length >= maxModels) return [...modelIds];
  return [...modelIds, modelId];
}
