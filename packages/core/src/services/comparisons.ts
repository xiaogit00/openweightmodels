import { and, count, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { getDb } from '../db/client';
import {
  comparisons,
  jobs,
  models,
  responses,
  turns,
} from '../db/schema';
import type { ComparisonCard } from '../domain/types';
import { MIN_MODELS, resolveMaxModels } from '../domain/new-comparison';
import { parseConversationUpload } from '../domain/conversation-import';
import {
  materialisePendingCategories,
  replaceComparisonCategories,
  resolveCategorySelection,
} from './categories';
import {
  estimateTokens,
  summariseMarkdown,
  validateAuthorOutput,
  validatePrompt,
  validateTitle,
  validateTurnScript,
  type ConversationTurnInput,
} from '../domain/upload';
import { logActivity, logJobEvent } from '../events';
import { getCardById } from '../queries';
import { enqueueRun, removeAutoSkip } from '../queue';
import { conflict, forbidden, notFound, tooMany } from './errors';
import { assertCanWrite } from './identity';
import { finalizeJob, recordRunStatus, stopReplayAt } from './jobs';
import { assertWithinSpendCap } from '../spend';

function clampEffort(value: number) {
  if (!Number.isInteger(value) || value < 1 || value > 3) {
    throw conflict('invalid_effort', 'Effort must be 1, 2 or 3.');
  }
  return value;
}

async function assertQuota(userId: string) {
  const db = getDb();
  const jobsPerHour = Number(process.env.JOBS_PER_HOUR ?? 10);
  const runsPerDay = Number(process.env.RUNS_PER_DAY ?? 50);
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);

  const [jobsRow] = await db
    .select({ total: count() })
    .from(jobs)
    .innerJoin(comparisons, eq(jobs.comparisonId, comparisons.id))
    .where(and(eq(comparisons.authorId, userId), gte(jobs.createdAt, hourAgo)));

  if (Number(jobsRow?.total ?? 0) >= jobsPerHour) {
    throw tooMany(
      `You can schedule ${jobsPerHour} comparisons per hour.`,
      60 * 60,
    );
  }

  const [runsRow] = await db
    .select({ total: count() })
    .from(responses)
    .innerJoin(comparisons, eq(responses.comparisonId, comparisons.id))
    .where(
      and(
        eq(comparisons.authorId, userId),
        eq(responses.source, 'platform'),
        gte(responses.createdAt, dayStart),
      ),
    );

  if (Number(runsRow?.total ?? 0) >= runsPerDay) {
    const nextDay = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    throw tooMany(
      `You have reached today's limit of ${runsPerDay} Runs.`,
      Math.max(1, Math.ceil((nextDay.getTime() - Date.now()) / 1000)),
    );
  }
}

export type CreateComparisonInput = {
  authorId: string;
  /** Upload path: the markdown file and its name. */
  fileName?: string;
  fileText?: string;
  /** Write path: the author-supplied reply, pasted instead of uploaded. */
  authorOutput?: string;
  /**
   * Multi-Turn path: one Prompt and one author-supplied reply per Turn. The
   * import form builds this; the service accepts it so a Replay can be created
   * and exercised end to end.
   */
  turns?: ConversationTurnInput[];
  /** The full ordered peer set: two to four Models. */
  modelIds: string[];
  /** The Model whose replies the Author supplied, when one did. */
  authorModelId?: string;
  prompt: string;
  title: string;
  categories: string[];
  effort: number;
};

export type CreateComparisonResult = {
  id: string;
  jobId: string;
  title: string;
};

type ResolvedConversation = {
  turns: ConversationTurnInput[];
  /** The prompt the file carried, if it carried one. */
  prompt: string | null;
  /** Only a file gives a useful default title. */
  titleFromFile: string | null;
};

