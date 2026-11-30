import { eq, inArray } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { getDb } from '../src/db/client';
import {
  categories,
  comparisonCategories,
  comparisons,
  jobs,
  models,
  responses,
  turns,
  users,
} from '../src/db/schema';
import { categorySlug } from '../src/domain/categories';
import type { ComparisonStatus, ResponseStatus } from '../src/domain/types';

export type FixtureTurn = {
  prompt: string;
  authorOutput: string;
};

export type FixtureOptions = {
  /** Number of generated Model Runs. Defaults to 1. */
  generated?: number;
  /** A multi-Turn script. Defaults to a single Turn using `prompt`. */
  turns?: FixtureTurn[];
  /** First Turn's Prompt when `turns` is omitted. */
  prompt?: string;
  comparisonStatus?: ComparisonStatus;
  runStatus?: ResponseStatus;
  attempt?: number;
  /** Shared title prefix so a list query can find only this fixture's rows. */
  titlePrefix?: string;
  publishedAt?: Date;
  createdAt?: Date;
  commentCount?: number;
  annotationCount?: number;
  categories?: string[];
  effort?: 1 | 2 | 3;
  /** Provider registered on the fixture Models. Defaults to the mock provider. */
  provider?: string;
  /** Optional OpenAI-compatible endpoint used by integration tests. */
  apiBase?: string | null;
  /** Provider model identifier the adapter should send. Defaults to null. */
  apiModelId?: string | null;
  /** Per-generated-Model provider identifiers, in creation order. */
  generatedApiModelIds?: Array<string | null>;
  /**
   * Attach this Comparison to an existing account instead of creating a
   * throwaway author. The caller owns that account's cleanup.
   */
  authorId?: string;
  authorHandle?: string;
};

/**
 * Creates a signed-in user that owns nothing, for permission and voting tests.
 */
export async function createUserFixture(
  options: { role?: 'user' | 'admin'; email?: string | null; handle?: string | null } = {},
) {
  const db = getDb();
  const tag = uuidv7().replace(/-/g, '').slice(-10);
  const [user] = await db
    .insert(users)
    .values({
      id: uuidv7(),
      handle: options.handle === undefined ? `reader-${tag}` : options.handle,
      email: options.email ?? null,
      role: options.role ?? 'user',
    })
    .returning();
  if (!user) throw new Error('fixture user was not inserted');

  return {
    id: user.id,
    handle: user.handle,
    email: user.email,
    async cleanup() {
      await db.delete(users).where(eq(users.id, user.id));
    },
  };
}

/**
 * Creates one Comparison with one Job and its generated Model Runs, using
 * Models owned by the fixture so tests never depend on the dev seed.
 */
