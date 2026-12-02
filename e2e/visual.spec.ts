import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  annotateFirstResponse,
  annotatedComparison,
  createComparison,
  createConversation,
  createGeneratedComparison,
  publishConversation,
  signInAs,
} from './support';

/**
 * Ticket 04: the comparison redesign is reviewed as pixels in both themes at
 * desktop (1440) and mobile (360). Baselines cover both New comparison paths,
 * the switchable Comparison pair, its picker and a multi-Turn annotated read,
 * plus the Job while generating and after it settles with and without an
 * author-supplied Model.
 *
 * Other suites mutate the Board (publishing, comments, votes, takedowns), so
 * reseed first. Playwright runs one worker at a time, so this cannot race a
 * live test.
 */
test.beforeAll(() => {
  execFileSync('pnpm', ['exec', 'tsx', 'e2e/prepare.ts'], {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
  });
});

// Screenshots pin a colour scheme: the app follows the OS until a visitor
// chooses, so an ambient light preference would otherwise silently rewrite the
// baselines. Every state has a baseline in both themes.
test.use({ viewport: { width: 1440, height: 900 } });

const PIXEL_TOLERANCE = 0.01;
const THEMES = ['dark', 'light'] as const;
const MASK_COLOR = { dark: '#0a0c0b', light: '#ffffff' } as const;
const DESKTOP = { width: 1440, height: 900 } as const;
const MOBILE = { width: 360, height: 800 } as const;

// Spelled in pieces so this test does not itself trip the vocabulary guard.
const RETIRED_COPY = new RegExp(
  [
    ['Base', 'model'].join(' '),
    ['Base', 'output'].join(' '),
    ['Base', 'response'].join(' '),
    ['Challen', 'ger'].join(''),
  ].join('|'),
  'i',
);

function masks(page: Page): Locator[] {
  return [
    page.locator('[data-relative-time]'),
    page.locator('[data-ticker]'),
    page.getByRole('button', { name: /Notifications/ }),
    page.locator('nextjs-portal'),
    page.locator('[data-next-badge-root]'),
    // Token counts, latency, job ids, progress and streamed status are
    // measured behaviour, not the layout this suite pins.
    page.locator('[data-response-meta]'),
    page.locator('[data-job-meta]'),
    page.locator('[data-job-run-status]'),
    page.locator('[role="progressbar"]'),
    page.locator('[data-preview-status]'),
  ];
}

async function screenshot(
  page: Page,
  name: string,
  maskColor: string,
  fullPage: boolean,
) {
  // The Next.js dev indicator lives in a fixed shadow root that a screenshot
  // mask cannot reach. It is not part of the app, so hide it for the capture.
  await page.addStyleTag({
    content: 'nextjs-portal { display: none !important; }',
  });
  await page.evaluate(async () => {
    window.scrollTo(0, 0);
    await document.fonts.ready;
  });
  await expect(page).toHaveScreenshot(name, {
    animations: 'disabled',
    fullPage,
    maxDiffPixelRatio: PIXEL_TOLERANCE,
    maskColor,
    mask: masks(page),
  });
}

/**
 * Capture the same state at desktop and mobile. The page is left at 360px, so
 * a test that changes state afterwards must set its own viewport first.
 */
async function capture(
  page: Page,
  baseName: string,
  theme: (typeof THEMES)[number],
  fullPage: boolean,
) {
  const suffix = theme === 'light' ? '-light' : '';
  const maskColor = MASK_COLOR[theme];
  for (const [label, viewport] of [
    ['1440', DESKTOP],
    ['360', MOBILE],
  ] as const) {
    await page.setViewportSize(viewport);
    await screenshot(page, `${baseName}-${label}${suffix}.png`, maskColor, fullPage);
  }
  // Leave the page at desktop width for the next state change.
  await page.setViewportSize(DESKTOP);
}

