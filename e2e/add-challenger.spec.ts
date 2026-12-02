import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';

test('author adds a Model to a published Comparison', async ({ page, browser }) => {
  const title = `E2E add generated Model ${Date.now()}`;
  const replyFile = test.info().outputPath('e2e-add-model-reply.md');

  writeFileSync(
    replyFile,
    [
      '---',
      'prompt: Write a thread-safe sliding-window rate limiter in Go.',
      'model: llama-3-3-70b',
      '---',
      '',
      'The supplied reply tracks timestamps per key and trims the window on every request.',
    ].join('\n'),
  );

  const signedIn = await page.request.post('/api/dev/user', {
    data: { handle: 'ana' },
  });
  expect(signedIn.ok()).toBeTruthy();

  // Schedule and publish a one-generated-Model Comparison to have something to add to.
  await page.goto('/new');
  await page.locator('input[type="file"]').setInputFiles(replyFile);
  await expect(page.getByText('e2e-add-model-reply.md')).toBeVisible();
  await page.getByPlaceholder("What's being compared?").fill(title);
  await page.getByRole('button', { name: /Qwen3\.8 27B/ }).click();
  await page.getByRole('button', { name: 'Coding', exact: true }).click();
  await page.getByRole('button', { name: 'Schedule comparison' }).click();

  await expect(page).toHaveURL(/\/comparisons\/[^/]+\/job$/, { timeout: 30_000 });
  const comparisonUrl = page.url().replace(/\/job$/, '');
  await expect(page.getByText('Your comparison is ready')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Publish to board' }).click();
  await expect(page).toHaveURL(comparisonUrl);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();

  // An anonymous reader sees neither the add control nor the new response row yet.
  const readerContext = await browser.newContext();
  const reader = await readerContext.newPage();
  await reader.goto(comparisonUrl);
  await expect(reader.getByRole('heading', { name: title })).toBeVisible();
  await expect(reader.locator('[data-add-button]')).toHaveCount(0);
  await reader.locator('[data-model-picker][data-side="right"]').click();
  await expect(reader.locator('[data-add-menu]')).toBeVisible();
  await expect(reader.locator('[data-model-tab="deepseek-v4-1-flash"]')).toHaveCount(0);
  await reader.keyboard.press('Escape');

  // The menu offers enabled models only, skips the author-supplied and existing Models,
  // and advertises an ETA.
  await page.locator('[data-add-button]').click();
  const menu = page.locator('[data-add-menu]');
  await expect(menu).toBeVisible();
  await expect(menu.locator('[data-add-model-list] [data-weight-row-label]').first()).toBeVisible();
  await expect(
    menu
      .locator('[data-add-model-list] [data-weight-row-label][data-weight-class="frontier"]')
      .first(),
  ).toContainText('Frontier API');
  const addList = menu.locator('[data-add-model-list]');
  await expect(addList.getByText('Llama 3.3 70B')).toHaveCount(0);
  await expect(addList.getByText('Qwen3.8 27B')).toHaveCount(0);
  const deepseek = menu.getByRole('button', { name: /DeepSeek V4.1 Flash/ });
  await expect(deepseek).toContainText(/~\d+s/);
  await deepseek.click();
  await expect(menu).toBeHidden();

  // The added Model opens on the side whose menu was used, not always on the right.
  await expect(
    page.locator('[data-model-picker][data-side="right"]'),
  ).toContainText('DeepSeek V4.1 Flash');
  await expect(
    page.locator('[data-model-picker][data-side="left"]'),
  ).toContainText('Llama 3.3 70B');

  // The header chip follows the newly active generated Model: Light -> Heavy.
  const generatedChip = page.locator('[data-weight-chip]').nth(1);
  await expect(generatedChip).toHaveAttribute('data-weight-class', 'heavy');
  await expect(generatedChip).toContainText('Heavy');
  await expect(generatedChip).toContainText('208 GB');

  // The author sees the new response immediately; the reader only after it is done.
  await page.locator('[data-model-picker][data-side="right"]').click();
  await expect(page.locator('[data-model-tab="deepseek-v4-1-flash"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect
    .poll(
      async () => {
        await reader.reload();
        await reader.locator('[data-model-picker][data-side="right"]').click();
        await reader.locator('[data-add-menu]').waitFor({ state: 'visible' });
        return reader.locator('[data-model-tab="deepseek-v4-1-flash"]').count();
      },
      { timeout: 60_000 },
    )
    .toBe(1);

  // Completion is a publication: the reader still cannot add a model.
  await expect(reader.locator('[data-add-button]')).toHaveCount(0);
  await readerContext.close();

  // Leave the shared seed user's bell as clean as this test found it.
  await page.request.patch('/api/notifications', { data: { all: true } });
});
