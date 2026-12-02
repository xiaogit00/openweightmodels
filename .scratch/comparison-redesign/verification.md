# Verification: comparison redesign (ticket 04)

Ticket: [04 — Verification](./issues/04-verification.md)
Date: 2026-12-02

The cross-screen pass for options 1c and 2a: the browser suite, fresh pixel
baselines in both themes at 1440 and 360, accessibility and responsive checks,
and the repository-wide guard that the Base/Challenger vocabulary has not
returned.

## Gates

| Gate | Result |
|---|---|
| `pnpm typecheck` | Pass |
| `pnpm --filter @owm/core test` | Pass (346 passed, 1 skipped) |
| `pnpm --filter @owm/web test` | Pass (202 passed) |
| `pnpm test:e2e` | Pass (97 passed, 1 skipped) |

`MOCK_DELAY_MS` in `e2e/config.ts` moved from 5 to 28 so the Job's generating
state is long enough to capture deterministically. Every ready timeout still
has ample headroom (the slowest multi-Turn fixture settles in well under 30s).

## Vocabulary guard

`packages/core/test/vocabulary.test.ts` walks:

- `apps/web/src`, `packages/core/src`, `e2e`
- `README.md`, `BACKEND.md`, `GLOSSARY.md`

and fails on `Challenger`, `Base model`, `Base output`, `Base response`,
`isBase`, `baseModelId`, `baseSnippet`, `challengerSnippet`,
`MAX_CHALLENGERS`, `addModelToComparison`, or a file named after Challenger.
The only permitted mentions are the two suppression aliases in `GLOSSARY.md`:
`_Avoid_: base output, base response…` under **Author-supplied response** and
`_Avoid_: base model, …` under **Author-supplied Model**. They exist to stop
writers reaching for the retired words; the guard skips only those two lines.

Allowed exceptions, deliberately outside the scanned roots:

- Historical ADRs `docs/adr/0001-*`, `0008-*` and `0009-*`, which record the
  decisions as they were taken.
- The `design_handoff_*` folders, which are frozen design references.
- The closed `.scratch/ui-redesign/` spec and its tickets, whose decision 3 is
  explicitly superseded by ADR 0015. Its superseded note is the pointer to this
  effort.
- Migration tests that describe the old rows (`peer-models-migration.test.ts`)
  use the old terms as history, not as current vocabulary.

`MAX_MODELS` is the only cap variable in `.env.example`, `docker-compose.yml`,
`infra/lib/foundation-stack.ts` and `e2e/config.ts`, and the vocabulary guard
asserts that; `packages/core` reads it in `comparisons.ts`, the New Comparison
page and the Comparison page.

The old `tone="base"` visual variant (the accent tile for an author-supplied
Model) is now `tone="accent"`, and the CSS classes are `.chip-accent` /
`.monogram-accent`. The test file names `add-challenger*.spec.ts` and
`add-challenger.test.ts` were renamed to `add-model*`.

## Visual baselines

`e2e/visual.spec.ts` captures every state at 1440×900 and 360×800 in both
themes (48 files in `e2e/visual.spec.ts-snapshots/`):

- Board.
- New comparison: write empty, write filled with a pasted reply, upload empty,
  upload with a file.
- Comparison: default pair, swapped pair, picker menu open, multi-Turn with
  annotations.
- Job: generating, ready with an author-supplied Model, ready with every Model
  generated.

The baselines assert the new copy: `Models to compare`, `N of 4 selected`,
`PASTED` / `IMPORTED`, and the absence of Base/Challenger phrases on the
Comparison. Dynamic values (token counts, latency, job ids, progress, streamed
status, relative times) are masked so the pins describe layout, not timing.

Geometry is unchanged and measured:

- New comparison: 1200px shell, two-column wrapping flex, 48px column gap,
  360px aside cap.
- Comparison: 1280px shell, 32px gutter, two equal 46px headers in a 16px-gap
  grid sticky at 53px, 32px picker button, 32×30 swap button centred in the
  gap 9px from the header's outer top (8px inside its 1px border).
- Board: 53px header, 38px ticker, 248px sidebar, 32px gutter, 16px card gap.
- Job: 1200px shell, 32px gutter.

## Accessibility and responsive

- `e2e/a11y.spec.ts` runs axe in both themes on Board, Comparison,
  multi-Turn Comparison, New Comparison (collapsed and pasted states), Job and
  the export guide. It also asserts the "Bring your own response" `switch` and
  `aria-checked`, the prompt-source `group` with `aria-pressed`, and the picker
  button's "Change the left/right model, showing …" name.
- The author-supplied picker button includes `PASTED` / `IMPORTED` in its
  accessible name (visible tag first), closing the label-in-name violation that
  the first run found. Menu rows keep their native name and add hidden status
  text instead of an overriding `aria-label`.
- `e2e/keyboard.spec.ts` opens both header pickers with Enter and Space, moves
  through the response rows with the arrow keys, closes with Escape and checks
  that focus returns to the trigger. It also reaches the labelled "Swap sides"
  button and verifies the 2px accent focus ring with a 2px offset (also checked
  on the switch).
- `e2e/responsive.spec.ts` checks 768px and 360px: each Turn stacks
  Prompt → left reply → right reply, the Prompt paints once, headers are
  `position: static` and stacked, the swap button stays inside the viewport,
  and there is no horizontal scroll.

## Manual pass mapped to tests

| Manual step | Covered by |
|---|---|
| Write a prompt, select four Models, all called, four Responses, publish available | `peer-models.spec.ts` "four selected Models…" |
| Bring your own response, three more Models, author not called, `PASTED`, three calls | `peer-models.spec.ts` "an author-supplied Model…"; `write-prompt.spec.ts` |
| Upload a conversation, one other Model replays every Turn, `IMPORTED` | `import-conversation.spec.ts`; `conversation-replay.spec.ts` |
| Any Model either side, swap, add from either menu, new Model streams on that side | `swap-sides.spec.ts`; `add-model.spec.ts`; `peer-models.spec.ts` "added from the left menu" |
| Annotate, swap, the Annotation follows its Response | `swap-sides.spec.ts` "swapping keeps an annotation…" |
| Copy link keeps the pair; legacy `?model=` opens on the right | `peer-models.spec.ts` "a copied link…"; `swap-sides.spec.ts` URL test |
| Retry and Skip only on platform Responses | `peer-models.spec.ts` author-supplied test (no controls); core `add-model.test.ts` / `jobs.test.ts` API regressions |
| Reader never sees a generating Model; the Author does | `add-model.spec.ts`; `add-model-multi-turn.spec.ts`; `peer-models.spec.ts` left-menu streaming marker |
| Both themes, 1440 and 360, signed in and out | `visual.spec.ts`, `a11y.spec.ts`, `responsive.spec.ts` |

## Known deviations

- Ticket 03 infers `PASTED` / `IMPORTED` from the Turn count because only
  `responses.source` is stored. A one-Turn uploaded conversation therefore
  reads `PASTED`. The visual and manual passes accept this; recording the
  creation mode remains the clean fix if the distinction matters.
- The mobile New comparison baselines are full-page (360×~9000) so both steps
  and the live preview are reviewed. This makes them sensitive to registry
  changes, which the seeded E2E registry keeps deterministic.
- The Board pagination spec aborts the live Board stream for the duration of
  its two-request check. A live arrival between the requests can legitimately
  re-rank the Board and change the page count; the live path has separate
  coverage in `board.spec.ts` and `journey.spec.ts`.
