/** Creation rules shared by the New Comparison form and its tests. */

import { estimateConversationCalls } from './conversation-import';
import { MAX_PROMPT_CHARS } from './upload';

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

export type ScheduleEstimate = {
  ready: boolean;
  hint: string;
};

export type AuthorSource = 'upload' | 'write';

/**
 * Ticket 01 keeps the existing creation paths: an uploaded or pasted reply is
 * always present, and its Model is part of the peer set. `modelIds` is the full
 * ordered set and includes the author-supplied Model.
 */
export function describeSchedule(input: {
  /** Which tab supplies the author's replies. Defaults to the upload tab. */
  authorSource?: AuthorSource;
  hasFile: boolean;
  /** Whether the "Write a prompt" tab has a pasted reply. */
  hasAuthorOutput?: boolean;
  authorModelId: string | null;
  modelIds: readonly string[];
  maxModels?: number;
  prompt: string;
  /** A Conversation replays every Turn for every generated Model. */
  turnCount?: number;
  models: readonly SelectableModel[];
}): ScheduleEstimate {
  const authorSource = input.authorSource ?? 'upload';
  if (authorSource === 'upload' && !input.hasFile) {
    return { ready: false, hint: 'Upload a conversation to continue' };
  }
  if (authorSource === 'write' && !input.hasAuthorOutput) {
    return { ready: false, hint: 'Paste the reply to continue' };
  }
  if (!input.authorModelId) {
    return { ready: false, hint: 'Pick the model that wrote it' };
  }
  const peers = new Set(input.modelIds);
  peers.add(input.authorModelId);
  if (peers.size < MIN_MODELS) {
    return { ready: false, hint: 'Choose at least two models to compare' };
  }
  const maxModels = input.maxModels ?? DEFAULT_MAX_MODELS;
  if (peers.size > maxModels) {
    return { ready: false, hint: `Choose at most ${maxModels} models to compare` };
  }

  const prompt = input.prompt.trim();
  if (!prompt) {
    return { ready: false, hint: 'Add a prompt to schedule' };
  }
  if (prompt.length > MAX_PROMPT_CHARS) {
    return {
      ready: false,
      hint: `Prompts are limited to ${MAX_PROMPT_CHARS.toLocaleString('en-US')} characters`,
    };
  }

  const selected = input.models.filter((model) => peers.has(model.id));
  const generatedCount = [...peers].filter((id) => id !== input.authorModelId).length;
  const calls = estimateConversationCalls(input.turnCount ?? 1, generatedCount);
  const slowestEtaSeconds = Math.max(0, ...selected.map((model) => model.etaSeconds));
  const callLabel = calls === 1 ? 'hosted API call' : 'hosted API calls';

  return {
    ready: true,
    hint: `${calls} ${callLabel} · ~${slowestEtaSeconds}s`,
  };
}
