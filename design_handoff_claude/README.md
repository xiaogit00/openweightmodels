# OpenWeightModels — New Comparison & Comparison design pack

A self-contained export of the **current** design of the two core authoring/reading
screens, plus the high-fidelity design source and notes for iterating on them.

- **Audience:** Claude Design (or a human designer) working on the next iteration.
- **Status:** the static captures are real renders of the running app on 2026-11-30,
  seeded with deterministic dev data. The design-reference files are the latest
  high-fidelity prototypes the app was built from.
- **Scope:** New Comparison and Comparison only. Board is included as context
  because both pages are entered from it and the New Comparison aside previews a
  Board card.

---

## 1. Start here

| I want to… | Open |
|---|---|
| See every file in one place | [`index.html`](index.html) |
| Look at the real New Comparison page | [`screens/dark/new-comparison.html`](screens/dark/new-comparison.html) (upload, filled), [`screens/dark/new-comparison-empty.html`](screens/dark/new-comparison-empty.html) (first run) and [`screens/dark/new-comparison-write.html`](screens/dark/new-comparison-write.html) (write mode with a pasted Base output) |
| Look at the real Comparison page | [`screens/dark/comparison.html`](screens/dark/comparison.html), [`screens/dark/comparison-annotated.html`](screens/dark/comparison-annotated.html), [`screens/dark/comparison-turns.html`](screens/dark/comparison-turns.html) |
| See the light theme | the same files under `screens/light/` |
| See full-page PNGs (no browser needed) | `screens/{dark,light}/screenshots/*.png` |
| Open the interactive design prototypes | serve `design-reference/` and open `Index.dc.html` |
| Read the full screen-by-screen spec | [`design-reference/REDESIGN-SPEC.md`](design-reference/REDESIGN-SPEC.md) |
| Read the spec for the latest delta (weight classes) | [`design-reference/DESIGN-DELTA.md`](design-reference/DESIGN-DELTA.md) |

The static captures are plain HTML with inlined CSS and local fonts. They open from
disk in any browser. JavaScript has been removed; links between captured screens work,
other links and buttons are inert. Hover, focus and responsive CSS still work.

---

## 2. What the product is

OpenWeightModels is a forum where people publish **side-by-side comparisons of
open-weight and frontier models answering the same conversation**. A reader should be
able to judge how models actually differ, not just read benchmark scores.

The two screens in this pack are the whole loop:

1. **New Comparison** — an Author brings a real conversation they had with one model
   (the Base model), then picks up to four Challengers to replay it through.
2. **Comparison** — readers read the Base output next to one Challenger at a time,
   annotate specific spans, and discuss the outputs.

A Comparison is a **Conversation of Turns**, not a single prompt. A Turn is one user
Prompt plus one Response per model. Most comparisons have one Turn; up to six is
supported. This is why the same prompt bubble repeats down both columns and why the
page has a turn rail in the multi-turn case.

### Vocabulary (use these words in the redesign)

| Term | Meaning | Avoid |
|---|---|---|
| **Comparison** | The published post. | thread, entry, run |
| **Conversation** | The ordered Turns every model answers. | chat, transcript |
| **Turn** | One Prompt + the replies it elicits. | message, round |
| **Prompt** | The user message of a Turn. | question, input |
| **Base output** | The author-supplied reply from their own session. | base response, upload |
| **Base model** | The model that produced the Base outputs. | source model |
| **Challenger** | A model the platform replays through the Conversation. | competitor, opponent |
| **Response** | One model's reply for one Turn (base or generated). | output, answer |
| **Replay** | One Challenger's Responses across every Turn. | chain, run |
| **Weight class** | Hardware tier of an open-weight model (Fly → Super Heavy). | size class, tier |
| **Run size** | Memory to run an open-weight model at 4-bit. | model size, footprint |
| **Annotation** | A threaded note on a character range of a Response. | highlight, comment |
| **Discussion** | The comparison-level comment thread. | comments, replies |

