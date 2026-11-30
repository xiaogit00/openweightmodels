/**
 * Adds enough published Comparisons to the isolated E2E database to exercise
 * Board pagination (48 per page). Runs after the deterministic dev seed.
 */
import { uuidv7 } from 'uuidv7';
import {
  PRESET_CATEGORIES,
  categories,
  closeDb,
  comparisonCategories,
  comparisons,
  getDb,
  jobs,
  models,
  responses,
  turns,
  users,
} from '@owm/core';

const COUNT = 56;

async function main() {
  const db = getDb();
  const userRows = await db.select({ id: users.id }).from(users);
  const modelRows = await db.select({ id: models.id, slug: models.slug }).from(models);
  const categoryRows = await db
    .select({ id: categories.id, slug: categories.slug })
    .from(categories);

  if (!userRows.length || modelRows.length < 2) {
    throw new Error('[e2e] seed the database before adding Board pagination fixtures');
  }
  const presetSlugs = new Set(categoryRows.map((row) => row.slug));
  const presetCatalog = new Set<string>(
    PRESET_CATEGORIES.map((preset) => preset.slug),
  );
  if (![...presetCatalog].every((slug) => presetSlugs.has(slug))) {
    throw new Error('[e2e] the preset Categories are missing from the database');
  }
  const presetRows = categoryRows.filter((row) => presetCatalog.has(row.slug));

  const now = Date.now();
  const comparisonRows: Array<typeof comparisons.$inferInsert> = [];
  const turnRows: Array<typeof turns.$inferInsert> = [];
  const jobRows: Array<typeof jobs.$inferInsert> = [];
  const responseRows: Array<typeof responses.$inferInsert> = [];
  const categoryJoinRows: Array<typeof comparisonCategories.$inferInsert> = [];

  for (let index = 0; index < COUNT; index += 1) {
    const comparisonId = uuidv7();
    const turnId = uuidv7();
    const jobId = uuidv7();
    const author = userRows[index % userRows.length]!;
    const authorModel = modelRows[index % modelRows.length]!;
    const generatedModel = modelRows[(index + 1) % modelRows.length]!;
    const publishedAt = new Date(now - index * 60_000);
    const category = presetRows[index % presetRows.length]!;
    const title = `Board fixture ${String(index + 1).padStart(2, '0')}`;

    comparisonRows.push({
      id: comparisonId,
      authorId: author.id,
      title,
      prompt: `${title}: explain the trade-offs of a bounded queue.`,
      effort: ((index % 3) + 1) as 1 | 2 | 3,
      status: 'published',
      publishedAt,
      createdAt: publishedAt,
      commentCount: index % 7,
      annotationCount: index % 4,
    });
    categoryJoinRows.push({
      comparisonId,
      categoryId: category.id,
      position: 0,
    });
    turnRows.push({
      id: turnId,
      comparisonId,
      position: 0,
      prompt: `${title}: explain the trade-offs of a bounded queue.`,
    });
    jobRows.push({ id: jobId, comparisonId, status: 'ready', finishedAt: publishedAt });
    responseRows.push(
      {
        id: uuidv7(),
        comparisonId,
        turnId,
        modelId: authorModel.id,
        source: 'author',
        modelPosition: 0,
        contentMd: `${title}: the supplied answer explains the bounded queue and its backpressure.`,
        tokens: 42 + index,
        latencyMs: 0,
        status: 'done',
        finishedAt: publishedAt,
      },
      {
        id: uuidv7(),
        comparisonId,
        turnId,
        jobId,
        modelId: generatedModel.id,
        source: 'platform',
        modelPosition: 1,
        contentMd: `${title}: the generated answer compares a ring buffer with a channel.`,
        tokens: 64 + index,
        latencyMs: 900 + index,
        status: 'done',
        finishedAt: publishedAt,
      },
    );
  }

  await db.transaction(async (tx) => {
    await tx.insert(comparisons).values(comparisonRows);
    await tx.insert(comparisonCategories).values(categoryJoinRows);
    await tx.insert(turns).values(turnRows);
    await tx.insert(jobs).values(jobRows);
    await tx.insert(responses).values(responseRows);
  });

  console.log(`[e2e] added ${COUNT} published Board fixtures`);
}

main()
  .then(closeDb)
  .catch(async (error) => {
    console.error(error);
    await closeDb();
    process.exit(1);
  });
