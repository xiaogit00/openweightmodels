import { expect, test } from '@playwright/test';
import { createComparison, publishConversation, signInAs } from './support';

const ENABLED_MODELS = 53;

test('the New Comparison pickers browse every Model by Weight class', async ({
  page,
}) => {
  await signInAs(page, 'mira');
  await page.goto('/new');

  // Write a prompt is the default; the pasted-reply path sits behind a switch.
  await page.getByRole('switch', { name: /Bring your own response/ }).click();

  const authorPicker = page.getByLabel('Written by');
  await authorPicker.click();
  const listbox = page.getByRole('listbox', { name: 'Written by' });
  // Every enabled Model plus the placeholder. Retired demo rows are gone.
  await expect(listbox.getByRole('option')).toHaveCount(ENABLED_MODELS + 1);
  await expect(listbox.getByRole('option', { name: 'Qwen2.5 72B' })).toHaveCount(0);
  await expect(listbox.getByRole('option', { name: 'DeepSeek V3' })).toHaveCount(0);

  // The menu groups by Weight class, then Frontier. Models are peers, so a
  // formerly "previous" release carries no marker.
  await expect(listbox.getByRole('group', { name: 'Open weights · Fly' })).toBeVisible();
  await expect(
    listbox.getByRole('group', { name: 'Open weights · Super Heavy' }),
  ).toBeVisible();
  await expect(listbox.getByRole('group', { name: 'Frontier API' })).toBeVisible();
  const llama = listbox.getByRole('option', { name: 'Llama 3.3 70B' });
  await expect(llama).toBeVisible();
  await expect(listbox.getByRole('option', { name: /\(previous\)/ })).toHaveCount(0);

  await listbox.getByRole('option', { name: 'Grok 4.7' }).click();
  await expect(authorPicker).toContainText('Grok 4.7');
  await expect(
    page.getByText('1 of 4 selected · 1 pasted', { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('[data-selected-models]').getByText('PASTED', { exact: true }),
  ).toBeVisible();

  // Step 2 opens on All sizes with one tab per populated class plus Frontier.
  const tablist = page.getByRole('tablist', { name: 'Weight class' });
  await expect(tablist.getByRole('tab')).toHaveCount(8);
  await expect(tablist.getByRole('tab', { name: /All sizes/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  for (const key of ['fly', 'feather', 'light', 'middle', 'heavy', 'super-heavy', 'frontier']) {
    await expect(page.locator(`[data-model-section="${key}"]`)).toBeVisible();
  }
  await expect(page.locator('[data-model-section="previous"]')).toHaveCount(0);

  // The author-supplied Model stays in the grid, selected but disabled.
  const authorTile = page
    .locator('[data-model-weight="frontier"]')
    .filter({ hasText: 'Grok 4.7' });
  await expect(authorTile).toBeDisabled();
  await expect(authorTile).toContainText('Author-supplied model.');
  await expect(authorTile).toContainText('Your output · not called');

  // A class tab shows only its section and keeps the tab in the URL.
  await tablist.getByRole('tab', { name: /Light/ }).click();
  await expect(page.locator('[data-model-section="light"]')).toBeVisible();
  await expect(page.locator('[data-model-section="fly"]')).toHaveCount(0);
  await expect(page).toHaveURL(/class=light/);
  const lightCard = page
    .locator('[data-model-section="light"] button')
    .filter({ hasText: 'Qwen3.8 27B' });
  await expect(lightCard).toContainText('Alibaba · 27B');
  await expect(lightCard.locator('[data-memory-bar]')).toBeVisible();
  await expect(lightCard).toContainText('32 GB');

  // A reload restores the tab from ?class=.
  await page.reload();
  await expect(
    page.getByRole('tab', { name: /Light/ }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-model-section="light"]')).toBeVisible();

  // Form state is not persisted across a reload, so turn the switch on and
  // choose the author-supplied Model again before filling the peer set.
  await page.getByRole('switch', { name: /Bring your own response/ }).click();
  await page.getByLabel('Written by').click();
  await page
    .getByRole('listbox', { name: 'Written by' })
    .getByRole('option', { name: 'Grok 4.7' })
    .click();

  // A Model that used to be hidden as a "previous release" is now an ordinary
  // peer, reachable through its class.
  await page.getByRole('tab', { name: /Middle/ }).click();
  await expect(
    page
      .locator('[data-model-section="middle"]')
      .getByRole('button', { name: /Llama 3\.3 70B/ }),
  ).toBeVisible();

  // Selecting from different tabs pins every selected Model and keeps the cap.
  // The author-supplied Model counts, so three peers fill the four-Model set.
  await page.getByRole('tab', { name: /All sizes/ }).click();
  await page.getByRole('button', { name: /Qwen3\.8 27B/ }).click();
  await page.getByRole('button', { name: /Llama 3\.3 70B/ }).click();
  await page.getByRole('button', { name: /Phi 4/ }).click();
  const selected = page.locator('[data-selected-models]');
  await expect(selected.getByRole('button')).toHaveCount(4);
  await expect(selected.locator('[data-size-glyph]')).toHaveCount(3);
  await expect(page.getByText('4 of 4 selected · 1 pasted', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /Light/ }).click();
  await expect(
    page.locator('[data-weight-class="light"]').filter({ hasText: 'Gemma 3 27B' }),
  ).toBeDisabled();

  // Search spans class labels on All sizes, and applies within a class tab.
  await page.getByRole('tab', { name: /All sizes/ }).click();
  const search = page.getByRole('searchbox', { name: 'Search models' });
  await search.fill('heavy');
  await expect(page.locator('[data-model-section="heavy"]')).toBeVisible();
  await expect(page.locator('[data-model-section="super-heavy"]')).toBeVisible();
  await expect(page.locator('[data-model-section="light"]')).toHaveCount(0);

  await page.getByRole('tab', { name: /Fly/ }).click();
  await search.fill('qwen');
  await expect(page.getByText('No models match “qwen” in Fly weight.')).toBeVisible();
  await expect(
    page.getByText(/Size is the memory to run a model yourself at 4-bit/),
  ).toBeVisible();
});

test('the Weight-class tab bar is reachable by keyboard', async ({ page }) => {
  await signInAs(page, 'mira');
  await page.goto('/new');

  const allSizes = page.getByRole('tab', { name: /All sizes/ });
  await allSizes.focus();
  await page.keyboard.press('ArrowRight');
  const fly = page.getByRole('tab', { name: /Fly/ });
  await expect(fly).toHaveAttribute('aria-selected', 'true');
  await expect(fly).toBeFocused();

  await page.keyboard.press('End');
  const frontier = page.getByRole('tab', { name: /Frontier/ });
  await expect(frontier).toHaveAttribute('aria-selected', 'true');
  await expect(frontier).toBeFocused();

  await page.keyboard.press('Home');
  await expect(allSizes).toHaveAttribute('aria-selected', 'true');
  await expect(allSizes).toBeFocused();
});

test('the Add model menu groups by class and searches through every eligible Model', async ({
  page,
}) => {
  await signInAs(page, 'ana');
  const comparisonId = await createComparison(page, `E2E picker menu ${Date.now()}`);
  await publishConversation(page, comparisonId);
  await page.goto(`/comparisons/${comparisonId}`);

  await expect(page.locator('[data-model-picker][data-side="left"]')).toBeVisible();
  await expect(page.locator('[data-model-picker][data-side="right"]')).toBeVisible();
  await expect(page.locator('[data-swap-sides]')).toBeVisible();

  const addButton = page.locator('[data-add-button]');
  await addButton.click();
  // Scope by side: a closing menu stays in the DOM for its 150ms exit
  // animation, so a bare [data-add-menu] can briefly match both.
  const menu = page.locator('[data-add-menu][data-side="right"]');
  await expect(menu).toBeVisible();
  // The menu names the side it opens, and the other side's Model offers a swap.
  await expect(menu.getByText('SHOW ON RIGHT · 2 RESPONSES')).toBeVisible();
  await expect(menu.locator('[data-model-tab="llama-3-3-70b"]')).toContainText(
    'On left · swap',
  );
  const search = menu.getByRole('searchbox', { name: 'Search models' });
  await expect(search).toBeFocused();

  const list = menu.locator('[data-add-model-list]');
  await expect(list.getByRole('group', { name: 'Fly weight' })).toBeVisible();
  await expect(list.getByRole('group', { name: 'Super Heavy weight' })).toBeVisible();
  await expect(list.getByRole('group', { name: 'Frontier API' })).toBeVisible();

  const metrics = await list.evaluate((element) => ({
    maxHeight: getComputedStyle(element).maxHeight,
    overflowY: getComputedStyle(element).overflowY,
    rows: element.querySelectorAll('button').length,
  }));
  expect(metrics.maxHeight).not.toBe('none');
  expect(metrics.overflowY).toBe('auto');
  // The fixture's author-supplied and generated Models are not offered.
  expect(metrics.rows).toBe(ENABLED_MODELS - 2);

  await search.fill('Llama 3.3 70B');
  await expect(menu.getByText(/No models match/)).toBeVisible();
  await search.fill('Qwen3.8 27B');
  await expect(menu.getByText(/No models match/)).toBeVisible();

  // Search by slug reaches a Model near the end of the registry.
  await search.fill('gpt-oss-120b');
  const target = list.getByRole('button', { name: /gpt-oss-120b/ });
  await expect(target).toBeVisible();
  await target.click();
  await expect(menu).toBeHidden();
  // A newly added Model opens on the side whose menu was used.
  await expect(
    page.locator('[data-model-picker][data-side="right"]'),
  ).toContainText('gpt-oss-120b');
  await addButton.click();
  await expect(page.locator('[data-model-tab="gpt-oss-120b"]')).toBeVisible();
  await expect(menu.getByText('SHOW ON RIGHT · 3 RESPONSES')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  // The other header opens the same menu, labelled for its side.
  await page.locator('[data-model-picker][data-side="left"]').click();
  const leftMenu = page.locator('[data-add-menu][data-side="left"]');
  await expect(leftMenu.getByText('SHOW ON LEFT · 3 RESPONSES')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(leftMenu).toBeHidden();

  // Escape closes the popover and returns focus to its trigger.
  await addButton.click();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(addButton).toBeFocused();
});
