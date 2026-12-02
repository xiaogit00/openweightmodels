import { expect, test, type Page } from '@playwright/test';
import {
  annotatedComparison,
  createComparison,
  createGeneratedComparison,
  publishConversation,
  signInAs,
} from './support';

/**
 * Ticket 04 manual pass, as regressions: four peers are all called, an
 * author-supplied Model is never called, a copied link keeps the pair, and a
 * Model added from either menu opens on that side while the Author watches it
 * stream.
 */

type Model = { id: string; slug: string; displayName: string };

async function registry(page: Page, slugs: string[]): Promise<Model[]> {
  const response = await page.request.get('/api/models');
  expect(response.ok()).toBeTruthy();
  const { models } = (await response.json()) as { models: Model[] };
  return slugs.map((slug) => {
    const model = models.find((entry) => entry.slug === slug);
    expect(model, `expected registry Model ${slug}`).toBeTruthy();
    return model!;
  });
}

test('four selected Models are all called and reported', async ({ page }) => {
  const title = `E2E four peers ${Date.now()}`;
  await signInAs(page, 'ana');

  const comparisonId = await createGeneratedComparison(page, title, [
    'llama-3-3-70b',
    'qwen-3-8-27b',
    'deepseek-v4-1-flash',
    'mistral-large-4',
  ]);

  await page.goto(`/comparisons/${comparisonId}/job`);
  // Four generated Models means four Replays and four calls.
  await expect(page.locator('[role="progressbar"]')).toHaveCount(4);
  await expect(page.getByText('Your comparison is ready')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText('4 responses generated.')).toBeVisible();

  await page.getByRole('button', { name: 'Publish to board' }).click();
  await expect(page).toHaveURL(`/comparisons/${comparisonId}`);
  await page.locator('[data-model-picker][data-side="right"]').click();
  const menu = page.locator('[data-add-menu]');
  await expect(menu.getByText('SHOW ON RIGHT · 4 RESPONSES')).toBeVisible();
  await expect(menu.locator('[data-model-tab]')).toHaveCount(4);
});

test('an author-supplied Model is not called; the other three are', async ({ page }) => {
  const title = `E2E one author three peers ${Date.now()}`;
  await signInAs(page, 'ana');
  const [author, ...generated] = await registry(page, [
    'llama-3-3-70b',
    'qwen-3-8-27b',
    'deepseek-v4-1-flash',
    'mistral-large-4',
  ]);

  const form = new FormData();
  form.set('author_output', 'The supplied reply: a queue bounds memory.');
  form.set('author_model_id', author!.id);
  form.set('prompt', 'Write a thread-safe sliding-window rate limiter in Go.');
  form.set('title', title);
  form.set('effort', '2');
  form.append('categories', 'Coding');
  for (const model of [author!, ...generated]) form.append('model_ids', model.id);
  const created = await page.request.post('/api/comparisons', { multipart: form });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()) as { id: string };

  await page.goto(`/comparisons/${id}/job`);
  // The author-supplied Model is shown as Supplied, without a Run; the other
  // three carry a progress bar and are the only calls.
  await expect(page.getByText('Supplied', { exact: true })).toBeVisible();
  await expect(page.locator('[role="progressbar"]')).toHaveCount(3);
  await expect(page.getByText('Your comparison is ready')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText('3 responses generated.')).toBeVisible();

  await page.getByRole('button', { name: 'Publish to board' }).click();
  await expect(page).toHaveURL(`/comparisons/${id}`);
  await expect(
    page.locator('[data-model-picker][data-side="left"]'),
  ).toContainText('PASTED');
  await expect(
    page.locator('[data-side="left"]').getByRole('button', { name: 'Retry' }),
  ).toHaveCount(0);
  await expect(
    page.locator('[data-side="left"]').getByRole('button', { name: 'Skip remaining' }),
  ).toHaveCount(0);
});

test('a copied link keeps the swapped pair in a new session', async ({ page, browser }) => {
  await signInAs(page, 'mira');
  const comparison = await annotatedComparison(page);

  // Stub the clipboard so the test can inspect exactly what Copy link wrote.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as unknown as { __copiedLink?: string }).__copiedLink = text;
        },
      },
    });
  });

  await page.goto(`/comparisons/${comparison.id}?l=llama-3-3-70b&r=qwen-3-8-27b`);
  await page.locator('[data-swap-sides]').click();
  await expect(page).toHaveURL(/[?&]l=qwen-3-8-27b/);

  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __copiedLink?: string }).__copiedLink ?? '',
      ),
    )
    .toMatch(/[?&]l=qwen-3-8-27b/);
  const copied = await page.evaluate(
    () => (window as unknown as { __copiedLink?: string }).__copiedLink ?? '',
  );
  expect(copied).toContain('r=llama-3-3-70b');
  expect(copied).not.toContain('model=');

  const other = await browser.newContext();
  const reader = await other.newPage();
  await reader.goto(copied);
  await expect(
    reader.locator('[data-model-picker][data-side="left"]'),
  ).toContainText('Qwen3.8 27B');
  await expect(
    reader.locator('[data-model-picker][data-side="right"]'),
  ).toContainText('Llama 3.3 70B');
  await other.close();
});

test('a Model added from the left menu opens on the left and streams', async ({ page }) => {
  await signInAs(page, 'ana');
  const comparisonId = await createComparison(page, `E2E add left ${Date.now()}`);
  await publishConversation(page, comparisonId);
  await page.goto(`/comparisons/${comparisonId}`);

  await page.locator('[data-model-picker][data-side="left"]').click();
  const menu = page.locator('[data-add-menu]');
  await expect(menu.getByText('SHOW ON LEFT · 2 RESPONSES')).toBeVisible();
  await menu.getByRole('searchbox', { name: 'Search models' }).fill('gpt-oss-120b');
  await menu.locator('[data-add-model-list]').getByRole('button', { name: /gpt-oss-120b/ }).click();

  await expect(menu).toBeHidden();
  await expect(
    page.locator('[data-model-picker][data-side="left"]'),
  ).toContainText('gpt-oss-120b');
  await expect(page).toHaveURL(/[?&]l=gpt-oss-120b/);
  // The Author sees the new Replay immediately, with its streaming marker.
  await expect(page.locator('[data-replay-in-progress]')).toBeVisible();

  await page.request.patch('/api/notifications', { data: { all: true } });
});