Full glossary: `GLOSSARY.md` in the repo root. Three ADRs matter for the design:
`docs/adr/0008-a-comparison-is-a-conversation.md` (Turns, Replay, failure semantics),
`docs/adr/0012-categories-are-entities-with-stable-slugs.md` (community categories)
and `docs/adr/0014-board-cards-are-side-by-side.md` (the card shape previewed in
New Comparison).

---

## 3. The design system in one screen

The app is **desktop-first and deliberately dense**, in two themes. Everything is
token-driven; a redesign should change tokens and layout, not hard-code colours.

- **Dark:** near-black `#0a0c0b`, lime accent `#a3e635`.
- **Light:** white, **red** accent `#dc382c`. The accent hue intentionally changes
  between themes; the ramp roles do not. `100` is strongest ink, `900` faintest fill.
- **Type:** Space Grotesk 500 for headings (H1 30px, H2 20px, step titles 18px);
  Geist 400/500/600 for body (14.5px base, 13–13.5px secondary, 12–12.5px meta);
  Space Mono for code and initials. Micro-labels are 10.5–11px uppercase, 0.08em.
- **Shape:** radii are 2px / 4px in dark, 6px / 12px in light. Shadows are ring +
  soft drop.
- **One accent fill per screen:** the primary CTA. Everything else is outlined
  (1px neutral-700) or ghost.
- **Icons:** Phosphor 2.1.1, regular + fill.
- **Motion:** `pop` 150ms for menus, `spin` for pending API calls, `shimmer` for
  skeletons, 70s ticker on the Board.
- **Focus:** 2px accent outline, 2px offset.

Full token table: `design-reference/tokens.css` and the top of
`design-reference/DESIGN-DELTA.md`. Current implementation tokens live in
`apps/web/src/app/globals.css`.

---

## 4. Screen 1 — New Comparison

**Job to be done:** turn a conversation I already had into a fair, replayable
comparison with as little friction as possible, and let me see what I am about to
publish before I spend API calls.

**Layout (1440px):** two columns inside a 1200px container. The form is the wide
column; a sticky 280–360px aside shows the live Board card. Below ~1100px the aside
drops under the form.

### Anatomy

1. **Page head** — H1 "New comparison" and one subtitle:
   *"Upload a conversation or write one prompt, then pick who to compare it against.
   We'll send every turn to each model's hosted API."*

2. **Step 1 — Base output** (card, numbered marker becomes an accent check when done)
   - Segmented mode switch: **Upload a conversation** / **Write a prompt**.
   - *Upload, empty:* full-width dashed dropzone ("Drop a .md file, or **browse**"),
     then a "How to get this file" panel with three numbered steps, a Chrome Web
     Store link to AI Exporter, a sample download and a guide link.
   - *Upload, with file:* file row (tile, name, `size · lines · turns`, Replace),
     then **Generated by** listbox (grouped by weight class, then Frontier) and a
     **Prompt · from front-matter** textarea.
   - *Turn review:* up to six Turn cards with the Prompt as a right-aligned bubble
     and the Reply clamped to three lines. Import warnings (truncated final reply,
     merged user messages, missing reply, raw chat paste, oversized file) live here.
   - *Write mode:* Base model listbox, Prompt textarea (10,000 char counter), and a
     **Base output** textarea ("Paste what the base model wrote…"). The platform
     does not generate the Base output; the author pastes it, and the step is
     incomplete until they do.
   - *Estimate:* `N turns × M models = K calls · ~T input tokens per model`, then
     `Limits: Up to 6 turns · 0.5 MB file · 100,000 characters`.

