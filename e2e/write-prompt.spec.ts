import { expect, test } from '@playwright/test';

test('write a prompt without a pasted reply, run every model and publish', async ({
  page,
}) => {
  const title = `E2E written prompt ${Date.now()}`;
  const prompt = 'Explain a sliding-window rate limiter in Go.';

  const signedIn = await page.request.post('/api/dev/user', { data: { handle: 'mira' } });
  expect(signedIn.ok()).toBeTruthy();

  await page.goto('/new');

  // Write a prompt is the default tab and comes first.
  const write = page.getByRole('button', { name: 'Write a prompt' });
  await expect(write).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Upload a conversation' }),
  ).toHaveAttribute('aria-pressed', 'false');

  await page
    .getByPlaceholder('Write the prompt every model will answer…')
    .fill(prompt);

  // No pasted reply: both selected Models are generated.
  await page
    .locator('[data-model-section="middle"]')
    .getByRole('button', { name: /Llama 3\.3 70B/ })
    .click();
  await page
    .locator('[data-model-section="light"]')
    .getByRole('button', { name: /Qwen3\.8 27B/ })
    .click();

  await expect(page.getByText('2 of 4 selected', { exact: true })).toBeVisible();
  await expect(
    page.getByText(
      'Every selected model runs on its hosted API. Readers can swap either side.',
    ),
  ).toBeVisible();

  await page.getByPlaceholder("What's being compared?").fill(title);
  await page.getByRole('button', { name: 'Coding', exact: true }).click();

  const run = page.getByRole('button', { name: 'Run on 2 models' });
  await expect(run).toBeEnabled();
  await expect(page.getByText(/2 hosted API calls · ~\d+s/)).toBeVisible();
  await expect(
    page.getByText('1 turn × 2 models = 2 calls · every model is generated'),
  ).toBeVisible();

  await run.click();
  await expect(page).toHaveURL(/\/comparisons\/[^/]+\/job$/, { timeout: 30_000 });

  await expect(page.getByText('Your comparison is ready')).toBeVisible({ timeout: 90_000 });

  await page.getByRole('button', { name: 'Publish to board' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  // Locked decision 4: the Prompt disclosure is gone. The Prompt is shown once
  // per response column instead, so it is already on screen.
  await expect(page.getByText(prompt).first()).toBeVisible();
});

test('Bring your own response: pick Written by, paste, run and publish', async ({
  page,
}) => {
  const title = `E2E pasted reply ${Date.now()}`;
  const prompt = 'Explain where an API gateway belongs in a queue-based system.';
  const reply =
    'The gateway validates and authenticates, then hands the message to the queue. Workers own the retries.';

  const signedIn = await page.request.post('/api/dev/user', { data: { handle: 'mira' } });
  expect(signedIn.ok()).toBeTruthy();

  await page.goto('/new');
  await page
    .getByPlaceholder('Write the prompt every model will answer…')
    .fill(prompt);

  const bringYourOwn = page.getByRole('switch', { name: /Bring your own response/ });
  await expect(bringYourOwn).toHaveAttribute('aria-checked', 'false');
  await bringYourOwn.click();
  await expect(bringYourOwn).toHaveAttribute('aria-checked', 'true');

  // Closed frontier Models are visibly distinct from open-weight ones in both
  // pickers, so a reader is never misled about what ran.
  const writtenBy = page.getByLabel('Written by');
  await writtenBy.click();
  const listbox = page.getByRole('listbox', { name: 'Written by' });
  await expect(
    listbox.getByRole('group', { name: 'Open weights · Fly' }),
  ).toBeVisible();
  await expect(
    listbox.getByRole('group', { name: 'Open weights · Super Heavy' }),
  ).toBeVisible();
  await expect(listbox.getByRole('group', { name: 'Frontier API' })).toBeVisible();
  await expect(
    listbox
      .getByRole('group', { name: 'Frontier API' })
      .getByRole('option', { name: 'Claude Opus 5.5' }),
  ).toBeVisible();
  // Every Model is a peer: no previous-release marker and no disclosure.
  const middleLlama = listbox.getByRole('option', { name: 'Llama 3.3 70B' });
  await expect(middleLlama).toBeVisible();
  await middleLlama.click();
  await expect(writtenBy).toContainText('Llama 3.3 70B');
  await expect(writtenBy).not.toContainText('(previous)');

  await page.getByPlaceholder(/Paste what Llama 3\.3 70B wrote/).fill(reply);

  await expect(
    page.getByText('1 of 4 selected · 1 pasted', { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator('[data-selected-models]')
      .getByText('PASTED', { exact: true }),
  ).toBeVisible();

  await page
    .locator('[data-model-section="light"]')
    .getByRole('button', { name: /Qwen3\.8 27B/ })
    .click();
  await expect(
    page.getByText(
      'Llama 3.3 70B uses your pasted output. The others run on their hosted APIs.',
    ),
  ).toBeVisible();

  await page.getByPlaceholder("What's being compared?").fill(title);
  await page.getByRole('button', { name: 'Coding', exact: true }).click();

  const run = page.getByRole('button', { name: 'Run on 2 models' });
  await expect(run).toBeEnabled();
  await expect(page.getByText(/1 hosted API call · ~\d+s/)).toBeVisible();
  await expect(
    page.getByText(
      '1 turn × 1 model = 1 call · Llama 3.3 70B comes from your pasted output',
    ),
  ).toBeVisible();

  await run.click();
  await expect(page).toHaveURL(/\/comparisons\/[^/]+\/job$/, { timeout: 30_000 });
  await expect(page.getByText('Your comparison is ready')).toBeVisible({
    timeout: 90_000,
  });

  await page.getByRole('button', { name: 'Publish to board' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByText(reply).first()).toBeVisible();
});

test('turning Bring your own response off returns the Model to the generated set', async ({
  page,
}) => {
  const prompt = 'Explain optimistic locking in one sentence.';

  const signedIn = await page.request.post('/api/dev/user', { data: { handle: 'mira' } });
  expect(signedIn.ok()).toBeTruthy();

  await page.goto('/new');
  await page
    .getByPlaceholder('Write the prompt every model will answer…')
    .fill(prompt);

  const bringYourOwn = page.getByRole('switch', { name: /Bring your own response/ });
  await bringYourOwn.click();
  await page.getByLabel('Written by').click();
  await page
    .getByRole('listbox', { name: 'Written by' })
    .getByRole('option', { name: 'Qwen3.8 27B' })
    .click();
  await page.getByPlaceholder(/Paste what Qwen3\.8 27B wrote/).fill(
    'A version column rejects a write when the row changed since it was read.',
  );

  await page
    .locator('[data-model-section="middle"]')
    .getByRole('button', { name: /Llama 3\.3 70B/ })
    .click();
  await expect(
    page.getByText('2 of 4 selected · 1 pasted', { exact: true }),
  ).toBeVisible();

  await bringYourOwn.click();
  await expect(bringYourOwn).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('2 of 4 selected', { exact: true })).toBeVisible();
  await expect(
    page.locator('[data-selected-models]').getByText('PASTED', { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText(
      'Every selected model runs on its hosted API. Readers can swap either side.',
    ),
  ).toBeVisible();
  await expect(
    page.getByText('1 turn × 2 models = 2 calls · every model is generated'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run on 2 models' })).toBeEnabled();
});
