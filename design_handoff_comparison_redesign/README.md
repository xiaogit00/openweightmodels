# Handoff: New Comparison (run-a-prompt first) + Comparison (both sides switchable)

## Overview

Two frontend redesigns for OpenWeightModels:

1. **New Comparison → option 1c "Steps".** The default flow is now *write a prompt, pick 2–5 models, run*. Bringing your own response (paste one model's reply to save an API call) and uploading a whole conversation are secondary paths.
2. **Comparison → option 2a "Header pickers".** Both columns can show any model. The left column is no longer fixed to the Base model. Each column header has a model picker, and a ⇄ button swaps the two sides.

The backend keeps the existing terms **Base model** and **Challenger**. Only the frontend changes how they are presented, apart from the one exception in §5.

## About the design files

`design-reference/` contains **design references built in HTML**. They are prototypes that show the intended look and behavior, not production code. Recreate them in the app's existing stack (Next.js app in `apps/web`, tokens in `apps/web/src/app/globals.css`) using its components and patterns. Do not ship the HTML.

- Each prototype contains a dashed **"DESIGN OPTION"** bar at the top and alternative options (1a/1b, 2b). **Implement only 1c and 2a.** Leave out the option bar and the other options.
- To view the prototypes, serve the folder (`npx serve design-reference`) and open:
  - `New Comparison v2.dc.html?option=1c&state=filled`. `state` can be `filled | empty | paste | import`.
  - `Comparison v2.dc.html?option=2a`. You can add `&scenario=multi-turn`, `&ann=1` and `&theme=light`.
- The prototypes fake the API calls with timers and use sample data. Treat that as demo behavior, not requirements.

## Fidelity

**High-fidelity.** Final colors, type, spacing and interactions, built on the existing token system. Match it closely, but use the codebase's existing primitives (buttons, listbox, combobox, chips, cards).

---

## 1. New Comparison — option 1c "Steps"

### Layout (unchanged from today)
- 1200px container, padding `28px 32px 80px`.
- The form is in the wide column (`flex: 999 1 520px`). The sticky aside sits beside it (`flex: 1 1 280px; max-width: 360px; top: 93px`) with a gap of `40px 48px`. Below about 1100px the aside wraps under the form.
- Form sections are stacked with a 20px gap.
- Page head:
  - H1 "New comparison": Space Grotesk 500, 30px, line-height 1.15, letter-spacing −0.02em.
  - Subtitle at 14.5px/1.6, `--color-neutral-300`, max-width 620px: *"Write a prompt and pick up to five models. We call each model's hosted API and line the responses up side by side."*
- Every step is a card:
  - padding 24px, gap 18–20px
  - background `--color-bg`, border `1px solid --color-neutral-700`, radius `--r-lg`
  - header row: a 26×26 step marker, then the step title (Space Grotesk 500, 18px), then right-aligned meta
- Step marker:
  - Incomplete: number on `--color-neutral-800`, text `--color-neutral-300`.
  - Complete: a check icon on `--color-accent-800`, text `--color-accent-100`.

### Step 1 · Prompt
**Header right:** a segmented control `[✎ Write a prompt] [⇪ Upload a conversation]`.
- **Write a prompt is the default.**
- Segmented styles:
  - Container: padding 3px, gap 2px, `--color-surface`, border `--color-neutral-800`, radius `--r-lg`.
  - Buttons: height 30px, padding 0 12px, 13px/500.
  - Active button: background `--color-neutral-700`, text `--color-text`.
  - Inactive button: transparent, text `--color-neutral-400`.

**Write a prompt tab**
1. **Prompt field.**
   - Label "Prompt", with a counter `N / 10,000` on the right (shown only when the field is non-empty).
   - Textarea: 5 rows, padding 12px 14px, 14.5px/1.6, border `--color-neutral-700`, radius `--r`.
   - Placeholder: "Write the prompt every model will answer…"
2. **"Bring your own response" switch row** (`role="switch"`, `aria-checked`).
   - Container: a bordered box with radius `--r-lg`.
   - Row layout: padding 14px 16px. An 18×18 checkbox square sits on the left; the title and description are in the middle; the badge is on the right.
   - Title: "Bring your own response" (14px/500).
   - Description (13px/1.5, `--color-neutral-400`): *"Already ran this prompt somewhere? Paste one model's reply. It becomes the Base output and that model isn't called again."*
   - Right badge: "Saves 1 call" (22px tall, `--color-neutral-800`, 12px).
   - Off: border `--color-neutral-700`, transparent background, empty box with a `--color-neutral-600` border.
   - On: border `--color-accent-700`, background `--color-accent-900`, box filled `--color-accent` with a check in `--on-accent`.
   - When on, it expands below the row (padding `2px 16px 16px 46px`, so it lines up under the title) to show:
     - **Written by:** a listbox button (40px, max-width 420px) that shows the model's initials tile and name, or "Select model…". The popover (max-height 320px) is grouped `OPEN WEIGHTS · FLY` … `OPEN WEIGHTS · SUPER HEAVY`, `FRONTIER API`, with a check on the selected item.
     - **Base output:** a textarea, 6 rows, max 100,000 chars. Placeholder: "Paste what {model} wrote…"

**Upload a conversation tab** (same as today)
- **Empty:**
  - Dashed dropzone (`1.5px dashed --color-neutral-600`, background `--color-surface`, padding 36px 24px). While dragging: border `--color-accent`, background `--color-accent-900`.
  - Copy: "Drop a .md file, or **browse**". The hint below mentions AI Exporter, front-matter `prompt:` and plain markdown.
  - Then the "How to get this file" panel: 3 numbered steps, an AI Exporter Chrome Web Store link, "Download a sample export" and "Read the export guide".
- **With a file:**
  1. File row: tile, name, `size · lines · turns`, and a Replace button.
  2. **Generated by** listbox (same component as "Written by").
  3. "Check every turn before running", with turn cards. Each card has a TURN n micro-label, the Prompt as a right-aligned bubble, and the Reply clamped to 3 lines.
  - Keep all the existing import warnings.
- Footer: "Limits: Up to 6 turns · 0.5 MB file · 100,000 characters".

### Step 2 · Models to compare / Compare against
- **Title:**
  - "Models to compare" when the author has no response of their own (every model is generated).
  - "Compare against" when Bring your own response is on, or in Upload mode.
- **Header right:**
  - `N of 5 selected`, or
  - `N of 4 selected · plus your response` / `· plus your conversation`.
- Body, the same as today's step 2:
  - Search field: 40px, placeholder "Search by name, publisher or weight class…".
  - Weight-class tab bar: All sizes · Fly · Feather · Light · Middle · Heavy · Super Heavy · Frontier, each with the six-bar glyph and a `count · range` line.
  - **SELECTED** chips (see below).
  - One section per class with model cards (initials, name, `publisher · params · ~eta`, memory bar, GB), as today.
  - Cards are disabled at 45% opacity once the cap is reached.
  - Footnote about the 4-bit log scale.

**SELECTED chips (new behavior)**
- Each chip is 32px tall. It contains: a 20px initials tile, the name, a mini weight glyph, an optional tag, and a × remove button.
- **The first chip is the Base.**
  - Style: border `--color-accent-700`, background `--color-accent-900`, tile `--color-accent-800`/`--color-accent-100`.
  - Tag: `BASE`, or `BASE · PASTED` / `BASE · IMPORTED` when the author supplied it.
  - Tag style: 9px/600, letter-spacing 0.08em, 1px `--color-accent-700` border, text `--color-accent-200`.
- Other chips are neutral (border `--color-neutral-700`, transparent background).
- **Clicking a non-Base chip makes it the Base** (moves it to the front). This only works when the author has no response of their own; the chip's title tooltip reads "Make {model} the Base".
- Helper line under the chips (12.5px, `--color-neutral-400`), depending on the situation:
  - No own response, ≥2 models: "The first model is the Base and opens on the left. Click a model to make it the Base — readers can swap either side."
  - Fewer than 2 models: "Pick two to five models. Each one is called once per turn."
  - Own response: "{model} uses your pasted output. The others run on their hosted APIs."
  - Upload: "Every other model replays each turn of your conversation."
  - Author model not chosen yet: "Choose which model wrote your response." / "Choose which model generated the conversation above."
- The author-supplied model shows in the catalogue as selected but disabled, with the subline "Your output · not called".

### Step 3 · Details
Unchanged from today: title (200 chars, filled in from the prompt until edited), category chips with the find-or-create combobox (caps: 6 selected, 3 new), and Low / Med / High effort cards. The step marker turns complete when there is a title and at least one category.

### Submit row
- Primary button: the only accent fill on the page. Height 42px, padding 0 20px, 14px/500, play icon.
  - Ready: label `Run on N models`. Disabled (`--color-neutral-800` background, `--color-neutral-400` text): label "Run comparison".
  - Submitting: label "Scheduling…" with a spinning `circle-notch` icon.
- **On submit → Job page.**
- Hint text next to the button (13px, `--color-neutral-300`). It names the first thing that's missing, in this order:
  - Write mode: "Write a prompt to continue" → "Choose which model wrote the pasted output" → "Paste {model}'s output to continue" → "Pick at least two models to run" / "Pick one more model to compare against".
  - Upload mode: "Upload a conversation to continue" → "Choose which model generated the conversation" → "Pick at least one model to compare against".
  - Ready: `N hosted API calls · ~Ts`, where T is the slowest selected model's ETA.
- Estimate line under it (12.5px, `--color-neutral-400`): `T turns × M models = K calls`, followed by either `· the Base is generated too` or `· {model} comes from your pasted output / conversation`.

### Aside · ON THE BOARD
The same card as today, fed by:
- Base = first model, or the author's model.
- Base excerpt = the pasted output, the first imported reply, or the italic *"Generated after you run"*.
- Challenger = second model + "+N more".
- Until the author picks their model in Upload / Bring your own response, the Base slot shows "Base model" as a placeholder.

---

## 2. Comparison — option 2a "Header pickers"

Everything not listed here stays as today: page head, annotations, turn rail, Discussion, failure and pending states, and Author-only controls.

### Column headers (now symmetric)
- Both sticky headers (top 53px, height 46px, background `--color-surface`, border `--color-neutral-700`, radius `--r-lg --r-lg 0 0`) contain:
  1. **A model picker button.** Height 32px, padding 0 10px 0 8px, border `--color-neutral-700`, background `--color-bg`, 14px/500.
     - Contents: an optional `BASE` tag, the model name, a spinner while generating, and a caret.
     - Open: border `--color-accent`, background `--color-accent-900`.
     - `aria-label`: "Change the left/right model, showing {model}".
  2. The weight-class chip, as today.
  3. Flexible space.
  4. The token/latency meta for that side.
- The `BASE` tag (9px/600, accent-700 border, accent-200 text, tooltip "Base model · the author's reference response") follows the Base model wherever it is shown. It appears in the header button, in the menu rows, and in Discussion filter labels if you choose to.
- The 24px reply avatar uses the accent tile (`--color-accent-800`/`100`) for the Base model and the neutral tile for others, on whichever side it appears.

### Swap button
- A 32×30 button centered in the 16px column gap: `position:absolute; left:-25px; top:8px` inside the right header, with the right header's left padding increased to 18px.
- Style: border `--color-neutral-700`, background `--color-bg`, `box-shadow: 0 0 0 4px var(--color-bg)` so it cuts cleanly across the gap, and the `arrows-left-right` icon.
- Tooltip and `aria-label`: "Swap sides".
- It swaps the left and right models and closes any open menu or annotation popover.

### Picker menu (one component, used on both sides)
- 360px wide (max 100% − 16px), anchored under the button, with the `pop` 150ms animation.
- Label: `SHOW ON LEFT · N RESPONSES` or `SHOW ON RIGHT · N RESPONSES`.
- One row for every existing response: the Base model plus all Challengers, 36px each.
  - Each row has: initials tile, name, `BASE` tag if applicable, and the weight-class mini chip.
  - The current model on this side gets a check and `--color-neutral-800` background. A generating model shows a spinner.
  - **The model currently shown on the other side** replaces its class chip with "⇄ On right · swap" (or "On left · swap"). Picking it swaps the sides.
- `ADD A MODEL`: remaining models with their ETA. Adding one shows it on **the side whose menu was used** and starts a Replay. Keep today's rule that only the Author can do this on a published Comparison.
- Footnote: "Picking the model shown on the other side swaps them. New models run the same prompt through their hosted API."

### Rules
- The two sides always show different models. Choosing the other side's model swaps them rather than duplicating.
- Default view: left = Base model, right = first Challenger.
- Turn alignment, annotation offsets per Response/Turn, copy buttons and pending/failed/skipped states all work the same on either side.
  - In the prototype the turn cells are generated from a `[left, right]` array, so both columns use one cell component.
- Readers never see an unfinished Challenger, whichever side it would be on.
- **Optional:** reflect the sides in the URL (e.g. `?l=<modelSlug>&r=<modelSlug>`) so links keep the chosen pair.

### State
`models: modelId[]` (Base first, then Challengers in creation order), `left: modelId`, `right: modelId`, `openMenu: 'left' | 'right' | null`.
- `assign(side, id)`: if `id` is on the other side, swap the two; otherwise set this side to `id`.
- `swap()`: exchange left and right.
- `addModel(id, side)`: append to `models`, set `side = id`, then start the Replay.

---

## 3. New Comparison state model

```
mode:     derived — 'write' unless own === 'import'
own:      null | 'paste' | 'import'      // author-supplied Base
ownId:    modelId | null                 // the "Written by" / "Generated by" model
pasteOut: string                         // pasted Base output (≤100,000 chars)
file:     parsed upload | null           // turns[], name, size, lines
prompt:   string                         // ≤10,000 chars
sel:      modelId[]                      // models the platform will call, in order
```
- Displayed models = `own && ownId ? [ownId, ...sel] : sel`. Index 0 is the Base. If `own` is set but `ownId` is still empty, no model is labelled Base.
- Cap: `sel.length ≤ 5` without `own`, and `≤ 4` with `own` (1 Base + 4 Challengers, the same as today).
- Calls = `turns × sel.length`. An author-supplied model is never called.
- Turning Bring your own response **on** sets `own='paste'` with `ownId=null`, and the author then chooses "Written by". Picking a model removes it from `sel`.
- Turning it **off** clears `own` and puts `ownId` back at the front of `sel` as a generated Base.
- Switching to Upload sets `own='import'` and `ownId=null`. Switching back to Write clears `own`.
- Submit is enabled when:
  - Write mode: a prompt is present and, if pasting, both `ownId` and `pasteOut` are set. At least 2 displayed models are required.
  - Upload mode: a file is loaded, `ownId` is set, and `sel ≥ 1`.

## 4. Backend implications

The only behavior change that needs backend work: in the default Write flow with no response of the author's own, **the Base output is generated by the platform**. Today the rule is that it never is. Concretely:
- Without an author response, the Base is the first selected model, and its Response is generated like any Challenger's.
- With an author response (paste or upload), nothing changes from today: the Base output is author-supplied, `sel` holds the Challengers, and the 4-Challenger cap applies.
- Unchanged limits: 4 Challengers, 6 Turns, 0.5 MB upload, 10,000 chars per Prompt, 100,000 per Conversation, title 200, categories 6 / 3 new.

## 5. Design tokens

All values come from the existing theme variables. No new colors were added. They are listed in full in `design-reference/tokens.css` and summarized below.

| Token | Dark | Light |
|---|---|---|
| `--color-bg` | #0a0c0b | #ffffff |
| `--color-surface` | #121513 | #f6f7f7 |
| `--color-text` | #e8ebe8 | #091a23 |
| `--color-accent` | #a3e635 | #dc382c |
| `--color-accent-100/200/300` | #ecfccb / #d9f99d / #bef264 | #5c130d / #a8241a / #c42e22 |
| `--color-accent-600/700/800/900` | #65a30d / #3f6212 / #263c0f / #17240b | #f08a82 / #f6bdb8 / #fbdcd9 / #fdeeec |
| `--color-neutral-200/300/400` | #d4d6d4 / #a9ada9 / #858a86 | #2d3b43 / #4e5a61 / #6b757b |
| `--color-neutral-500/600/700/800` | #646966 / #4a4f4c / #2e3330 / #1d211f | #8a9297 / #b4babd / #d9dddf / #ebedee |
| `--on-accent` | #0a0c0b | #ffffff |
| `--r` / `--r-lg` | 2px / 4px | 6px / 12px |
| `--shadow-lg` | 0 0 0 1px #2e3330, 0 16px 40px rgba(0,0,0,.6) | 0 0 0 1px #d9dddf, 0 16px 40px rgba(9,26,35,.12) |

**Type:**
- Space Grotesk 500 for H1 30px, step titles 18px and H2 20px.
- Geist 400/500/600 for body text at 14.5px, secondary text at 13–13.5px and meta at 12–12.5px.
- Space Mono for initials, GB labels and code.
- Micro-labels: 10.5px/500, letter-spacing 0.08em, uppercase, `--color-neutral-400`.
- Tags: 9px/600, letter-spacing 0.08em.

**Motion:** `pop` (opacity + translateY −4px → 0, 150ms ease-out) for menus, `spin` 1s linear for pending states, and `shimmer` 1.2s for skeletons.

**Rules:** one accent fill per screen (the primary CTA), 2px accent focus ring with 2px offset, and always check both themes.

## 6. Assets
- Icons: Phosphor 2.1.1, regular + fill. New icons used: `arrows-left-right` (swap, "on other side"), `play` (Run), `clipboard-text`, `lightning`, `check`.
- No images. Model tiles are text initials.

## 7. Files
- `design-reference/New Comparison v2.dc.html`: New Comparison prototype. Implement **1c**. The 1c markup is the `isC` blocks; Details, Submit and Aside are shared.
- `design-reference/Comparison v2.dc.html`: Comparison prototype. Implement **2a**. The header markup is the `heads` loop; turn cells are the `t.cells` loop.
- `design-reference/support.js`: runtime needed to open the prototypes. Not for production.
- `design-reference/tokens.css`: both themes' variables.
- Previous design pack and real-app captures: the original `design_handoff_claude/` folder (README, REDESIGN-SPEC.md, DESIGN-DELTA.md) is still the reference for everything not covered here.