function resolveConversation(input: CreateComparisonInput): ResolvedConversation {
  if (input.turns !== undefined) {
    // Validation happens after the form's headline Prompt has filled an empty
    // first Turn, so `prompt` can stand in for a source that carried none.
    return {
      turns: input.turns,
      prompt: null,
      titleFromFile: null,
    };
  }

  if (input.fileText !== undefined) {
    const imported = parseConversationUpload(input.fileText, input.fileName ?? '');
    // An AI Exporter file carries one Prompt per Turn. A legacy or bare
    // markdown file stays a one-Turn Conversation, where the form's Prompt
    // still wins over the file's, matching the pre-Turn behaviour.
    const turns =
      imported.format === 'ai-exporter'
        ? imported.turns
        : [
            {
              prompt: input.prompt || imported.prompt || imported.turns[0]?.prompt || '',
              authorOutput: imported.turns[0]!.authorOutput,
            },
          ];
    return {
      turns,
      prompt: imported.prompt,
      titleFromFile: imported.titleFromFile,
    };
  }

  const supplied = input.authorOutput ?? '';
  return {
    turns: [
      {
        prompt: '',
        authorOutput:
          input.authorModelId || supplied ? validateAuthorOutput(supplied) : '',
      },
    ],
    prompt: null,
    titleFromFile: null,
  };
}

/**
 * A one-Turn Conversation with an explicit Prompt, as supplied by the existing
 * upload and pasted-reply paths. The multi-Turn path brings its own Prompts.
 */
function withHeadlinePrompt(turns: ConversationTurnInput[], prompt: string) {
  return turns.map((turn, index) =>
    index === 0 && !turn.prompt.trim() ? { ...turn, prompt } : turn,
  );
}

export async function createComparison(
  input: CreateComparisonInput,
): Promise<CreateComparisonResult> {
  await assertCanWrite(input.authorId);
  const db = getDb();
  await assertQuota(input.authorId);
  await assertWithinSpendCap();

  const authorModelId = input.authorModelId?.trim() || null;
  const conversation = resolveConversation(input);
  const conversationTurns = validateTurnScript(
    withHeadlinePrompt(
      conversation.turns,
      input.prompt || conversation.prompt || conversation.turns[0]?.prompt || '',
    ),
    { requireAuthorOutput: Boolean(authorModelId) },
  );
  const prompt = conversationTurns[0]!.prompt;
  const title = validateTitle(
    input.title ||
      summariseMarkdown(prompt, 80) ||
      conversation.titleFromFile ||
      'Untitled comparison',
  );
  const selection = await resolveCategorySelection(input.categories);
  const effort = clampEffort(input.effort);
  // The submitted order is what a reader sees. Duplicates are rejected rather
  // than silently collapsed, so the client and server agree on the peer set.
  if (new Set(input.modelIds).size !== input.modelIds.length) {
    throw conflict('duplicate_models', 'Each model can only appear once.');
  }
  const modelIds = input.modelIds;
  const maxModels = resolveMaxModels(process.env.MAX_MODELS);
  const authorSources = [input.fileText, input.turns, input.authorOutput].filter(
    (value) => value !== undefined,
  ).length;
  const hasAuthorContent =
    input.fileText !== undefined ||
    Boolean((input.authorOutput ?? '').trim()) ||
    (input.turns ?? []).some((turn) => Boolean(turn.authorOutput.trim()));

  if (authorSources > 1) {
    throw conflict(
      'author_output_conflict',
      'Provide a file, a pasted reply, or a turn script — not more than one.',
    );
  }
  if (modelIds.length < MIN_MODELS) {
    throw conflict(
      'too_few_models',
      `Choose at least ${MIN_MODELS} models to compare.`,
    );
  }
  if (modelIds.length > maxModels) {
    throw conflict(
      'too_many_models',
      `You can compare at most ${maxModels} models.`,
    );
  }
  if (authorModelId && !modelIds.includes(authorModelId)) {
    throw conflict(
      'author_model_not_selected',
      'The author-supplied model must be one of the selected models.',
    );
  }
  if (!authorModelId && hasAuthorContent) {
    throw conflict(
      'author_model_required',
      'Choose which model supplied the replies you pasted or uploaded.',
    );
  }

  const modelRows = await db
    .select()
    .from(models)
    .where(inArray(models.id, modelIds));
  const modelMap = new Map(modelRows.map((row) => [row.id, row]));
  if (modelIds.some((id) => !modelMap.get(id)?.enabled)) {
    throw conflict('invalid_model', 'One of those models is not available.');
  }

  const comparisonId = uuidv7();
  const jobId = uuidv7();
  const turnIds = conversationTurns.map(() => uuidv7());
  // One Response per Model per Turn. Only the first Turn of each generated
  // Model is enqueued; a successful Run enqueues its own next Turn, so the
  // platform Models run in parallel while each Replay stays in order.
  const platformModelIds = modelIds.filter((id) => id !== authorModelId);
  const platformResponseIds = platformModelIds.map(() =>
    conversationTurns.map(() => uuidv7()),
  );

  await db.transaction(async (tx) => {
    await tx.insert(comparisons).values({
      id: comparisonId,
      authorId: input.authorId,
      title,
      // The first Turn's Prompt is the headline; Turns hold the script.
      prompt,
      pendingCategories: selection.refs.map((category) => category.name),
      effort,
      status: 'generating',
    });

    await tx.insert(jobs).values({
      id: jobId,
      comparisonId,
      status: 'scheduled',
    });

    await tx.insert(turns).values(
      conversationTurns.map((turn, position) => ({
        id: turnIds[position]!,
        comparisonId,
        position,
        prompt: turn.prompt,
      })),
    );

    const authorPosition = authorModelId ? modelIds.indexOf(authorModelId) : -1;
    if (authorModelId) {
      await tx.insert(responses).values(
        conversationTurns.map((turn, position) => ({
          id: uuidv7(),
          comparisonId,
          turnId: turnIds[position]!,
          modelId: authorModelId,
          source: 'author' as const,
          modelPosition: authorPosition,
          contentMd: turn.authorOutput,
          tokens: estimateTokens(turn.authorOutput),
          latencyMs: 0,
          status: 'done' as const,
          finishedAt: new Date(),
        })),
      );
    }

    await tx.insert(responses).values(
      platformModelIds.flatMap((modelId, modelIndex) =>
        conversationTurns.map((_turn, position) => ({
          id: platformResponseIds[modelIndex]![position]!,
          comparisonId,
          turnId: turnIds[position]!,
          jobId,
          modelId,
          source: 'platform' as const,
          modelPosition: modelIds.indexOf(modelId),
          status: 'queued' as const,
        })),
      ),
    );
  });

  await logJobEvent({
    jobId,
    kind: 'job.scheduled',
    payload: {
      comparisonId,
      models: platformModelIds,
      turns: conversationTurns.length,
    },
  });

  await Promise.all(
    platformResponseIds.map((responseIds) => enqueueRun(responseIds[0]!)),
  );

  return { id: comparisonId, jobId, title };
}

