import type { ComparisonBundle } from '@owm/core';
import {
  buildBlocks,
  type Block,
  type ResponseSource,
  type ResponseStatus,
  type WeightClassMetadata,
} from '@owm/core/client';

/**
 * Browser projection of one Comparison response. Defined here so the page
 * render and the author-only resync share a shape without the server importing
 * a client component for a type.
 */
export type ComparisonResponseView = {
  id: string;
  jobId: string | null;
  source: ResponseSource;
  modelPosition: number;
  contentMd: string;
  tokens: number;
  latencyMs: number | null;
  status: ResponseStatus;
  error: string | null;
  model: {
    slug: string;
    name: string;
    monogram: string;
    avatarUrl: string | null;
  } & WeightClassMetadata;
  turn: { id: string; position: number; prompt: string };
  blocks: Block[];
};

const PENDING_STATUSES = new Set<ResponseStatus>(['queued', 'calling', 'streaming']);

/**
 * Which generated Models are in the middle of a Replay. A reader only sees a
 * Model once it has a finished Turn, so it can only be marked in progress from
 * then on; the Author sees the whole Replay as soon as it is queued. A failed
 * Turn pauses the Replay, so the marker waits for Retry.
 */
export function modelsWithReplayInProgress(
  responses: ReadonlyArray<
    Pick<ComparisonResponseView, 'source' | 'status' | 'model'>
  >,
  options: { includeModelsWithoutDoneTurn?: boolean } = {},
): Set<string> {
  const done = new Set<string>();
  const pending = new Set<string>();
  const failed = new Set<string>();
  for (const response of responses) {
    if (response.source === 'author') continue;
    if (response.status === 'done') done.add(response.model.slug);
    else if (PENDING_STATUSES.has(response.status)) pending.add(response.model.slug);
    else if (response.status === 'failed') failed.add(response.model.slug);
  }
  return new Set(
    [...pending].filter(
      (slug) =>
        !failed.has(slug) &&
        (options.includeModelsWithoutDoneTurn || done.has(slug)),
    ),
  );
}

/**
 * The browser's Model shape for a response header or menu row. Shared by the
 * server projection and the optimistic queue added after "Add model".
 */
export function toResponseViewModel(
  model: {
    slug: string;
    displayName: string;
    monogram: string;
    avatarUrl: string | null;
  } & WeightClassMetadata,
): ComparisonResponseView['model'] {
  return {
    slug: model.slug,
    name: model.displayName,
    monogram: model.monogram,
    avatarUrl: model.avatarUrl,
    weightClass: model.weightClass,
    runSizeGb: model.runSizeGb,
  };
}

/**
 * Server-side projection of a Comparison response for the browser view. Used by
 * both the page render and the author-only resync after a Run settles, so a tab
 * never has to trust partial SSE payloads for its body.
 */
export function toComparisonResponseViews(
  bundle: ComparisonBundle,
): ComparisonResponseView[] {
  const turnMap = new Map(bundle.turns.map((turn) => [turn.id, turn]));
  return bundle.responses.map(({ response, model }) => {
    const turn = turnMap.get(response.turnId);
    return {
      id: response.id,
      jobId: response.jobId,
      source: response.source,
      modelPosition: response.modelPosition,
      contentMd: response.contentMd,
      tokens: response.tokens,
      latencyMs: response.latencyMs,
      status: response.status,
      error: response.error,
      model: toResponseViewModel(model),
      turn: {
        id: response.turnId,
        position: turn?.position ?? 0,
        prompt: turn?.prompt ?? '',
      },
      blocks: response.status === 'done' ? buildBlocks(response.contentMd) : [],
    };
  });
}
