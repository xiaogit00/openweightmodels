import { expect, test, type Locator } from '@playwright/test';
import { createComparison, publishConversation, signInAs } from './support';

const CLASS_LABEL: Record<string, string> = {
  fly: 'Fly',
  feather: 'Feather',
  light: 'Light',
  middle: 'Middle',
  heavy: 'Heavy',
  'super-heavy': 'Super Heavy',
  frontier: 'Frontier API',
};

const THEMES = ['dark', 'light'] as const;

for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test('Comparison headers and picker rows show each Model’s Weight class', async ({
      page,
    }) => {
      await signInAs(page, 'ana');
      // A two-Model Comparison leaves room to add another, so the Add-a-model
      // rows are present. The author-supplied Model is the left column.
      const comparisonId = await createComparison(page, `E2E weight class ${Date.now()}`);
      await publishConversation(page, comparisonId);
      await page.goto(`/comparisons/${comparisonId}`);

      // Both column headers carry a chip. The left column is the author-supplied
      // Llama 3.3 70B: Middle, 64 GB.
      const chips = page.locator('[data-weight-chip]');
      await expect(chips).toHaveCount(2);
      const authorChip = chips.first();
      await expect(authorChip).toBeVisible();
      await expect(authorChip).toHaveAttribute('data-weight-class', 'middle');
      await expect(authorChip).toContainText('Middle');
      await expect(authorChip).toContainText('64 GB');
      await expect(authorChip).toHaveAttribute(
        'title',
        'Middle weight · 64 GB to run at 4-bit',
      );

      // The generated Model chip mirrors the active Response.
      const activeChip = chips.nth(1);
      await expect(activeChip).toBeVisible();
      const initialClass = await activeChip.getAttribute('data-weight-class');
      expect(initialClass).not.toBeNull();
      await expect(activeChip).toContainText(CLASS_LABEL[initialClass!]!);

      // Open the switcher and Add-a-model menu.
      await page.locator('[data-model-picker][data-side="right"]').click();
      const menu = page.locator('[data-add-menu]');
      await expect(menu).toBeVisible();

      // Every Responses row prints its class beside the name, except the Model
      // already on the other side, whose row offers the swap action instead.
      const responseRows = menu.locator('[data-model-tab]');
      await expect(responseRows.first()).toBeVisible();
      const responseLabels = await responseRows.evaluateAll((rows) =>
        rows.map((row) => {
          const label = row.querySelector('[data-weight-row-label]');
          return {
            slug: row.getAttribute('data-model-tab') ?? '',
            cls: label?.getAttribute('data-weight-class') ?? '',
            text: label?.textContent?.trim() ?? '',
            otherSide: (row.textContent ?? '').includes('· swap'),
          };
        }),
      );
      expect(responseLabels.length).toBeGreaterThan(0);
      for (const row of responseLabels) {
        if (row.otherSide) {
          expect(row.cls).toBe('');
          continue;
        }
        expect(row.cls).not.toBe('');
        expect(row.text).toBe(CLASS_LABEL[row.cls]);
      }
      const classLabels = responseLabels.filter((row) => !row.otherSide);

      // Every Add-a-model row prints its class too, and a Frontier row never
      // shows a Run size.
      const addRows = menu.locator('[data-add-model-list] button');
      await expect(addRows.first()).toBeVisible();
      const addRowLabels = await addRows.evaluateAll((rows) =>
        rows.map((row) => {
          const label = row.querySelector('[data-weight-row-label]');
          return {
            cls: label?.getAttribute('data-weight-class') ?? '',
            text: label?.textContent?.trim() ?? '',
          };
        }),
      );
      expect(addRowLabels.length).toBeGreaterThan(0);
      for (const row of addRowLabels) {
        expect(row.cls).not.toBe('');
        expect(row.text).toBe(CLASS_LABEL[row.cls]);
      }
      const frontierRow: Locator = menu
        .locator('[data-add-model-list] button:has([data-weight-row-label][data-weight-class="frontier"])')
        .first();
      await expect(frontierRow.locator('[data-weight-row-label]')).toHaveText(
        'Frontier API',
      );
      await expect(frontierRow.locator('[data-weight-row-label]')).not.toContainText(
        /GB/,
      );

      // Switch to a generated Model in a different class; the chip follows it.
      const target =
        classLabels.find((row) => row.cls !== initialClass) ?? classLabels[0]!;
      const targetRow = menu.locator(`[data-model-tab="${target.slug}"]`);
      const targetLabel = targetRow.locator('[data-weight-row-label]');
      const targetTitle = await targetLabel.getAttribute('title');
      await targetRow.click();
      await expect(menu).toBeHidden();
      await expect(activeChip).toHaveAttribute('data-weight-class', target.cls);
      await expect(activeChip).toHaveAttribute('title', targetTitle!);
      await expect(activeChip).toContainText(target.text);
      if (classLabels.some((row) => row.cls !== initialClass)) {
        expect(target.cls).not.toBe(initialClass);
      }

      // Reopening the menu marks the switched Response as active.
      await page.locator('[data-model-picker][data-side="right"]').click();
      await expect(menu).toBeVisible();
      await expect(
        menu.locator(`[data-model-tab="${target.slug}"]`),
      ).toHaveAttribute('aria-current', 'true');

      // Leave the shared seed user's bell as clean as this test found it.
      await page.request.patch('/api/notifications', { data: { all: true } });
    });
  });
}