export async function publishComparison(id: string, userId: string): Promise<ComparisonCard> {
  await assertCanWrite(userId);
  const db = getDb();
  const [row] = await db
    .select()
    .from(comparisons)
    .where(and(eq(comparisons.id, id), isNull(comparisons.deletedAt)))
    .limit(1);

  if (!row) throw notFound('Comparison not found.');
  if (row.authorId !== userId) throw forbidden('Only the author can publish this comparison.');
  if (row.status === 'published') {
    const card = await getCardById(id);
    if (!card) throw notFound('Comparison not found.');
    return card;
  }
  if (row.status !== 'ready') {
    throw conflict('not_ready', 'Wait until every response has finished or been skipped.');
  }

  const [doneRow] = await db
    .select({ total: count() })
    .from(responses)
    .where(
      and(
        eq(responses.comparisonId, id),
        eq(responses.status, 'done'),
      ),
    );

  if (Number(doneRow?.total ?? 0) < 2) {
    throw conflict(
      'not_enough_responses',
      'Publishing needs at least two finished responses.',
    );
  }

  const published = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(comparisons)
      .set({ status: 'published', publishedAt: new Date() })
      .where(and(eq(comparisons.id, id), eq(comparisons.status, 'ready')))
      .returning({ id: comparisons.id });
    if (!updated) return null;
    // Creation happens on publish, so a draft's pending names become rows only
    // after this transition succeeds. A failed race below rolls this back too.
    await materialisePendingCategories(tx, {
      comparisonId: id,
      authorId: row.authorId,
    });
    return updated;
  });

  if (!published) {
    // Another publish won the race. Treat it as success only if it really
    // published; never report a half-applied transition as done.
    const current = await getCardById(id);
    const [latest] = await db
      .select({ status: comparisons.status })
      .from(comparisons)
      .where(eq(comparisons.id, id))
      .limit(1);
    if (latest?.status === 'published') {
      if (!current) throw notFound('Comparison not found.');
      return current;
    }
    throw conflict('not_ready', 'Wait until every response has finished or been skipped.');
  }

  const card = await getCardById(id);
  if (!card) throw notFound('Comparison not found.');

  await logActivity({
    kind: 'comparison.published',
    actorId: userId,
    comparisonId: id,
    summary: `compared ${card.models[0]?.name ?? 'a model'} vs ${card.models[1]?.name ?? 'a model'}`,
    payload: { card },
  });

  return card;
}