export async function createJobFixture(options: FixtureOptions = {}) {
  const db = getDb();
  const generated = options.generated ?? 1;
  const tag = uuidv7().replace(/-/g, '').slice(-10);

  const modelRow = (
    slug: string,
    displayName: string,
    monogram: string,
    apiModelId: string | null = options.apiModelId ?? null,
  ) => ({
    id: uuidv7(),
    slug,
    displayName,
    monogram,
    provider: options.provider ?? 'mock',
    apiBase: options.apiBase ?? null,
    apiModelId,
  });

  const modelRows = await db
    .insert(models)
    .values([
      modelRow(`fixture-author-${tag}`, `Fixture Author ${tag}`, 'FA'),
      ...Array.from({ length: generated }, (_, index) =>
        modelRow(
          `fixture-generated-${index}-${tag}`,
          `Fixture Generated ${index + 1} ${tag}`,
          'FG',
          options.generatedApiModelIds?.[index] ?? options.apiModelId ?? null,
        ),
      ),
    ])
    .returning();

  const authorModel = modelRows.find((row) => row.slug === `fixture-author-${tag}`);
  const generatedModels = modelRows
    .filter((row) => row.slug !== `fixture-author-${tag}`)
    .sort((a, b) => a.slug.localeCompare(b.slug));
  if (!authorModel) throw new Error('fixture author model was not inserted');
  const userId = options.authorId ?? uuidv7();
  const comparisonId = uuidv7();
  const jobId = uuidv7();
  const turnInputs = options.turns ?? [
    {
      prompt: options.prompt ?? 'Explain a sliding-window rate limiter with Go code.',
      authorOutput: 'A base answer, frozen at scheduling time.',
    },
  ];
  const turnIds = turnInputs.map(() => uuidv7());
  const handle = options.authorHandle ?? `fixture-${tag}`;

  if (!options.authorId) {
    await db.insert(users).values({ id: userId, handle });
  }
  const status = options.comparisonStatus ?? 'generating';
  await db.insert(comparisons).values({
    id: comparisonId,
    authorId: userId,
    title: `${options.titlePrefix ?? 'Fixture comparison'} ${tag}`,
    prompt: turnInputs[0]!.prompt,
    effort: options.effort ?? 1,
    status,
    createdAt: options.createdAt,
    publishedAt:
      options.publishedAt ?? (status === 'published' ? new Date() : null),
    commentCount: options.commentCount ?? 0,
    annotationCount: options.annotationCount ?? 0,
  });

  for (const [position, name] of (options.categories ?? ['Coding']).entries()) {
    const slug = categorySlug(name);
    let [category] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.slug, slug))
      .limit(1);
    if (!category) {
      [category] = await db
        .insert(categories)
        .values({
          id: uuidv7(),
          slug,
          displayName: name,
          featured: false,
          createdBy: userId,
        })
        .onConflictDoNothing({ target: categories.slug })
        .returning({ id: categories.id });
      if (!category) {
        [category] = await db
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.slug, slug))
          .limit(1);
      }
    }
    if (!category) throw new Error(`fixture Category ${name} was not inserted`);
    await db.insert(comparisonCategories).values({
      comparisonId,
      categoryId: category.id,
      position,
    });
  }
  await db.insert(jobs).values({ id: jobId, comparisonId, status: 'scheduled' });
  await db.insert(turns).values(
    turnInputs.map((turn, position) => ({
      id: turnIds[position]!,
      comparisonId,
      position,
      prompt: turn.prompt,
    })),
  );
  const authorResponseId = uuidv7();
  await db.insert(responses).values(
    turnInputs.map((turn, position) => ({
      id: position === 0 ? authorResponseId : uuidv7(),
      comparisonId,
      turnId: turnIds[position]!,
      modelId: authorModel.id,
      source: 'author' as const,
      modelPosition: 0,
      contentMd: turn.authorOutput,
      tokens: 12,
      latencyMs: 0,
      status: 'done' as const,
      finishedAt: new Date(),
    })),
  );

  const runRows = await db
    .insert(responses)
    .values(
      generatedModels.flatMap((model, modelIndex) =>
        turnIds.map((turnId) => ({
          id: uuidv7(),
          comparisonId,
          turnId,
          jobId,
          modelId: model.id,
          source: 'platform' as const,
          modelPosition: modelIndex + 1,
          status: options.runStatus ?? ('queued' as const),
          attempt: options.attempt ?? 0,
          ...(options.runStatus === 'failed'
            ? { error: 'API timeout', finishedAt: new Date() }
            : {}),
        })),
      ),
    )
    .returning();

  return {
    userId,
    handle,
    comparisonId,
    jobId,
    authorResponseId,
    turnIds,
    authorModelId: authorModel.id,
    authorModelSlug: authorModel.slug,
    generatedModelIds: generatedModels.map((model) => model.id),
    generatedSlugs: generatedModels.map((model) => model.slug),
    runIds: runRows.map((row) => row.id),
    async cleanup() {
      // A fixture-owned author takes every Comparison they created with them;
      // a shared author cannot, so remove this Comparison by id first.
      if (options.authorId) {
        await db.delete(comparisons).where(eq(comparisons.id, comparisonId));
      } else {
        await db.delete(users).where(eq(users.id, userId));
      }
      await db.delete(models).where(inArray(models.id, modelRows.map((row) => row.id)));
    },
  };
}