3. **Step 2 — Compare against** (card; header shows "N of 4 selected")
   - Search (name, publisher, weight class).
   - **Weight-class tab bar:** All sizes · Fly · Feather · Light · Middle · Heavy ·
     Super Heavy · Frontier, each with a six-bar size glyph and a `count · range`
     subline. Active tab is a neutral-700 fill. Tab is reflected in `?class=`.
   - SELECTED chips (initials, name, mini glyph, ×). Max four.
   - One section per populated class. Each section header carries a mini glyph, the
     class label, its range and a hardware hint. Model cards show initials tile,
     name, `publisher · params · ~eta`, a memory bar on one global log scale and the
     GB label. Frontier cards read "Size undisclosed".
   - Previous releases are no longer a concept; the curated catalogue replaced them.

4. **Step 3 — Details** (card)
   - Title input (200 chars) auto-filled from the Prompt until edited.
   - Category chips (12 presets) plus a combobox: browse community categories by
     count, search with prefix ranking, or create a new one. Caps: 6 selected,
     3 new per comparison. NEW chips are removable.
   - Effort cards Low / Med / High with the three-bar glyph and a short description.

5. **Submit row** — disabled accent button + a hint that names exactly what is
   missing; when ready it reads `N hosted API calls · ~Ts`. On submit: spinner,
   "Scheduling…", then the Job page (not straight to the Comparison).

6. **Aside — "ON THE BOARD"** — the exact Board card shape fed from the form
   (category, effort, turn count, title, Base badge/name/excerpt, first Challenger
   + "+N more", `@handle · Draft`), with the caption "Live preview of the card other
   people will see."

### States to design for

- First run (empty, disabled submit, "How to get this file" expanded).
- Upload parsing / parse errors / warnings.
- Filled upload with one to six Turns.
- Write mode with and without a Base output (the missing-Base hint is shown).
- Search with no matches; a class with no models; at the 4-model cap (unselected
  cards disabled at 45% opacity).
- Title auto-fill vs. touched; category combobox empty / searching / no result /
  create row; category caps reached.
- Submitting and a server/validation error.
- Both themes, plus 1440px and a narrow (≈390px) viewport.

### Hard rules (do not change without product sign-off)

Max 4 Challengers; max 6 Turns; 0.5 MB upload; 10,000 chars per Prompt; 100,000
chars per Conversation; title 200; categories 6 selected / 3 new. The Base output is
never generated by the platform. Submit goes to the Job page.

---

## 5. Screen 2 — Comparison

**Job to be done:** understand how two models answered the same conversation, point
at the exact difference, and talk about it — without losing the sense of a
conversation.

**Layout (1440px):** 1280px container. Page head, then a two-column response grid,
then Discussion (max 800px). The response columns are continuous cards: one sticky
header row and one grid row per Turn, so Turn N starts at the same height in both
columns. This alignment is the core reading device.

### Anatomy

1. **Page head**
   - Meta row: category chips, effort glyph + "Med effort", `·`, author initials
     badge, `@handle`, `· 7m ago`.
   - H1 title (max 900px).
   - Right actions: **Annotations** toggle with count; **Edit details** (author
     only); **Copy link** (confirms with "Copied").
   - When annotations are on: kind filter **All / Bug / Hallucination / Good /
     Question** with counts, and the hint "Select any text in a response to
     annotate it".

2. **Turn rail (multi-turn only)** — ‹ / › around "Turn 1 of 2", plus a "Jump to"
   segmented control. It follows scroll position and smooth-scrolls turns under the
   sticky headers.

