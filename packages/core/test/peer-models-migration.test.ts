import { afterAll, describe, expect, it } from 'vitest';
import postgres from 'postgres';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { uuidv7 } from 'uuidv7';
import { servicesAvailable } from './index';

const available = await servicesAvailable();
const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));

function statements(tag: string) {
  return readFileSync(`${migrations}${tag}`, 'utf8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter(Boolean);
}

const temporaryDatabases: string[] = [];

afterAll(async () => {
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = '/postgres';
  const admin = postgres(url.toString(), { max: 1, onnotice: () => {} });
  for (const database of temporaryDatabases) {
    await admin.unsafe(`drop database if exists "${database}" with (force)`);
  }
  await admin.end({ timeout: 5 });
});

async function temporaryDatabase() {
  const url = new URL(process.env.DATABASE_URL!);
  const database = `owm_peers_${uuidv7().replace(/-/g, '').slice(-12)}`;
  url.pathname = '/postgres';
  const admin = postgres(url.toString(), { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database "${database}"`);
  temporaryDatabases.push(database);
  const target = new URL(process.env.DATABASE_URL!);
  target.pathname = `/${database}`;
  return postgres(target.toString(), { max: 1, onnotice: () => {} });
}

const before = [
  '0000_marvelous_paladin.sql',
  '0001_fuzzy_tag.sql',
  '0002_modern_lucky_pierre.sql',
  '0003_shallow_odin.sql',
  '0004_chilly_living_mummy.sql',
  '0005_stiff_mandroid.sql',
  '0006_damp_baron_strucker.sql',
  '0007_sleepy_venus.sql',
  '0008_community_categories.sql',
  '0009_pending_categories.sql',
];

describe.skipIf(!available)('peer-model migration', () => {
  it('backfills source and model_position from the old Base and Challenger rows', async () => {
    const sql = await temporaryDatabase();
    try {
      for (const tag of before) {
        for (const statement of statements(tag)) await sql.unsafe(statement);
      }

      const userId = uuidv7();
      const authorModelId = uuidv7();
      const firstGeneratedId = uuidv7();
      const secondGeneratedId = uuidv7();
      const comparisonId = uuidv7();
      const turnOne = uuidv7();
      const turnTwo = uuidv7();

      await sql`insert into users (id, handle) values (${userId}, ${'legacy-reader'})`;
      for (const [id, slug] of [
        [authorModelId, 'legacy-author'],
        [firstGeneratedId, 'legacy-first'],
        [secondGeneratedId, 'legacy-second'],
      ] as const) {
        await sql`
          insert into models (id, slug, display_name, monogram, provider)
          values (${id}, ${slug}, ${slug}, ${'LM'}, ${'mock'})
        `;
      }
      await sql`
        insert into comparisons (id, author_id, title, prompt, base_model_id, status)
        values (${comparisonId}, ${userId}, ${'Legacy comparison'}, ${'Explain the queue.'}, ${authorModelId}, ${'published'})
      `;
      await sql`
        insert into turns (id, comparison_id, position, prompt) values
          (${turnOne}, ${comparisonId}, 0, ${'First question'}),
          (${turnTwo}, ${comparisonId}, 1, ${'Second question'})
      `;

      // The old Base settled first; the second Challenger's earliest Response
      // came before the first's, and that is the order the migration must keep.
      const writeResponse = async (
        turnId: string,
        modelId: string,
        isBase: boolean,
        createdAt: string,
      ) => {
        await sql`
          insert into responses (id, comparison_id, turn_id, model_id, is_base, status, content_md, created_at)
          values (${uuidv7()}, ${comparisonId}, ${turnId}, ${modelId}, ${isBase}, ${'done'}, ${'answer'}, ${createdAt})
        `;
      };
      await writeResponse(turnOne, authorModelId, true, '2026-01-01T00:00:00Z');
      await writeResponse(turnTwo, authorModelId, true, '2026-01-01T00:00:00Z');
      await writeResponse(turnOne, firstGeneratedId, false, '2026-01-01T00:01:00Z');
      await writeResponse(turnOne, secondGeneratedId, false, '2026-01-01T00:00:30Z');
      await writeResponse(turnTwo, secondGeneratedId, false, '2026-01-01T00:02:00Z');

      for (const statement of statements('0010_peer_models.sql')) {
        await sql.unsafe(statement);
      }

      const rows = await sql<
        { model_id: string; source: string; model_position: number }[]
      >`
        select distinct model_id, source, model_position
        from responses
        order by model_position
      `;
      expect(rows).toEqual([
        { model_id: authorModelId, source: 'author', model_position: 0 },
        { model_id: secondGeneratedId, source: 'platform', model_position: 1 },
        { model_id: firstGeneratedId, source: 'platform', model_position: 2 },
      ]);

      const dropped = await sql`
        select table_name, column_name
        from information_schema.columns
        where (table_name = 'comparisons' and column_name = 'base_model_id')
           or (table_name = 'responses' and column_name = 'is_base')
      `;
      expect(dropped).toHaveLength(0);

      const index = await sql`
        select indexname from pg_indexes
        where indexname = 'responses_one_author_per_turn_unique'
      `;
      expect(index).toHaveLength(1);
    } finally {
      await sql.end({ timeout: 5 });
    }
  });
});
