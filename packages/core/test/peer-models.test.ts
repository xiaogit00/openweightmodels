import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  closeDb,
  closeRedis,
  closeRunQueue,
  createComparison,
  DomainError,
  getCardById,
  getComparisonForViewer,
  getJobForAuthor,
  processRun,
  retryRun,
  skipRun,
  UploadValidationError,
} from '../src/index';
import { createJobFixture, removeQueuedRuns, servicesAvailable } from './index';
import { fakeOpenAi, sse } from './fake-openai';

const available = await servicesAvailable();
if (!available) {
  console.warn('[tests] Postgres or Redis is unavailable; peer-model tests skipped');
}

const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.MOCK_DELAY_MS = '0';
  process.env.MOCK_FAIL_ONCE = 'false';
});

afterEach(() => {
  for (const key of ['MOCK_DELAY_MS', 'MOCK_FAIL_ONCE', 'PROVIDER', 'OPENROUTER_API_KEY']) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

afterAll(async () => {
  await closeRunQueue();
  await closeRedis();
  await closeDb();
});

async function errorCode(action: () => Promise<unknown>) {
  try {
    await action();
    return null;
  } catch (error) {
    if (error instanceof DomainError || error instanceof UploadValidationError) {
      return error.code;
    }
    throw error;
  }
}

const script = [
  { prompt: 'First question', authorOutput: 'SUPPLIED ONE' },
  { prompt: 'Second question', authorOutput: 'SUPPLIED TWO' },
];

describe.skipIf(!available)('peer Models', () => {
  it('calls a generated first Model and replays its own history', async () => {
    const providerServer = await fakeOpenAi((request) => ({
      status: 200,
      contentType: 'text/event-stream',
      body: sse(
        JSON.stringify({
          choices: [
            {
              delta: { content: `answer from ${String(request.body.model)}` },
            },
          ],
        }),
        JSON.stringify({ usage: { completion_tokens: 3 } }),
        '[DONE]',
      ),
    }));
    process.env.PROVIDER = 'openrouter';
    process.env.OPENROUTER_API_KEY = 'test-key';

    const fixture = await createJobFixture({
      generated: 1,
      provider: 'openrouter',
      apiBase: providerServer.baseUrl,
      generatedApiModelIds: ['vendor/alpha'],
    });
    let runIds: string[] = [];

    try {
      // The generated Model sits at position 0; the author-supplied Model is a
      // peer at position 1. The worker must call the generated one first and
      // feed it its own earlier reply on Turn 2.
      const created = await createComparison({
        authorId: fixture.userId,
        turns: script,
        authorModelId: fixture.authorModelId,
        prompt: '',
        modelIds: [fixture.generatedModelIds[0]!, fixture.authorModelId],
        title: 'Generated first',
        categories: ['Coding'],
        effort: 1,
      });

      const bundle = await getJobForAuthor(created.jobId, fixture.userId);
      runIds = bundle?.runs.map((run) => run.id) ?? [];
      expect(bundle?.runs).toHaveLength(2);
      for (const run of bundle!.runs) await processRun(run.id);

      const messages = providerServer.requests
        .filter((request) => request.body.model === 'vendor/alpha')
        .map((request) => request.body.messages);
      expect(messages).toEqual([
        [{ role: 'user', content: 'First question' }],
        [
          { role: 'user', content: 'First question' },
          { role: 'assistant', content: 'answer from vendor/alpha' },
          { role: 'user', content: 'Second question' },
        ],
      ]);

      const view = await getComparisonForViewer(created.id, fixture.userId);
      expect(view?.responses.find(({ response }) => response.source === 'author')).toBeTruthy();
      // The author-supplied Model is never sent to a provider.
      expect(providerServer.requests).toHaveLength(2);
      expect(
        providerServer.requests.every((request) => request.body.model === 'vendor/alpha'),
      ).toBe(true);
    } finally {
      await removeQueuedRuns(runIds);
      await fixture.cleanup();
      await providerServer.close();
    }
  });

  it('opens a migrated Comparison with its old Base first', async () => {
    const fixture = await createJobFixture({
      generated: 2,
      comparisonStatus: 'published',
      runStatus: 'done',
    });
    try {
      const card = await getCardById(fixture.comparisonId);
      expect(card?.models[0]?.slug).toBe(fixture.authorModelSlug);
      expect(card?.firstSnippet).toContain('A base answer');

      const view = await getComparisonForViewer(fixture.comparisonId, null);
      expect(view?.authorModel?.id).toBe(fixture.authorModelId);
      expect(view?.responses[0]?.response.modelId).toBe(fixture.authorModelId);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects duplicate model ids', async () => {
    const fixture = await createJobFixture({ generated: 1 });
    try {
      const id = fixture.generatedModelIds[0]!;
      expect(
        await errorCode(() =>
          createComparison({
            authorId: fixture.userId,
            turns: [{ prompt: 'One question', authorOutput: '' }],
            prompt: '',
            modelIds: [id, id],
            title: 'Duplicate models',
            categories: ['Coding'],
            effort: 1,
          }),
        ),
      ).toBe('duplicate_models');
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates a Comparison with no author-supplied Model', async () => {
    const fixture = await createJobFixture({ generated: 2 });
    let runIds: string[] = [];

    try {
      const created = await createComparison({
        authorId: fixture.userId,
        turns: script.map((turn) => ({ prompt: turn.prompt, authorOutput: '' })),
        prompt: '',
        modelIds: fixture.generatedModelIds,
        title: 'All generated',
        categories: ['Coding'],
        effort: 1,
      });

      const view = await getComparisonForViewer(created.id, fixture.userId);
      expect(view?.authorModel).toBeNull();
      expect(view?.responses).toHaveLength(4);
      expect(view?.responses.every(({ response }) => response.source === 'platform')).toBe(
        true,
      );

      const bundle = await getJobForAuthor(created.jobId, fixture.userId);
      runIds = bundle?.runs.map((run) => run.id) ?? [];
      expect(bundle?.runs).toHaveLength(4);
    } finally {
      await removeQueuedRuns(runIds);
      await fixture.cleanup();
    }
  });

  it('refuses to retry or skip an author-supplied Response', async () => {
    const fixture = await createJobFixture({ generated: 1 });
    let runIds: string[] = [];

    try {
      const created = await createComparison({
        authorId: fixture.userId,
        turns: script,
        authorModelId: fixture.authorModelId,
        prompt: '',
        modelIds: [fixture.authorModelId, ...fixture.generatedModelIds],
        title: 'Author response',
        categories: ['Coding'],
        effort: 1,
      });
      const bundle = await getJobForAuthor(created.jobId, fixture.userId);
      runIds = bundle?.runs.map((run) => run.id) ?? [];

      const view = await getComparisonForViewer(created.id, fixture.userId);
      const authorResponse = view?.responses.find(
        ({ response }) => response.source === 'author',
      );
      expect(authorResponse).toBeTruthy();

      expect(
        await errorCode(() => retryRun(authorResponse!.response.id, fixture.userId)),
      ).toBe('not_found');
      expect(
        await errorCode(() => skipRun(authorResponse!.response.id, fixture.userId)),
      ).toBe('not_found');
    } finally {
      await removeQueuedRuns(runIds);
      await fixture.cleanup();
    }
  });
});
