import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  annotatedComparison,
  createComparison,
  createConversation,
  publishConversation,
  signInAs,
} from './support';

/**
 * Ticket 17: the four main screens must have no critical or serious automated
 * accessibility findings. Warnings and best-practice suggestions are allowed;
 * anything a reader would be blocked by is not.
 */
async function expectNoSeriousViolations(page: Page, screen: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations
    .filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.slice(0, 5).map((node) => ({
        target: node.target.join(' '),
        summary: node.failureSummary,
      })),
    }));

  expect(serious, `${screen}: ${JSON.stringify(serious, null, 2)}`).toEqual([]);
}

for (const colorScheme of ['dark', 'light'] as const) {
  test.describe(`automated accessibility scan (${colorScheme} theme)`, () => {
    // Scan settled, static content: in-flight opacity animations would make the
    // contrast check flaky rather than revealing a real colour problem. Run
    // once per palette because tokens, not paint time, decide the outcome.
    test.use({ reducedMotion: 'reduce', colorScheme });

    test('Board', async ({ page }) => {
      await signInAs(page, 'mira');
      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: 'Latest Community Comparisons' }),
      ).toBeAttached();
      await expect(page.locator('main a.card').first()).toBeVisible();
      await expectNoSeriousViolations(page, `Board (${colorScheme})`);
    });

    test('Comparison', async ({ page }) => {
      await signInAs(page, 'mira');
      const comparison = await annotatedComparison(page);
      await page.goto(`/comparisons/${comparison.id}?annotations=1`);
      await expect(page.getByRole('heading', { name: comparison.title })).toBeVisible();
      await expectNoSeriousViolations(page, `Comparison (${colorScheme})`);

      // The thread dialog is part of the screen too.
      await page.locator('[data-annotation-span]').first().click();
      await expect(page.locator('[data-annotation-popover]')).toBeVisible();
      await expectNoSeriousViolations(
        page,
        `Comparison annotation thread (${colorScheme})`,
      );

      // So is an open Model picker, including its swap and add controls.
      await page.getByRole('button', { name: 'Close annotation' }).click();
      await expect(page.locator('[data-swap-sides]')).toBeVisible();
      await page.locator('[data-model-picker][data-side="right"]').click();
      await expect(page.locator('[data-add-menu]')).toBeVisible();
      await expectNoSeriousViolations(
        page,
        `Comparison model picker (${colorScheme})`,
      );
    });

    test('Multi-turn Comparison', async ({ page }) => {
      await signInAs(page, 'ana');
      const comparisonId = await createConversation(
        page,
        `Accessibility conversation fixture (${colorScheme})`,
      );
      await publishConversation(page, comparisonId);
      await expect(page.getByRole('group', { name: 'Jump to turn' })).toBeVisible();
      await expectNoSeriousViolations(page, `Multi-turn Comparison (${colorScheme})`);
    });

    test('New Comparison', async ({ page }) => {
      await signInAs(page, 'mira');
      await page.goto('/new');
      await expect(page.getByRole('heading', { name: 'New comparison' })).toBeVisible();
      await expectNoSeriousViolations(page, `New Comparison (${colorScheme})`);

      // The expanded picker states are part of the screen too: a class tab, a
      // Memory bar and a search result.
      await page.getByRole('tab', { name: /Light/ }).click();
      await expect(page.locator('[data-model-section="light"]')).toBeVisible();
      await page.getByRole('searchbox', { name: 'Search models' }).fill('qwen');
      await expectNoSeriousViolations(
        page,
        `New Comparison expanded picker (${colorScheme})`,
      );
    });

    test('Job', async ({ page }) => {
      await signInAs(page, 'ana');
      const comparisonId = await createComparison(
        page,
        `Accessibility Job fixture (${colorScheme})`,
      );
      await page.goto(`/comparisons/${comparisonId}/job`);
      await expect(page.getByText('Your comparison is ready')).toBeVisible({
        timeout: 90_000,
      });
      await expectNoSeriousViolations(page, `Job (${colorScheme})`);
    });

    test('Export guide', async ({ page }) => {
      await signInAs(page, 'mira');
      await page.goto('/help/exporting');
      await expect(
        page.getByRole('heading', { name: 'How to export a chat' }),
      ).toBeVisible();
      await expectNoSeriousViolations(page, `Export guide (${colorScheme})`);
    });
  });
}