export async function unpublishComparison(id: string, userId: string) {
  await assertCanWrite(userId);
  const db = getDb();
  const row = await requireOwnedComparison(id, userId);
  if (row.status !== 'published') {
    throw conflict('not_published', 'That comparison is not published.');
  }
  await db
    .update(comparisons)
    .set({ status: 'ready', publishedAt: null })
    .where(eq(comparisons.id, id));
}

export async function softDeleteComparison(id: string, userId: string) {
  await assertCanWrite(userId);
  const db = getDb();
  await requireOwnedComparison(id, userId);
  await db.update(comparisons).set({ deletedAt: new Date() }).where(eq(comparisons.id, id));
}

export async function updateComparison(
  id: string,
  userId: string,
  patch: { title?: string; categories?: string[]; effort?: number },
) {
  await assertCanWrite(userId);
  const db = getDb();
  const row = await requireOwnedComparison(id, userId);
  const values: Partial<typeof comparisons.$inferInsert> = {};
  if (patch.title !== undefined) values.title = validateTitle(patch.title);
  if (patch.effort !== undefined) values.effort = clampEffort(patch.effort);

  if (patch.categories === undefined) {
    if (!Object.keys(values).length) return;
    await db.update(comparisons).set(values).where(eq(comparisons.id, id));
    return;
  }

  const selection = await resolveCategorySelection(patch.categories);
  // Only a published Comparison creates Categories immediately. A ready or
  // unpublished draft keeps the selection pending until publish, so an
  // abandoned edit leaves no new community rows behind.
  const live = row.status === 'published';

  await db.transaction(async (tx) => {
    if (live) {
      await replaceComparisonCategories(tx, {
        comparisonId: id,
        authorId: userId,
        refs: selection.refs,
      });
    } else {
      values.pendingCategories = selection.refs.map((category) => category.name);
    }
    if (Object.keys(values).length) {
      await tx.update(comparisons).set(values).where(eq(comparisons.id, id));
    }
  });
}

export type AddModelResult = {
  jobId: string;
  /** The first Turn's Response; later Turns are queued behind it. */
  responseId: string;
  turnCount: number;
  /** Turns × the one new Model. */
  estimatedCalls: number;
  responses: Array<{ id: string; turnId: string; position: number }>;
};

export async function addModel(
  comparisonId: string,
  modelId: string,
  userId: string,
): Promise<AddModelResult> {
  await assertCanWrite(userId);
  const db = getDb();
  await assertWithinSpendCap();
  const row = await requireOwnedComparison(comparisonId, userId);
  if (row.status !== 'ready' && row.status !== 'published') {
    throw conflict('not_ready', 'Wait for the current job before adding a model.');
  }

  const [model] = await db.select().from(models).where(eq(models.id, modelId)).limit(1);
  if (!model?.enabled) throw conflict('invalid_model', 'That model is not available.');

  const existingRows = await db
    .select({
      modelId: responses.modelId,
      status: responses.status,
      modelPosition: responses.modelPosition,
    })
    .from(responses)
    .where(eq(responses.comparisonId, comparisonId));

  // A Model already present in any Turn — including the author-supplied Model —
  // cannot be added again.
  if (existingRows.some((existing) => existing.modelId === modelId)) {
    throw conflict('model_exists', 'That model is already part of this comparison.');
  }

  // A dismissed (skipped) Replay no longer occupies a slot, but its Model stays
  // used for the duplicate check above. The author-supplied Model counts.
  const maxModels = resolveMaxModels(process.env.MAX_MODELS);
  const slotsUsed = new Set(
    existingRows
      .filter((existing) => existing.status !== 'skipped')
      .map((existing) => existing.modelId),
  ).size;
  if (slotsUsed >= maxModels) {
    throw conflict(
      'too_many_models',
      `A comparison can hold at most ${maxModels} models.`,
    );
  }

  // An added Model replays the whole stored Conversation: one queued Response
  // per Turn, with only the first Turn enqueued. A successful Turn enqueues its
  // own successor, exactly as a creation-time Replay does.
  const turnRows = await db
    .select({ id: turns.id, position: turns.position })
    .from(turns)
    .where(eq(turns.comparisonId, comparisonId))
    .orderBy(turns.position);
  if (!turnRows.length) {
    throw conflict('no_turns', 'That comparison has no turns to compare.');
  }

  const modelPosition =
    existingRows.reduce((highest, existing) => Math.max(highest, existing.modelPosition), -1) +
    1;
  const jobId = uuidv7();
  const responseIds = turnRows.map(() => uuidv7());
  const newResponses = turnRows.map((turn, index) => ({
    id: responseIds[index]!,
    turnId: turn.id,
    position: turn.position,
  }));

  await db.transaction(async (tx) => {
    await tx.insert(jobs).values({ id: jobId, comparisonId, status: 'scheduled' });
    await tx.insert(responses).values(
      newResponses.map((response) => ({
        id: response.id,
        comparisonId,
        turnId: response.turnId,
        jobId,
        modelId,
        source: 'platform' as const,
        modelPosition,
        status: 'queued' as const,
      })),
    );
    if (row.status !== 'published') {
      await tx
        .update(comparisons)
        .set({ status: 'generating' })
        .where(eq(comparisons.id, comparisonId));
    }
  });

  await enqueueRun(responseIds[0]!);
  return {
    jobId,
    responseId: responseIds[0]!,
    turnCount: turnRows.length,
    estimatedCalls: turnRows.length,
    responses: newResponses,
  };
}