for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test('Board at 1440 and 360', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await signInAs(page, 'mira');
      await page.goto('/');
      await expect(page.locator('main a.card').first()).toBeVisible();

      // Redesign: 53px header row, 38px ticker, 248px sidebar, 32px main
      // gutter, 16px card gap, in a 1440px-wide centred shell.
      const metrics = await page.evaluate(() => {
        const header = document.querySelector('header')!;
        const ticker = document.querySelector('[data-ticker]')!.parentElement!
          .parentElement!;
        const aside = document.querySelector('aside')!;
        const main = document.querySelector('main')!;
        const grid = main.querySelector('div.grid') as HTMLElement;
        const styles = getComputedStyle(main);
        const shell = getComputedStyle(main.parentElement!);
        return {
          header: header.getBoundingClientRect().height,
          ticker: ticker.getBoundingClientRect().height,
          sidebar: aside.getBoundingClientRect().width,
          paddingLeft: styles.paddingLeft,
          gap: getComputedStyle(grid).gap,
          maxWidth: shell.maxWidth,
        };
      });
      expect(Math.abs(metrics.header - 53)).toBeLessThanOrEqual(1);
      expect(Math.abs(metrics.ticker - 38)).toBeLessThanOrEqual(1);
      expect(Math.abs(metrics.sidebar - 248)).toBeLessThanOrEqual(1);
      expect(metrics.paddingLeft).toBe('32px');
      expect(metrics.gap).toBe('16px');
      expect(metrics.maxWidth).toBe('1440px');

      await capture(page, 'board', theme, false);
    });

    test('New comparison: write empty', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await signInAs(page, 'mira');
      await page.goto('/new');
      await expect(page.getByRole('heading', { name: 'New comparison' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Models to compare' })).toBeVisible();
      await expect(page.getByText('0 of 4 selected', { exact: true })).toBeVisible();

      // Redesign geometry: a 1200px shell with the form and the 360px live
      // preview side by side in a wrapping flex row with a 48px column gap.
      const metrics = await page.evaluate(() => {
        const form = document.querySelector('form')!;
        const main = form.parentElement!;
        const aside = main.querySelector('aside')!;
        const styles = getComputedStyle(main);
        const formBox = form.getBoundingClientRect();
        const asideBox = aside.getBoundingClientRect();
        return {
          maxWidth: styles.maxWidth,
          display: styles.display,
          flexWrap: styles.flexWrap,
          columnGap: styles.columnGap,
          padding: styles.padding,
          formWidth: formBox.width,
          asideWidth: asideBox.width,
          // Two columns: the aside starts to the right of the form. Its sticky
          // top offset makes a top-edge comparison unreliable.
          sideBySide: asideBox.left >= formBox.right,
        };
      });
      expect(metrics.maxWidth).toBe('1200px');
      expect(metrics.display).toBe('flex');
      expect(metrics.flexWrap).toBe('wrap');
      expect(metrics.columnGap).toBe('48px');
      expect(metrics.padding).toBe('28px 32px 80px');
      expect(metrics.sideBySide).toBe(true);
      expect(metrics.asideWidth).toBeLessThanOrEqual(360);
      expect(metrics.formWidth).toBeGreaterThan(metrics.asideWidth);
      await expect(page.locator('body')).not.toContainText(RETIRED_COPY);

      await capture(page, 'new-comparison-write-empty', theme, true);
    });

    test('New comparison: write filled with a pasted reply', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await signInAs(page, 'mira');
      await page.goto('/new');

      await page
        .getByPlaceholder('Write the prompt every model will answer…')
        .fill('Explain a sliding-window rate limiter in Go.');
      await page.getByRole('switch', { name: /Bring your own response/ }).click();
      await page.getByLabel('Written by').click();
      await page
        .getByRole('listbox', { name: 'Written by' })
        .getByRole('option', { name: 'Llama 3.3 70B' })
        .click();
      await page
        .getByPlaceholder(/Paste what Llama 3\.3 70B wrote/)
        .fill('A bounded window keeps memory flat by evicting timestamps on each call.');
      await page
        .locator('[data-model-section="light"]')
        .getByRole('button', { name: /Qwen3\.8 27B/ })
        .click();
      await page.getByPlaceholder("What's being compared?").fill('Rate limiter in Go');
      await page.getByRole('button', { name: 'Coding', exact: true }).click();

      await expect(
        page.getByText('2 of 4 selected · 1 pasted', { exact: true }),
      ).toBeVisible();
      await expect(
        page.locator('[data-selected-models]').getByText('PASTED', { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Models to compare' })).toBeVisible();
      await expect(page.locator('body')).not.toContainText(RETIRED_COPY);

      await capture(page, 'new-comparison-write-pasted', theme, true);
    });

    test('New comparison: upload empty', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await signInAs(page, 'mira');
      await page.goto('/new');
      await page.getByRole('button', { name: 'Upload a conversation' }).click();
      await expect(
        page.getByText(/Drop a \.md file, or/),
      ).toBeVisible();

      await capture(page, 'new-comparison-upload-empty', theme, true);
    });

    test('New comparison: upload with a file', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await signInAs(page, 'mira');
      const upload = test.info().outputPath('visual-upload.md');
      writeFileSync(
        upload,
        [
          '---',
          'prompt: Write a thread-safe sliding-window rate limiter in Go.',
          'model: llama-3-3-70b',
          '---',
          '',
          'This reply tracks timestamps per key and trims the window on every request.',
        ].join('\n'),
      );

      await page.goto('/new');
      await page.getByRole('button', { name: 'Upload a conversation' }).click();
      await page.locator('input[type="file"]').setInputFiles(upload);
      await expect(page.getByText('visual-upload.md')).toBeVisible();
      await expect(page.getByLabel('Generated by')).toContainText('Llama 3.3 70B');
      await expect(
        page.getByText('1 of 4 selected · 1 imported', { exact: true }),
      ).toBeVisible();
      await expect(
        page.locator('[data-selected-models]').getByText('IMPORTED', { exact: true }),
      ).toBeVisible();
      await expect(page.locator('body')).not.toContainText(RETIRED_COPY);

      await capture(page, 'new-comparison-upload-file', theme, true);
    });

    test('Comparison: default and swapped pair', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await signInAs(page, 'mira');
      const comparison = await annotatedComparison(page);
      await page.goto(`/comparisons/${comparison.id}?annotations=1`);
      await expect(page.getByRole('heading', { name: comparison.title })).toBeVisible();
      await expect(page.locator('[data-annotation-span]').first()).toBeVisible();

      // Geometry: the page stays 1280px; both 46px headers are equal columns in
      // one 16px-gap grid that sticks under the 53px site header, and the
      // 32×30 swap button sits centred in that gap.
      const metrics = await page.evaluate(() => {
        const main = document.querySelector('main')!;
        const styles = getComputedStyle(main);
        const left = document.querySelector<HTMLElement>(
          '[data-model-picker][data-side="left"]',
        )!.parentElement!;
        const right = document.querySelector<HTMLElement>(
          '[data-model-picker][data-side="right"]',
        )!.parentElement!;
        const grid = left.parentElement!;
        const leftRect = left.getBoundingClientRect();
        const rightRect = right.getBoundingClientRect();
        const swap = document.querySelector<HTMLElement>('[data-swap-sides]')!;
        const swapRect = swap.getBoundingClientRect();
        const gap = Number.parseFloat(getComputedStyle(grid).columnGap);
        return {
          maxWidth: styles.maxWidth,
          paddingLeft: styles.paddingLeft,
          gridPosition: getComputedStyle(grid).position,
          gridTop: getComputedStyle(grid).top,
          gap,
          leftWidth: leftRect.width,
          rightWidth: rightRect.width,
          leftHeight: leftRect.height,
          rightHeight: rightRect.height,
          pickerHeight: document
            .querySelector('[data-model-picker][data-side="left"]')!
            .getBoundingClientRect().height,
          swapWidth: swapRect.width,
          swapHeight: swapRect.height,
          swapTopOffset: swapRect.top - rightRect.top,
          swapCentre: swapRect.left + swapRect.width / 2,
          gapCentre: leftRect.right + gap / 2,
        };
      });
      expect(metrics.maxWidth).toBe('1280px');
      expect(metrics.paddingLeft).toBe('32px');
      expect(metrics.gridPosition).toBe('sticky');
      expect(metrics.gridTop).toBe('53px');
      expect(metrics.gap).toBe(16);
      expect(Math.abs(metrics.leftWidth - metrics.rightWidth)).toBeLessThanOrEqual(1);
      expect(metrics.leftHeight).toBe(46);
      expect(metrics.rightHeight).toBe(46);
      expect(metrics.pickerHeight).toBe(32);
      expect(metrics.swapWidth).toBe(32);
      expect(metrics.swapHeight).toBe(30);
      // `top: 8px` is inside the header's 1px border, so 9px from its outer box.
      expect(metrics.swapTopOffset).toBe(9);
      expect(Math.abs(metrics.swapCentre - metrics.gapCentre)).toBeLessThanOrEqual(1.5);
      await expect(page.locator('body')).not.toContainText(RETIRED_COPY);

      await capture(page, 'comparison-default', theme, false);

      // Swapping exchanges the pair and keeps both columns symmetric.
      await page.locator('[data-swap-sides]').click();
      await expect(page).toHaveURL(/[?&]l=qwen-3-8-27b/);
      await expect(page).toHaveURL(/[?&]r=llama-3-3-70b/);
      await capture(page, 'comparison-swapped', theme, false);
    });

    test('Comparison: picker menu open', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await signInAs(page, 'mira');
      const comparison = await annotatedComparison(page);
      await page.goto(`/comparisons/${comparison.id}`);

      await page.locator('[data-model-picker][data-side="right"]').click();
      const menu = page.locator('[data-add-menu]');
      await expect(menu).toBeVisible();
      await expect(menu.getByText('SHOW ON RIGHT · 4 RESPONSES')).toBeVisible();
      await expect(menu.locator('[data-model-tab="llama-3-3-70b"]')).toContainText(
        'On left · swap',
      );

      await capture(page, 'comparison-menu', theme, false);
    });

    test('Comparison: multi-Turn with annotations', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await signInAs(page, 'ana');
      const comparisonId = await createConversation(
        page,
        'Visual fidelity conversation',
      );
      await publishConversation(page, comparisonId);
      await annotateFirstResponse(page, comparisonId);

      await page.goto(`/comparisons/${comparisonId}?annotations=1`);
      await expect(page.getByRole('heading', { name: 'Visual fidelity conversation' })).toBeVisible();
      await expect(page.locator('[data-annotation-span]').first()).toBeVisible();
      await expect(page.locator('[data-turn-section]')).toHaveCount(3);

      await capture(page, 'comparison-multi-turn', theme, false);
    });

    test('Job: generating, ready with an author-supplied Model, ready with every Model generated', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await signInAs(page, 'ana');

      const generatedId = await createGeneratedComparison(
        page,
        'Visual fidelity all generated',
        ['llama-3-3-70b', 'qwen-3-8-27b', 'deepseek-v4-1-flash', 'mistral-large-4'],
      );
      await page.goto(`/comparisons/${generatedId}/job`);
      await expect(page.locator('[role="progressbar"]').first()).toBeVisible();
      await expect(page.getByText('Calling hosted APIs', { exact: true }).first()).toBeVisible();
      await expect(page.getByText('Your comparison is ready')).toHaveCount(0);
      const metrics = await page.evaluate(() => {
        const main = document.querySelector('main')!;
        const styles = getComputedStyle(main);
        return { maxWidth: styles.maxWidth, paddingLeft: styles.paddingLeft };
      });
      expect(metrics.maxWidth).toBe('1200px');
      expect(metrics.paddingLeft).toBe('32px');
      await capture(page, 'job-generating', theme, true);

      await expect(page.getByText('Your comparison is ready')).toBeVisible({
        timeout: 90_000,
      });
      await expect(page.getByText('4 responses generated.')).toBeVisible();
      await expect(page.locator('body')).not.toContainText(RETIRED_COPY);
      await capture(page, 'job-ready-generated', theme, true);

      const authorId = await createComparison(page, 'Visual fidelity job');
      await page.goto(`/comparisons/${authorId}/job`);
      await expect(page.getByText('Your comparison is ready')).toBeVisible({
        timeout: 90_000,
      });
      await expect(page.getByText('Supplied', { exact: true })).toBeVisible();
      await expect(page.getByText('1 response generated.')).toBeVisible();
      await expect(page.locator('body')).not.toContainText(RETIRED_COPY);
      await capture(page, 'job-ready-author', theme, true);
    });
  });
}