3. **Response grid**
   - **Left header (Base, fixed):** BASE tag, model name, weight-class chip
     (mini glyph + class + Run size), token meta.
   - **Right header (switchable Challenger):** model picker button, "N responses",
     active model's token/latency meta. The weight-class chip sits after the picker.
   - **Model picker menu (340px):** RESPONSES (existing, check on active, spinner on
     generating) and ADD A MODEL (name + ETA). Adding selects the model and starts a
     Replay. Footnote: "Runs the same prompt through the model's hosted API."
   - **Turn cell:** TURN n micro-label + token meta, Prompt as a right-aligned
     neutral-800 bubble (max 85%), then the Reply: 24px model avatar, model name,
     markdown prose, code blocks (Space Mono, never wrap), sources, and a quiet copy
     button.
   - **Pending / failure states in place:** queued, calling, streaming with token
     count, shimmer skeletons, failed with the API error, skipped ("Stopped at turn
     N of M"), and "No response for this turn". Authors get Retry / Skip controls;
     readers never see a Challenger before its first finished Turn.

4. **Annotations**
   - Annotated prose: accent-900 background + 1.5px accent underline; code uses a
     translucent accent mix so code text stays legible.
   - Select text → floating **Annotate** button → 320px "New annotation" popover
     with kind chips, quote and textarea.
   - Click a span → thread popover with kind badge, participant count, quote,
     messages, upvote, reply.
   - Kind filtering dims/hides annotations that do not match.

5. **Discussion** (below the grid)
   - H2 + total count, filter **All / each model / General**.
   - Composer with an About chip row and Post.
   - Comments: avatar, author, time, optional "on <model>" chip, body, upvote,
     Reply, Report. One level of replies, indented with a left rule.
   - Empty state: "No comments yet. Be the first to share what you noticed."

### States to design for

- Single-turn reading, multi-turn reading (2 and 6 turns), annotations off/on,
  kind filter active, open thread, new-annotation popover.
- Challenger switching; add-model menu with zero / several remaining models;
  generating; streaming; failed; skipped; no response.
- Signed out (no edit, no voting), author (Retry/Skip, Edit details), suspended.
- Long code blocks, long prose, missing sources, narrow columns.
- Both themes.

### Hard rules

The left column is always the Base model. One Challenger is visible at a time; the
picker switches it. Turn alignment across columns must survive. Annotation offsets
are per Response/Turn. Votes cannot be cast on your own content. Readers do not see
unfinished Challengers.

---

## 6. What changed most recently

The current build includes the latest design delta:

- **Weight classes everywhere:** a six-bar size glyph, class labels and Run size on
  New Comparison cards/tabs/chips and on Comparison headers and menus. Class is
  Model metadata, never stored on the Comparison. Frontier is a display group, not a
  class.
- **Community categories:** Step 3 browses and creates categories; the Board lists
  them; caps are enforced on publish.
- **Grouped model browsing:** the weight-class tab bar filters the catalogue; the
  "Generated by" menu groups by class.

`design-reference/DESIGN-DELTA.md` is the exact spec for this delta. The rest of the
design source is in the interactive prototypes.

### Known divergences between the app and the prototype

The prototypes are design intent, not a mirror of the build. Verified differences:

| Area | Current app | Design reference |
|---|---|---|
| New Comparison, write mode | Requires a **Base output** textarea ("Paste what the base model wrote…"). The platform does not generate it, and the step stays incomplete until it is pasted. No extra API call. | The original prototype omitted the field and assumed the Base output was generated. **This copy has been patched to match the app**; see the editor's note in `REDESIGN-SPEC.md`. |
| New Comparison, write-mode selector | The label reads **"Generated by"** in both modes. | The prototype reads **"Base model"** in write mode. Either is defensible; pick one and use it consistently. |
| "Download a sample export" | Downloads `/samples/deepseek-export.md`. | Fills the form with the sample as a demo (documented in the spec). |
| Comparison actions | **Edit details** for the Author; **Retry / Skip** for the Author; **Add a model** only for the Author on a published Comparison. | Prototype shows none of the Author-only controls and does not gate the add-model menu. |
| Signed out / suspended viewers | Read-only; voting and posting disabled with explanatory copy. | Not represented. |

Keep these in mind when a prototype and a capture disagree: the capture is what
shipped.

---

## 7. Where the current design strains (starting points, not conclusions)

These are observations from the built screens and the code, offered as hypotheses to
test. Pick the ones worth exploring; do not treat them as a backlog.

1. **New Comparison is a very long page.** Step 2 alone is ~50 model cards across
   seven sections, so Step 3 and the submit button sit several screens below the
   fold. The sticky preview helps, but the author cannot see "where am I / what is
   left" while scrolling. Explore: a persistent step/progress affordance, collapsing
   completed steps, a shorter default model view, or a review step that gathers the
   three cards before submit.
2. **Step 2 has four layers before the first model** — search, class tabs, SELECTED
   chips, then class section headers. On a first visit the tabs and the section
   headers say the same thing twice. Explore whether the tab bar should replace the
   section headers, or whether sections should be the only grouping.
3. **The Base output is the real friction.** Uploading depends on a browser
   extension and a specific markdown shape; write mode makes the author paste a Base
   reply the platform will not generate. The page explains this in a help panel, but
   the model of "we replay the challengers, you supply the base" is easy to miss.
   Explore clearer framing of who generates what, and a lower-effort first run.
4. **The live preview is the only feedback loop.** It is narrow and sits beside a
   form that is much taller than it. Explore making the preview more useful at the
   moment of decision (e.g. a fuller preview near submit) without turning the page
   into a two-app layout.
5. **Comparison optimises for two models, but allows four.** The reader sees Base vs
   one Challenger; comparing three Challengers means switching tabs and remembering
   what the last one said. Explore a lightweight way to keep the set in view (an
   overview strip, a compare-two pinning model, or a summary of differences) while
   preserving the calm two-column read.
6. **Long content fights the split.** At 1280px each column is ~600px; code blocks
   scroll horizontally and long replies become tall. Turn alignment still works, but
   reading across a tall Turn is tiring. Explore typographic measure, code overflow
   affordances, or a focus mode that widens one column.
7. **Multi-turn navigation is a rail, not a reading mode.** The rail helps jump, but
   Turn 6 is still a long scroll from the head, and the sticky headers eat vertical
   space. Explore per-turn collapse, a turn-focused view, or a stronger position
   indicator.
8. **Discussion is below a very tall document.** Readers who want to talk about a
   specific difference must scroll past every Turn. Explore a Discussion entry point
   near annotations, a side panel, or tabs for Responses / Discussion.
9. **Annotations are powerful and hidden.** "Select any text" is the entire
   discoverability story for the best feature on the page. Explore an onboarding
   moment, a visible affordance on hover, or a first-annotation hint.
10. **Header metadata is dense.** Category chips, effort, author, time, annotations,
    edit, copy link, weight-class chips, token meta and response count all compete in
    the first 200px. Explore hierarchy: what does a reader need before the content?
11. **Narrow screens are under-designed.** The layout is desktop-first. Below ~800px
    the two columns need a deliberate answer (stack, toggle, or horizontal snap), and
    New Comparison's aside/form need a stated order.
12. **Accent hue changes between themes** (lime in dark, red in light). It reads as
    two brands. Decide whether that is intentional; if not, explore a single accent
    with theme-specific tints.

Also worth protecting: the calm, chat-like reading surface; the one-accent rule; the
aligned Turn grid; and the fact that failure states are explained in place rather
than as toasts.

---

## 8. Guardrails for the iteration

- **Keep every feature and interaction.** If something is not visible in a mock,
  keep it and restyle it. The interaction inventory is in
  `design-reference/REDESIGN-SPEC.md` (full spec) and `design-reference/DESIGN-DELTA.md`
  (latest delta).
- **Tokens only.** No new raw colours; add any new value to both themes.
- **One accent fill per screen.** Outlined or ghost for everything else.
- **Both themes, always.** Check light-mode accent text on accent-900 and accent
  bars against neutral-600.
- **Accessibility:** tri-state checkboxes, `aria-expanded`, glyphs are `aria-hidden`
  with the class always available as text or tooltip; annotations do not rely on
  colour alone; keyboard paths for tabs, combobox, menus and popovers.
- **Copy:** use the vocabulary above. "Challenger", not "competitor". "Base output",
  not "upload". "Turn", not "message".
- **No fake generation.** The prototype's 3.6s timers and local sample fill are demo
  behaviour, not product requirements.

---

## 9. Suggested brief for Claude Design

> Redesign the New Comparison and Comparison screens for OpenWeightModels. Use the
> real captures as the source of truth for what exists today and the design-reference
> prototypes for interaction detail. Keep the information architecture, features and
> vocabulary; improve hierarchy, pacing, readability and the feedback loop. Work in
> both themes and at 1440px and 390px. Prioritise: (a) making the long New
> Comparison flow feel navigable and finite, (b) clarifying the Base-output model,
> (c) helping readers hold 2–4 models in their head on Comparison, (d) surfacing
> annotations and discussion without burying the reading surface.
>
> Deliver: an annotated set of screens per state, a short rationale per screen, a
> component/token delta list, and open questions. Do not write production code.

Useful questions to answer in the deliverable:

1. What is the one thing a first-time author should understand before Step 2?
2. How does the author know how much is left without a wizard that hides context?
3. With four Challengers, what should "compare" mean at a glance?
4. Where should Discussion live relative to the responses?
5. Which of the 12 friction points above are worth solving now, and which are noise?

---

## 10. File map

```
design_handoff_claude/
├── README.md                     this file
├── index.html                    visual index of every file
├── screens/
│   ├── dark/                     real app renders, dark theme
│   │   ├── new-comparison-empty.html
│   │   ├── new-comparison.html
│   │   ├── new-comparison-write.html
│   │   ├── comparison.html
│   │   ├── comparison-annotated.html
│   │   ├── comparison-turns.html
│   │   ├── board.html            context only
│   │   ├── screenshots/*.png     full-page 1440px
│   │   └── assets/fonts/
│   └── light/                    same set, light theme
└── design-reference/
    ├── Index.dc.html             interactive index (serve this folder)
    ├── New Comparison.dc.html
    ├── Comparison.dc.html
    ├── Board.dc.html             context only
    ├── support.js                runtime for the .dc.html files
    ├── tokens.css                both themes' variables
    ├── REDESIGN-SPEC.md          the full screen-by-screen redesign spec
    ├── DESIGN-DELTA.md           weight-class + community-category spec
    └── models_by_weight_class_curated.csv
```

### Sharing

The folder is self-contained. Zip it and send it over:

```sh
zip -r design_handoff_claude.zip design_handoff_claude
```

### How the captures were made

The static pages were produced by `scripts/capture-design-pages.mts` driving a dev
server against a freshly seeded database (`openweightmodels_design`). The script
inlines CSS, self-hosts fonts, removes scripts and rewrites internal links. The
multi-turn capture is the seeded "Rate limiter in Go" comparison with a second Turn
added for the demo. Content is placeholder seed data, not production data.

To regenerate (from the repo root):

```sh
DATABASE_URL=postgres://localhost:5432/openweightmodels_design \
REDIS_URL=redis://localhost:6379/2 \
  pnpm --filter @owm/web exec next dev -p 3000

CAPTURE_OUT=design_handoff_claude/screens/dark CAPTURE_THEME=dark \
  pnpm exec tsx scripts/capture-design-pages.mts
CAPTURE_OUT=design_handoff_claude/screens/light CAPTURE_THEME=light \
  pnpm exec tsx scripts/capture-design-pages.mts
```

### How to open the prototypes

The `.dc.html` files are a template plus a small React runtime and need a network
connection (React, Babel, Google Fonts, Phosphor icons from CDNs). Serve the folder;
do not double-click:

```sh
npx serve design_handoff_claude/design-reference
# then open http://localhost:3000/Index.dc.html
```

`?theme=dark|light` works on every prototype. `New Comparison.dc.html` also takes
`?state=empty|filled`; `Comparison.dc.html` takes `?scenario=multi-turn` and
`?annotations=on`.