export async function retryRun(responseId: string, userId: string) {
  await assertCanWrite(userId);
  await assertWithinSpendCap();
  const db = getDb();
  const [response] = await db
    .select()
    .from(responses)
    .where(eq(responses.id, responseId))
    .limit(1);
  if (!response || response.source === 'author') throw notFound('Response not found.');
  const comparison = await requireOwnedComparison(response.comparisonId, userId);
  if (response.status !== 'failed') {
    throw conflict('not_failed', 'Only a failed response can be retried.');
  }

  await db
    .update(responses)
    .set({
      status: 'queued',
      error: null,
      finishedAt: null,
      attempt: response.attempt + 1,
    })
    .where(eq(responses.id, responseId));

  if (comparison.status === 'ready') {
    await db
      .update(comparisons)
      .set({ status: 'generating' })
      .where(eq(comparisons.id, comparison.id));
  }

  if (response.jobId) {
    await recordRunStatus(response, 'queued', {
      tokens: 0,
      attempt: response.attempt + 1,
    });
  }

  // A second failure should get a fresh 24-hour window, not inherit the
  // timer from the attempt that just failed.
  await enqueueRun(responseId);
  await removeAutoSkip(responseId, response.attempt);
}

export async function skipRun(responseId: string, userId: string) {
  await assertCanWrite(userId);
  const db = getDb();
  const [response] = await db
    .select()
    .from(responses)
    .where(eq(responses.id, responseId))
    .limit(1);
  if (!response || response.source === 'author') throw notFound('Response not found.');
  await requireOwnedComparison(response.comparisonId, userId);
  if (response.status !== 'failed' && response.status !== 'queued') {
    throw conflict('not_skippable', 'That response cannot be skipped now.');
  }

  // Skipping stops this Model's Replay: every later Queued Turn is skipped too,
  // so the transcript never answers a conversation that stopped.
  await stopReplayAt(response);

  if (response.jobId) await finalizeJob(response.jobId);
}

export async function requireOwnedComparison(id: string, userId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(comparisons)
    .where(and(eq(comparisons.id, id), isNull(comparisons.deletedAt)))
    .limit(1);
  if (!row) throw notFound('Comparison not found.');
  if (row.authorId !== userId) throw forbidden('Only the author can change this comparison.');
  return row;
}

export async function comparisonExists(id: string) {
  const [row] = await getDb()
    .select({ id: comparisons.id })
    .from(comparisons)
    .where(and(eq(comparisons.id, id), isNull(comparisons.deletedAt)))
    .limit(1);
  return Boolean(row);
}

export function comparisonStatusLabel(status: string) {
  return status === 'generating' ? 'Generating' : status === 'published' ? 'Published' : status;
}

export const comparisonSql = sql;
