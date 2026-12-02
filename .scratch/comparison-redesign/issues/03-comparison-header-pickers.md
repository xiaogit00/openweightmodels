# 03: Redesign Comparison — 2a "Header pickers"

**What to build:** Symmetric column headers with a Model picker on each side, a swap button in the gap, and one picker menu that can switch sides, swap, or add a Model. The left column is no longer fixed; any visible Model can sit on either side.

**Blocked by:** 01.

**Status:** done.

**Design source:** §2 of `design_handoff_comparison_redesign/README.md` and `design_handoff_comparison_redesign/design-reference/Comparison v2.dc.html?option=2a`, with `&scenario=multi-turn`, `&ann=1`, `&theme=light`. Implement only 2a; leave out the DESIGN OPTION bar and 2b. The prototype's generated turn cells and timers are demo behaviour.

## Column headers

- [ ] Both sticky headers (top 53px, height 46px, `--color-surface`, `neutral-700`, radius `--r-lg --r-lg 0 0`) are symmetric and contain:
  1. a 32px model picker button (`0 10px 0 8px`, `neutral-700`, `--color-bg`, 14px/500) with an optional `PASTED` / `IMPORTED` tag, the Model name, a spinner while generating, and a caret. Open: `accent` border, `accent-900` background. `aria-label`: "Change the left/right model, showing {model}".
  2. the weight-class chip, as today;
  3. flexible space;
  4. the token/latency meta for that side.
- [ ] Replace every `BASE` badge with `PASTED` or `IMPORTED` on the author-supplied Model (9px/600, 0.08em, `accent-700` border, `accent-200` text). It follows that Model wherever it is shown: header button, menu rows, and Discussion filter labels if convenient. Platform-generated Models carry no tag.
- [ ] The 24px reply avatar uses the accent tile (`accent-800` / `accent-100`) for the author-supplied Model and the neutral tile for every platform Model, on whichever side it appears.
- [ ] Remove the static left `BASE` header entirely.

## Swap

- [ ] A 32×30 button centred in the 16px column gap: `position:absolute; left:-25px; top:8px` inside the right header, with the right header's left padding increased to 18px. `neutral-700` border, `--color-bg`, `box-shadow: 0 0 0 4px var(--color-bg)`, `arrows-left-right` icon. `aria-label` and tooltip "Swap sides".
- [ ] Swapping exchanges `left` and `right` and closes any open picker menu and annotation popover.

## Picker menu (one component, both sides)

- [ ] 360px wide (max `100% − 16px`), anchored under the button, with the `pop` 150ms animation.
- [ ] Label: `SHOW ON LEFT · N RESPONSES` or `SHOW ON RIGHT · N RESPONSES`, where N is the number of visible Models.
- [ ] One 36px row per visible Model, ordered by `model_position`: initials tile, name, `PASTED`/`IMPORTED` when applicable, and the weight-class mini chip. The current side's Model gets a check and `neutral-800` background. A generating Model shows a spinner.
  - The Model currently on the other side replaces its class chip with "⇄ On right · swap" / "On left · swap". Picking it swaps the sides.
- [ ] `ADD A MODEL`: remaining registry Models with their ETA. Keep the existing add-model search and the multi-turn "answers N turns / X calls" confirmation; the design's list omits them, but dropping them would regress today's add flow. Adding a Model shows it on **the side whose menu was used** and starts a Replay. Only the Author can do this on a published Comparison; a ready draft still goes through the Job page.
- [ ] Footnote: "Picking the model shown on the other side swaps them. New models run the same prompt through their hosted API."

## Rules

- [ ] The two sides always show different Models. Choosing the other side's Model swaps them rather than duplicating.
- [ ] Default view: left = first visible Model by `model_position`, right = the next visible Model. If only one Model is visible, the right side keeps today's empty/add state.
- [ ] Turn alignment, annotation offsets per Response/Turn, copy buttons and pending/failed/skipped states work identically on either side. Drive both columns from one `[left, right]` pair and one cell component, as the prototype does.
- [ ] Readers never see a platform-generated Model with no finished Turn, whichever side it would be on. Once one Turn is done, later pending or failed Turns show as usual. The Author sees their own pending Models with a spinner.
- [ ] Responsive: below ~800px each Turn stacks Prompt → left reply → right reply, headers stop being sticky. The Turn rail still works.
- [ ] Turn rail, page head, annotations, Discussion, failure and pending states, and Author-only controls keep today's behaviour.

## URL and state

- [ ] `?l=<modelSlug>&r=<modelSlug>` holds the pair. Read `?model=<slug>` as the right side when `l`/`r` are absent or unknown, so old links still open sensibly.
- [ ] `copyLink()` writes `?l` and `?r`, removes `model`, and preserves unrelated params.
- [ ] Client state: `left: modelId`, `right: modelId`, `openMenu: 'left' | 'right' | null`, with the visible `models: modelId[]` ordered by `model_position`.
- [ ] `assign(side, id)`: if `id` is on the other side, swap; otherwise set that side.
- [ ] `swap()`: exchange the sides.
- [ ] `addModel(id, side)`: append optimistically, set that side to `id`, then start the Replay through `POST /api/comparisons/{id}/responses`.

## Tests and verification

- [ ] Update `e2e/model-pickers.spec.ts`, `add-challenger.spec.ts`, `add-challenger-multi-turn.spec.ts`, `comparison-weight-class.spec.ts`, `responsive.spec.ts` and `a11y.spec.ts` for the symmetric headers, the swap button and the new menu labels.
- [ ] Add coverage for: choosing the other side's Model swaps; the swap button swaps and closes menus; a reader sees two different Models; an old `?model=` link opens that Model on the right; swapping then annotating keeps the annotation attached to the same Response.
- [ ] Both themes. `pnpm typecheck` and `pnpm --filter @owm/web test` pass. Leave screenshot baselines to ticket `04`.

**Key files:** `apps/web/src/components/comparison-view.tsx`, `apps/web/src/components/comparison/comparison-responses.tsx`, `model-picker.tsx`, `turn-state.tsx`, `discussion.tsx`, `apps/web/src/app/comparisons/[id]/page.tsx`, `e2e/model-pickers.spec.ts`, `e2e/add-challenger*.spec.ts`.

**Implementation notes:** `comparison-view.tsx` already keeps the right-side slug in local state and writes `?model` with `history.replaceState`; extend that to an `l`/`r` pair rather than adding a router round-trip. The menu is one component rendered twice, keyed by side. Annotation anchoring and Discussion attribution are column-independent; do not add side-scoped keys.

**Out of scope:** New comparison, backend or schema changes, an N-way view, and any redesign of the page head, Turn rail or Discussion.

## Comments

Implemented on `ticket/comparison-03` (merged). Deviation: the `PASTED` / `IMPORTED` label is inferred from the Turn count (`turns.length > 1`), because only `responses.source` (`author` | `platform`) is stored and persisting the creation mode is out of scope. A one-Turn uploaded conversation therefore renders `PASTED`. Storing the mode would be the clean fix if that matters; ticket 04 should keep it in mind for the manual pass.
