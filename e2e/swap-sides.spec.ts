import { expect, test, type Page } from '@playwright/test';
import {
  annotatedComparison,
  createComparison,
  publishConversation,
  signInAs,
} from './support';

/**
 * Ticket 03: both Comparison columns can show any Model. The pair lives in
 * `?l`/`?r`, the swap button exchanges it, and annotations follow a Response
 * rather than a column.
 */

const picker = (page: Page, side: 'left' | 'right') =>
  page.locator(`[data-model-picker][data-side="${side}"]`);

const addMenu = (page: Page) => page.locator('[data-add-menu]');

test('a reader sees two different Models and can put either on either side', async ({
  page,
  browser,
}) => {
  await signInAs(page, 'ana');
  const comparisonId = await createComparison(page, `E2E swap ${Date.now()}`);
  await publishConversation(page, comparisonId);

  const readerContext = await browser.newContext();
  const reader = await readerContext.newPage();
  await reader.goto(`/comparisons/${comparisonId}`);

  // The default pair is the first two Models in stored order, and both headers
  // are pickers.
  await expect(picker(reader, 'left')).toContainText('Llama 3.3 70B');
  await expect(picker(reader, 'right')).toContainText('Qwen3.8 27B');
  await expect(reader.locator('[data-swap-sides]')).toBeVisible();

  // Choosing the Model on the other side swaps them rather than duplicating it.
  await picker(reader, 'right').click();
  await expect(addMenu(reader)).toBeVisible();
  await expect(addMenu(reader).getByText('SHOW ON RIGHT · 2 RESPONSES')).toBeVisible();
  await expect(
    addMenu(reader).locator('[data-model-tab="llama-3-3-70b"]'),
  ).toContainText('On left · swap');
  await addMenu(reader).locator('[data-model-tab="llama-3-3-70b"]').click();
  await expect(addMenu(reader)).toBeHidden();

  await expect(picker(reader, 'left')).toContainText('Qwen3.8 27B');
  await expect(picker(reader, 'right')).toContainText('Llama 3.3 70B');
  await expect(reader).toHaveURL(/[?&]l=qwen-3-8-27b/);
  await expect(reader).toHaveURL(/[?&]r=llama-3-3-70b/);

  await readerContext.close();
});

test('the swap button exchanges the sides and closes an open menu', async ({ page }) => {
  await signInAs(page, 'ana');
  const comparisonId = await createComparison(page, `E2E swap button ${Date.now()}`);
  await publishConversation(page, comparisonId);

  await page.goto(`/comparisons/${comparisonId}`);
  await expect(picker(page, 'left')).toContainText('Llama 3.3 70B');
  await expect(picker(page, 'right')).toContainText('Qwen3.8 27B');

  await picker(page, 'right').click();
  await expect(addMenu(page)).toBeVisible();
  await page.locator('[data-swap-sides]').click();

  await expect(addMenu(page)).toBeHidden();
  await expect(picker(page, 'left')).toContainText('Qwen3.8 27B');
  await expect(picker(page, 'right')).toContainText('Llama 3.3 70B');
  await expect(page).toHaveURL(/[?&]l=qwen-3-8-27b/);
  await expect(page).toHaveURL(/[?&]r=llama-3-3-70b/);
});

test('the URL pair wins and a legacy ?model link opens that Model on the right', async ({
  page,
}) => {
  await signInAs(page, 'mira');
  const comparison = await annotatedComparison(page);

  await page.goto(
    `/comparisons/${comparison.id}?l=deepseek-v4-1-flash&r=mistral-large-4`,
  );
  await expect(picker(page, 'left')).toContainText('DeepSeek V4.1 Flash');
  await expect(picker(page, 'right')).toContainText('Mistral Large 4');

  // Without l/r, ?model selects the right side and leaves the default left.
  await page.goto(`/comparisons/${comparison.id}?model=mistral-large-4`);
  await expect(picker(page, 'left')).toContainText('Llama 3.3 70B');
  await expect(picker(page, 'right')).toContainText('Mistral Large 4');

  // An unknown legacy slug falls back to the default pair.
  await page.goto(`/comparisons/${comparison.id}?model=retired-model`);
  await expect(picker(page, 'left')).toContainText('Llama 3.3 70B');
  await expect(picker(page, 'right')).toContainText('Qwen3.8 27B');
});

test('swapping keeps an annotation attached to the same Response', async ({ page }) => {
  await signInAs(page, 'mira');
  const comparison = await annotatedComparison(page);
  await page.goto(
    `/comparisons/${comparison.id}?annotations=1&l=llama-3-3-70b&r=qwen-3-8-27b`,
  );

  // Pick a run in the left (author-supplied) column that carries no Annotation
  // yet, so the selection is accepted.
  const runs = page.locator(
    '[data-turn-section="0"] [data-side="left"] [data-run][data-annotatable="1"]',
  );
  await expect(runs.first()).toBeVisible();
  const runIndex = await runs.evaluateAll((nodes) =>
    nodes.findIndex(
      (node) =>
        !node.querySelector('[data-annotation-span]') &&
        (node.textContent?.trim().length ?? 0) > 20,
    ),
  );
  expect(runIndex, 'expected an unannotated run in the left column').toBeGreaterThanOrEqual(0);
  const run = runs.nth(runIndex);
  const responseId = await run.getAttribute('data-response');
  expect(responseId).toBeTruthy();

  const beforeIds = await page
    .locator('[data-annotation-span]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-annotation-id')));

  const annotate = page.getByRole('button', { name: 'Annotate selection' }).first();
  await expect(async () => {
    await run.evaluate((node) => {
      const textNode = document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode();
      if (!textNode) throw new Error('annotatable run has no text node');
      const range = document.createRange();
      range.setStart(textNode, 0);
      range.setEnd(textNode, 12);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await run.dispatchEvent('keyup', { key: 'Shift', shiftKey: false });
    await expect(annotate).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });

  await annotate.click();
  const dialog = page.locator('[data-annotation-popover]');
  await expect(dialog).toBeVisible();
  const note = `Swap annotation ${Date.now()}`;
  await dialog.getByLabel('Annotation note').fill(note);
  await dialog.getByRole('button', { name: 'Add annotation' }).click();
  await expect(dialog).toContainText(note);
  await page.getByRole('button', { name: 'Close annotation' }).click();

  const afterIds = await page
    .locator('[data-annotation-span]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-annotation-id')));
  const newId = afterIds.find((id) => id && !beforeIds.includes(id));
  expect(newId, 'expected the new Annotation to appear in the transcript').toBeTruthy();
  const span = page.locator(`[data-annotation-id="${newId}"]`);
  await expect(span).toBeVisible();

  // Swap the sides: the author-supplied Response moves to the right, and the
  // Annotation moves with it instead of staying in the left column.
  await page.locator('[data-swap-sides]').click();
  await expect(picker(page, 'left')).toContainText('Qwen3.8 27B');
  await expect(picker(page, 'right')).toContainText('Llama 3.3 70B');

  await expect(span).toBeVisible();
  expect(
    await span.evaluate(
      (node) => node.closest('[data-run]')?.getAttribute('data-response') ?? null,
    ),
  ).toBe(responseId);
  expect(
    await span.evaluate(
      (node) => node.closest('[data-side]')?.getAttribute('data-side') ?? null,
    ),
  ).toBe('right');

  await span.click();
  await expect(dialog).toContainText(note);
});
