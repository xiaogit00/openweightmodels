import { expect, type Page } from '@playwright/test';

/** Shared setup for the accessibility, responsive and fidelity suites. */

export async function signInAs(page: Page, handle = 'mira') {
  const response = await page.request.post('/api/dev/user', { data: { handle } });
  expect(response.ok()).toBeTruthy();
}

type ComparisonSummary = { id: string; title: string };

/** The seeded Comparison with the Annotation threads and Discussion. */
export async function annotatedComparison(page: Page): Promise<ComparisonSummary> {
  const response = await page.request.get('/api/comparisons?q=Rate%20limiter%20in%20Go');
  expect(response.ok()).toBeTruthy();
  const payload = (await response.json()) as { items: ComparisonSummary[] };
  const annotated = payload.items.find(
    (item) => item.title === 'Rate limiter in Go with sliding windows',
  );
  expect(annotated, 'expected the seeded annotated Comparison').toBeTruthy();
  return annotated!;
}

export async function createComparison(
  page: Page,
  title = `Accessibility fixture ${Date.now()}`,
): Promise<string> {
  const { author, generated } = await fixtureModels(page);

  const form = new FormData();
  form.set(
    'file',
    new File(
      [
        [
          '---',
          'prompt: Write a thread-safe sliding-window rate limiter in Go.',
          'model: llama-3-3-70b',
          '---',
          '',
          'This is the uploaded reply used by the accessibility fixture. It tracks timestamps per key and trims the window on every request.',
        ].join('\n'),
      ],
      'accessibility-conversation.md',
      { type: 'text/markdown' },
    ),
  );
  form.set('author_model_id', author.id);
  form.set('prompt', 'Write a thread-safe sliding-window rate limiter in Go.');
  form.set('title', title);
  form.set('effort', '2');
  form.append('categories', 'Coding');
  form.append('model_ids', author.id);
  form.append('model_ids', generated.id);

  return postComparison(page, form);
}

/** A published multi-Turn Comparison for the reading and accessibility suites. */
export async function createConversation(
  page: Page,
  title = `Conversation fixture ${Date.now()}`,
  turns = 3,
): Promise<string> {
  const { author, generated } = await fixtureModels(page);

  const form = new FormData();
  form.set(
    'turns',
    JSON.stringify(
      Array.from({ length: turns }, (_, index) => ({
        prompt: `Fixture question ${index + 1} about backpressure`,
        authorOutput: `Fixture supplied reply ${index + 1}: reject early and keep the queue bounded.`,
      })),
    ),
  );
  form.set('author_model_id', author.id);
  form.set('title', title);
  form.set('effort', '1');
  form.append('categories', 'Coding');
  form.append('model_ids', author.id);
  form.append('model_ids', generated.id);

  return postComparison(page, form);
}

/** A Comparison with no author-supplied reply: every Model is generated. */
export async function createGeneratedComparison(
  page: Page,
  title = `Generated fixture ${Date.now()}`,
  slugs: string[] = ['llama-3-3-70b', 'qwen-3-8-27b'],
): Promise<string> {
  const response = await page.request.get('/api/models');
  expect(response.ok()).toBeTruthy();
  const { models } = (await response.json()) as { models: FixtureModel[] };

  const form = new FormData();
  form.set('prompt', 'Write a thread-safe sliding-window rate limiter in Go.');
  form.set('title', title);
  form.set('effort', '2');
  form.append('categories', 'Coding');
  for (const slug of slugs) {
    const model = models.find((entry) => entry.slug === slug);
    expect(model, `expected registry Model ${slug}`).toBeTruthy();
    form.append('model_ids', model!.id);
  }
  return postComparison(page, form);
}

/** Attach one Annotation to the first finished Response, for visual/a11y fixtures. */
export async function annotateFirstResponse(
  page: Page,
  comparisonId: string,
  body = 'The opening claim deserves a second look.',
): Promise<void> {
  const response = await page.request.get(`/api/comparisons/${comparisonId}/responses`);
  expect(response.ok()).toBeTruthy();
  const { responses } = (await response.json()) as {
    responses: Array<{ id: string; status: string; contentMd: string }>;
  };
  const target = responses.find(
    (item) => item.status === 'done' && item.contentMd.trim().length > 40,
  );
  expect(target, 'expected a finished Response to annotate').toBeTruthy();
  const created = await page.request.post('/api/annotations', {
    data: {
      responseId: target!.id,
      kind: 'good',
      startOffset: 0,
      endOffset: 24,
      body,
    },
  });
  expect(created.ok()).toBeTruthy();
}

type FixtureModel = { id: string; slug: string };

async function fixtureModels(
  page: Page,
): Promise<{ author: FixtureModel; generated: FixtureModel }> {
  const response = await page.request.get('/api/models');
  expect(response.ok()).toBeTruthy();
  const { models } = (await response.json()) as { models: FixtureModel[] };
  const author = models.find((model) => model.slug === 'llama-3-3-70b');
  const generated = models.find((model) => model.slug === 'qwen-3-8-27b');
  expect(author).toBeTruthy();
  expect(generated).toBeTruthy();
  return { author: author!, generated: generated! };
}

async function postComparison(page: Page, form: FormData): Promise<string> {
  const response = await page.request.post('/api/comparisons', { multipart: form });
  expect(response.ok()).toBeTruthy();
  const payload = (await response.json()) as { id: string };
  return payload.id;
}

export async function publishConversation(page: Page, id: string) {
  await page.goto(`/comparisons/${id}/job`);
  await expect(page.getByText('Your comparison is ready')).toBeVisible({
    timeout: 90_000,
  });
  await page.getByRole('button', { name: 'Publish to board' }).click();
  await expect(page).toHaveURL(`/comparisons/${id}`);
}
