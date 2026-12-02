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

      // The symmetric headers name their side and the Model, and the swap
      // control is the same labelled button on every Comparison.
      await expect(
        page.locator('[data-model-picker][data-side="left"]'),
      ).toHaveAccessibleName(/Change the left model, showing/);
      await expect(
        page.locator('[data-model-picker][data-side="right"]'),
      ).toHaveAccessibleName(/Change the right model, showing/);
      await expect(page.locator('[data-swap-sides]')).toHaveAccessibleName('Swap sides');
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

      // The prompt source is a group of pressed buttons; bringing the author's
      // own reply is a switch with an honest checked state.
      const source = page.getByRole('group', { name: 'Prompt source' });
      await expect(
        source.getByRole('button', { name: 'Write a prompt' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(
        source.getByRole('button', { name: 'Upload a conversation' }),
      ).toHaveAttribute('aria-pressed', 'false');
      const own = page.getByRole('switch', { name: /Bring your own response/ });
      await expect(own).toHaveAttribute('aria-checked', 'false');
      await expectNoSeriousViolations(page, `New Comparison (${colorScheme})`);

      // The pasted-reply state adds a listbox and a textarea, so it is scanned
      // separately rather than trusted from the collapsed form.
      await own.click();
      await expect(own).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByRole('button', { name: 'Written by' })).toBeVisible();
      await expectNoSeriousViolations(
        page,
        `New Comparison pasted reply (${colorScheme})`,
      );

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
