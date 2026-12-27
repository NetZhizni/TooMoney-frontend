# DESIGN.md — TooMoney

The visual system of the TooMoney frontend: what the app should look like, which
tokens and shared classes produce that look, and the rules that keep every screen
consistent. `CLAUDE.md` says how to build the app; this file says how it should
look. Read it before you add or restyle any UI.

- **Source of truth for values:** `src/styles/_tokens.scss`. This document explains them; it never overrides them.
- **Shared UI primitives:** `src/styles/_base.scss`, `_buttons.scss`, `_forms.scss`, `_content.scss`, `_auth.scss` (global, imported once through `style.scss`).
- **Enforced by:** `src/styles/__tests__/designTokens.test.ts`, part of `npm test`. It fails on a raw px font size, an off-scale spacing value, a radius outside the tokens, a hard-coded hex or rgb color, an `IconCircle` size outside the icon scale, a `transition: all`, or a transition or animation timed in raw seconds instead of the motion tokens.

The format follows the DESIGN.md convention from
[Awesome Design MD](https://github.com/VoltAgent/awesome-design-md): theme, colors,
type, components, layout, depth, do's and don'ts, responsive behavior, and an agent
prompt guide. Those files describe marketing sites, so several sections here
(dark theme, bottom sheets, bottom navigation, money display) have no counterpart
there and are specific to TooMoney. Ideas taken from the collection:

| Borrowed from | Idea used here |
|---|---|
| Coinbase | Green and red belong to money values only. Every number uses tabular digits. One row anatomy (round icon, title over subtitle, amount on the right) for every list. |
| Apple | One accent color for everything tappable. 44px minimum touch target. Every tappable element shrinks slightly when pressed. Never use a radius outside the scale. |
| Wise | Separate positive and negative tokens. The brand color is never reused as the "success" color (accent blue ≠ income green). |
| Revolut | Every button is a pill. Each radius has a fixed role (inputs vs cards vs sheets). Few font weights. |
| Mercury | At most one solid primary button per group. Cards separate from the page by fill and a hairline shadow, never by heavy borders. |

---

## 1. Visual theme and atmosphere

A calm, iOS-like personal-finance tool, built for one hand on a phone and usable
on a desktop.

- **Grouped surfaces.** A light-grey (or near-black) page canvas, with white (or
  charcoal) cards and rows floating on it. The same idea as iOS grouped tables.
- **Color means something.** The interface is neutral. Color appears only as the
  single blue accent (actions, selection, focus), as money semantics (expense red,
  income green, transfer violet), and as each category's own color in its icon
  circle.
- **Dense but calm.** A phone screen should show 6–7 operations. Hierarchy comes
  from size and weight steps, not from extra colors or decoration.
- **Light and dark are equal citizens.** Every token has a dark value. Nothing may
  be designed for one theme only.

---

## 2. Color palette and roles

All colors are CSS custom properties on `:root`. The dark set applies under
`prefers-color-scheme: dark` (unless `data-theme="light"`) and under
`[data-theme="dark"]`. `App.vue` sets `data-theme` from the user's settings.

### Surfaces (back to front)

| Token | Light | Dark | Role |
|---|---|---|---|
| `--page-bg` | `#f0f0f2` | `#0d0d0d` | App canvas behind everything |
| `--surface` | `#ffffff` | `#1a1a19` | Cards, list rows, sheets, nav bars |
| `--surface-2` | `#f5f5f4` | `#232322` | Inset fills: inputs, secondary buttons, chips, segmented track, rows inside a sheet or card |
| `--border` | `rgba(11,11,11,.08)` | `rgba(255,255,255,.1)` | Hairlines, input and chip outlines, section dividers |

**Fill-step rule:** an element's fill is one step "up" from its container.
On `--page-bg`, use `--surface`. Inside a `--surface` card or sheet, use
`--surface-2`. Inputs on the full-screen setup flow sit on the page, so they
use `--surface`.

### Text

| Token | Light | Dark | Role |
|---|---|---|---|
| `--text-primary` | `#16161a` | `#ffffff` | Titles, values, row titles |
| `--text-secondary` | `#6b6b70` | `#c3c2b7` | Labels, intro paragraphs, secondary buttons |
| `--text-muted` | `#9a9a9e` | `#898781` | Sub-lines, hints, placeholders, empty states |

### Brand and money semantics

| Token | Light | Dark | Role |
|---|---|---|---|
| `--accent` | `#2a78d6` | `#3987e5` | **The only action color**: primary buttons, links, selection, focus ring, active nav item |
| `--expense` | `#e34948` | `#e66767` | Money out, over budget, destructive actions |
| `--income` | `#1baf7a` | `#199e70` | Money in, under budget, positive deltas, success notes |
| `--transfer` | `#4a3aa7` | `#9085e9` | Money moved between own accounts |
| `--on-accent` | `#ffffff` | `#ffffff` | Text and icons on accent, money or category-colored fills |

### Derived tints (always through these, never an ad-hoc `color-mix` percentage)

| Token | Value | Role |
|---|---|---|
| `--accent-soft` | accent 14% over transparent | Selected option row, active tab, active chip, the "copy budget" banner |
| `--accent-softer` | accent 8% over `--surface` | Informational banner fill (e.g. recurring payments due) |
| `--accent-line` | accent 35% over transparent | Outline of an accent banner or card |
| `--scrim` | black 45% (dark: 60%) | Dimming layer over media (camera preview errors) |

Money tints for hero tiles (Overview totals, Budget section header) use
`color-mix(in srgb, var(--expense|--income) 14%, transparent)`. That is the
same 14% as `--accent-soft`.

### Category and tag colors

Categories, accounts and tags each carry their own color (data, from
`ColorPicker.vue`'s palette). It is only ever used as the fill of the item's own
`IconCircle` (at 80% alpha, with a white glyph), as the fill of a selected chip, or
as a tag dot or tag pill. It is never used for text on the page background. A record
with no color falls back to `#9a9a9e`.

---

## 3. Typography rules

**Family:** the system UI stack, `var(--font-sans)` = `system-ui, -apple-system,
'Segoe UI', sans-serif`. No web fonts: the app is an offline-first PWA.

**Numbers:** `body` sets `font-variant-numeric: tabular-nums`. Every digit has the
same width, so amounts line up in columns and don't jitter while they're typed or
animated. Don't turn it off.

### Type scale (`--fs-*`) — the only allowed font sizes

| Token | Size | Typical weight | Used for |
|---|---|---|---|
| `--fs-micro` | 10px | 600 | Tag pills inside rows, counters inside dots |
| `--fs-caption-sm` | 11px | 400–600 | Uppercase eyebrows (`.group-label`, weekday headers), metric labels, tiny meta |
| `--fs-caption` | 12px | 400 | Row sub-line, `.hint`, `.field-error`, secondary amount, quick-tile title |
| `--fs-footnote` | 13px | 400–600 | Labels, chips, segmented controls, `.empty`, `.page-intro`, small buttons |
| `--fs-body` | 14px | 400–700 | Default UI text, option rows, section/card titles, nested (compact) rows, metric values |
| `--fs-callout` | 15px | 600–700 | **List-row titles and amounts**, buttons, inputs |
| `--fs-headline` | 17px | 700 | Sheet titles, detail-sheet name and amount, Overview hero totals |
| `--fs-title` | 20px | 700 | Page titles, keypad keys, Budget remaining |
| `--fs-title-lg` | 22px | 700 | Setup-flow headings, Overview balance |
| `--fs-display-sm` | 26px | 700 | Secondary hero amount (dual-currency form) |
| `--fs-display` | 34px | 700 | Hero amount (keypad), stepper number |
| `--fs-input-touch` | 16px | — | Every text field on a touch screen (`@media (pointer: coarse)` in `_forms.scss`, applied globally): iOS zooms in on focus below 16px. Not for use in components |

**Weights:** 400 for body text, 500 for field labels and chips, 600 for UI text and
row titles, 700 for headings and every money amount. Don't use other weights.

**Line height:** inherit the default, except 1.4 for `.hint` and `.empty`, 1.5 for
multi-line intros (`.page-intro`, `.auth-lead`), and 1.25 inside buttons.

**Uppercase** is used only for eyebrows (`.group-label`, weekday and month
headers): `--fs-caption-sm`, `letter-spacing: 0.03em`, `--text-muted`.

---

## 4. Component stylings

Class names are global unless marked otherwise. Components add only layout
(gaps, grid placement) on top of them.

**Spacing between siblings is the parent's `gap`**, not a child's
`margin-bottom`: a margin inside a flex/grid container with a gap doubles it.
The primitives here carry no outer margin, except the form system
(`.field`, `FieldRow`, `.icon-preview`, `.hint`, `.field-error`), whose
mixed rhythm (rows 6 apart, a hint 4 under its row and 10 above the next)
still lives in margins.

### Buttons — `.btn` + one variant

| Class | Look |
|---|---|
| `.btn` | Pill (`--radius-pill`), `min-height: 44px`, padding `10px 20px`, `--fs-callout` 600, inline-flex with a 6px gap for an icon. Pressed: `scale(var(--press-scale))`. Disabled: opacity 0.5. |
| `.btn-primary` | `--accent` fill, `--on-accent` text. **At most one per group.** |
| `.btn-secondary` | `--surface-2` fill, `--text-primary` text |
| `.btn-ghost` | Transparent, `--text-secondary` (e.g. "Later", "Reset") |
| `.btn-danger` | `--expense` fill (delete or reset; always after a confirm) |
| `.btn-block` | Full width: form submit, sheet confirm, "Add …" under a page intro |
| `.btn-row` | Buttons sharing one line. Labels never wrap inside a pill: if they don't fit, the row wraps and each button takes a full line. In a confirm dialog the row uses `flex-wrap: wrap-reverse`, so the main action lands on top and Cancel underneath. |
| `.btn-stack` | Buttons one per line (settings-style cards) |
| `.icon-btn` | 40×40 transparent circle for header actions. The sheet close button (`Modal.vue`) is the 32px `--surface-2` variant. |
| `.fab-row` + `.fab` | 56px accent circle with a `--shadow-md`, bottom-right (`right: 24px; bottom: 32px`, raised above the bottom nav on mobile). Always teleported to `<body>`. `.fab--secondary` is a 46px neutral companion (the "⋯" menu). `.fab--label` is a pill with an icon and a word, in the FAB's place while a page mode is on ("Done"). Pressed: `scale(0.9)`. Pages use it through `<PageFab>` (see [Floating buttons](#floating-buttons)). |

### Floating buttons

Every main page (Accounts, Operations, Categories, Budget, Overview) ends its scrolling content with `<PageFab>` (`components/common/PageFab.vue`):

- **"+" always adds an operation**, in one tap, starting on what the page shows (the kind of the open tab, the filtered category). Never give it another meaning on some page.
- **"⋯"** opens an `OptionListModal` ("More actions") with what the page is used for less often: the "Receipt photo" group first (only when the server can scan: take a photo, choose one, paste one, each going straight to it), then the page's own actions (`actions`: new account, new category, filters, merging), and "Change order" last (`reorder`). New rare actions go in there, not on the page. With nothing to offer (Overview) there is no "⋯".
- **A mode takes the buttons' place** (the default slot): "Done" while a list is put in order, Cancel and Merge while operations are picked. The way out is always at the bottom, and Back and Esc do the same (`composables/usePageMode.ts`).
- **Another profile** is only looked at, so there is no `<PageFab>`; on Operations the filter button stands there instead of "⋯".
- **Room under the list:** `<PageFab>` leaves `.fab-clearance`, as tall as the row plus its distance from the edge and 12px of air, so the last item can always be scrolled out from under the buttons. Don't add bottom padding of your own.

### Inputs and fields

- `.field` stacks a `label` (`--fs-footnote` 500, `--text-secondary`) above a boxed control.
- Boxed controls (`.field input/select/textarea`, or `.input` standalone): `min-height: 44px`, `--surface-2` fill, 1px `--border`, `--radius-sm`, padding `10px 14px`, `--fs-callout`. On focus the border becomes `--accent`.
- `FieldRow.vue` rows (icon + label + value) style their value with `.field-row-value` (`--fs-body` 600).
- `.hint`: help text under a field (`--fs-caption`, `--text-muted`, `margin-top: 4px`).
- `.field-error`: `--fs-caption` in `--expense`.
- `.icon-preview` (+ `-inner`, `-badge`): the large icon at the top of an edit form. Tapping it opens the icon and color picker. It carries a 24px accent pencil badge.

### Chips and toggles

- `.chip`: `min-height: 32px`, padding `0 12px`, pill, 1px `--border`, `--surface-2` fill, `--fs-footnote` 500, `--text-secondary`. An icon inside a chip is 24px.
- `.chip.selected`: transparent border and `--on-accent` text. The picker sets the fill: the item's own color (subcategory, tag), `--accent` (sub-filters), or `--accent-soft` with an accent border (account filter).
- `.chip-scroller` is a single horizontally scrolling line; `.chip-grid` is a wrapping block.
- **Single-select switch:** the `<Segmented>` component (sliding thumb). **Multi-select toggles:** the plain `.segmented` row, where each pressed button is filled with `--accent`.

### Cards

- `.card`: `--surface`, `--radius-md`, `--shadow-sm`, padding 16px. Used for every block that sits directly on `--page-bg`.
- `.card-title`: `--fs-body` 700, then optional `.hint` lines, then `.btn-block`/`.btn-stack` (12px above).
- `.section-title`: heading of a block inside a page or sheet (`--fs-body` 700, 12px below).
- Accent or danger cards add a 1px `--accent-line` (or expense at 35%) outline. Never a thicker border.

### List rows — one anatomy everywhere

Operations, search results, accounts, budget categories, receipts and recurring
templates all use the same row:

```
[ icon 44 ][ .row-title  (callout 600, 1 line)      ][ .row-amount (callout 700) ]
[  +badges ][ .row-sub    (caption, muted, wraps)    ][ .row-amount-secondary     ]
            [ .row-note   (caption, muted, italic, wraps) ]
            [ .row-tags → .row-tag-chip (micro pills in the tag's color) ]
```

- **Container (local):** `display: flex; gap: 12px; padding: 10px 12px`, `--radius-md`. On the page, use `--surface` + `--shadow-sm`. Inside a sheet, use `--surface-2` with no shadow. Rows are 6px apart.
- **Amount color:** add `expense` / `income` / `transfer` to `.row-amount`.
- **Badges on the icon:** `.owner-badge` (the family member's avatar, bottom-left, 18px) and `.pending-badge` (16px clock, "not synced yet", bottom-right). The badge ring follows `--badge-ring`.
- **Long press** (a right-click with a mouse) on an operation row opens its actions in an `OptionListModal` (edit, duplicate, receipt, select, delete), through `composables/useLongPress.ts`. Each action has the same icon as its button at the bottom of the transaction form, and "Delete" is a `danger` option. The row lifts while its menu is open (`.row--lifted`: `scale(1.02)` and `--shadow-md`). Not a sideways swipe on a row: that gesture pages the period.
- **Putting a list in order** (accounts, categories, subcategories, budget rows): in a list whose order is the user's own, a long press picks the row up instead of opening a menu. It is a mode of the page (`composables/useReorder.ts` with `ReorderControls.vue` under the list), also turned on by "Change order" in the "⋯" menu:
  - Each row gets a 44px `.reorder-handle` on the right, and the floating buttons become "Done" (`.fab--label`). The archived list is hidden.
  - The handle drags at once; the rest of the row still scrolls the page (a long press on it drags too, and a mouse drags by any part of the row). The picked-up row lifts like `.row--lifted` and the others make way over `--dur-base`. Near the top or bottom edge the page scrolls by itself.
  - A tap opens the move menu (`OptionListModal`: to the start, up, down, to the end), so nothing needs a drag. The arrow keys, Home and End move the focused row, and each move is announced to screen readers.
  - In a **grid of tiles** (`layout: 'grid'`) the tile's icon is the handle, marked with a small `mdiCursorMove` badge in its corner, and the label still scrolls the page. The tile moves both ways, the menu says "closer to the start / to the end", and the arrows follow the rows and the reading direction. Swiping sideways doesn't page the period meanwhile.
  - In a **sheet** (subcategories), which has no floating buttons, the way in is the `.reorder-toggle` button under the list, with a `.hint` in its place while the mode is on, and "Done" takes the place of the section's "Add" link (`ReorderControls`' `in-popup`). Esc and Back end the mode first, then close the sheet.
  - Where the order is shared (categories, for the whole family, on both pages), the menu says so under "Change order" (`reorder-note`).
  - Every move is saved as it's made. "Done", Back and Esc only end the mode; Esc during a drag puts the row back.
  - Not while viewing another profile.
- **Just saved:** after the transaction form saves, the Operations list scrolls to the row and washes it once with `--accent-soft` (`.row--flash`, fading out over twice `--dur-emphasis`).
- **Search results** don't open the form: a tap closes search and shows the operation in the Operations list (its period, filters reset if they hide it, scrolled to the middle, the same `.row--flash`). The query stays for the next open, where the result shown last has a 1px `--accent-line` inset outline (`.row--last`).
- **Exchange card** (`ReceiptGroupCard` with `exchange`): the receipt card's look with the transfer icon and color. The header has the single amount in `--transfer`, with no sign, and the shared account after an arrow ("→ Cash €" into it, "Cash € →" out of it), then how the deal compares with the day's rate. Its rows are the other accounts, each with its own amount over its share.
- **Nested rows** (receipt lines, recurring templates inside a card, receipt-operation picker) go in a `.compact-rows` container. They use a 36px icon, `--fs-body` title and amount, a `--surface-2` fill and `--radius-sm`.

### Option rows (pickers)

- `.option-row`: one choice in a picker sheet (currency, language, account, profile, generic options). `min-height: 44px`, padding 8px, gap 10px, `--radius-sm`, hover `--surface-2`.
- `.option-row.selected`: `--accent-soft` fill **plus** a trailing 18px accent check icon. Exception: a row that ends in an amount (the "View as" switcher) uses the fill alone, so the selected row's amount stays in line with the others.
- `.option-label` (`--fs-body` 600, one line) and `.option-sub` (`--fs-caption`, muted). An icon in an option row is 36px; a flag is 28px.
- An action menu (`OptionListModal` options with `icon`) instead leads each row with a plain 20px glyph in `--text-secondary`, the same size as the form's footer action icons. A destructive option (`danger: true`) puts its icon and label in `--expense`, with no confirm, since it ends in an "Undo" toast.
- Group options under a `.group-label` eyebrow. In an `OptionListModal`, options with the same `group` go under it, and a hairline separates them from the rest.

### Tiles

- `.metric-row` + `.metric`: a row of small centered "label + number" cards (Overview averages, Budget plan). `.metric-label` uses `--fs-caption-sm` muted; `.metric-value` uses `--fs-body` 700.
- Overview hero totals (`.stat-tile`, local) are tinted with their money color instead of a white card.
- `.quick-row` + `.quick-btn`: shortcut tiles inside a sheet (suggested budget amounts, "Today / Yesterday"). They use `--surface-2` and `--radius-sm`. `.quick-title` is `--fs-caption` 600; `.quick-sub` is `--fs-footnote` 700 accent.
- Category grid tiles use a 52px icon over a `--fs-caption` name, in 85px columns.

### Sheets (`Modal.vue`) and detail sheets

- Every popup is `Modal.vue`, with an `open` prop so its transitions play. It is a `--surface` sheet with `--radius-lg` and `--shadow-md`, max-width 480px, at most 90vh tall. The backdrop blurs (3px) instead of dimming.
- The header is the sheet title (`--fs-headline`) plus a 32px close button, above a hairline.
- **On phones and touch devices** (≤768px or coarse pointer) it is a bottom sheet with only the top corners rounded. On desktop it is a centered dialog, placed on whole pixels (to the nearest 4px), so its content doesn't shift when it finishes opening.
- **Detail sheet** (account or category): a `.detail-top` stack (16px gap) of `.detail-head` (64px icon, `.detail-name` and `.detail-amount` in headline 700, `.detail-meta` caption) and a `.btn-stack` holding a `.btn-row` with one primary and one secondary action and the `.btn-block` "Edit…"; then `.sheet-section` blocks (each 20px above, with a hairline and a `.section-title`).
- An edit form ends with `.btn-primary.btn-block` submit, then the `.danger-zone` (hairline, archive and delete).
- **Dragging a bottom sheet down** moves it with the finger (`--drag`) and thins the backdrop blur as it goes. It closes past 90px or on a quick downward flick (`utils/gesture.ts`), with a haptic tick at the threshold; otherwise it springs back.

### Feedback

- `.empty`: inline "nothing here" inside a list, picker or chart (`--fs-footnote`, muted, centered).
- `.empty-state`: a whole screen with no data. The message (`--fs-body`) is centered 40px below the top, optionally followed by a button.
- `.toast`: a floating notice centered on screen, `--surface`, `--radius-lg`, `--shadow-md`, with `.toast-text` and `.toast-actions` (ghost + primary). The update toast sits at the bottom; the sync-issue toast sits at the top.
- `.toast-stack`: the bottom toasts' column (above the bottom nav on phones), so the update toast and the action toast never overlap.
- **Action toast** (`ActionToast.vue`, driven by `stores/toasts.ts`): one short notice at a time, a new one replaces it, with at most one `.btn-primary` action and a thin bar running down its time. Used for "Undo" after deleting an operation (the delete waits out the toast, `UNDO_MS`), "Go to" for an operation saved in another period, and an over-budget warning. Deleting an account, a category or a receipt still asks first in `ConfirmDialog`.
- **Haptics** (`utils/haptics.ts`): `tick` at a gesture's threshold (long press, sheet drag, period swipe), `success` on save, `warning` on delete or going over a budget. Where the browser can vibrate (not iOS), Settings has an on/off switch for it.
- `.spinner`: 28px accent ring (34px when it is the only content).

### Setup flow (`.auth-*`, `_auth.scss`)

Language → base currency → server → sign-in → first run. It is one centered
column (`.auth-shell` > `.auth-card`, max 360px), with no card fill:

- a 44px (language, currency) or 48px (server, sign-in, first run) accent icon
- an `h1` in `--fs-title-lg`
- an `.auth-lead` paragraph (`--fs-body`, secondary)
- full-width buttons, each optionally followed by a `.hint`
- `.auth-divider` ("—— or ——") between alternative paths
- `.auth-back` at top-left for the previous step
- inputs (`.input`) on `--surface`
- lists of choices in `.auth-list`, using `.option-row`

---

## 5. Layout principles

- **Page scaffold:** `.view` (fixed header row plus a scrolling body) > `.view-scroll` (16px side gutters) > `.view-scroll-content` (max 600px wide, a 10px gap between blocks).
- **Page with a title** (Tags, Recurring, Data, …): `.page-title` (`--fs-title`), then `.page-intro`, then an optional primary `.btn-block`, then cards or rows.

### Spacing scale (px) — the only allowed padding, margin and gap values

`0 · 2 · 4 · 6 · 8 · 10 · 12 · 14 · 16 · 20 · 24 · 28 · 32 · 40 · 48 · 56 · 64`

That is 2px steps up to 16, then the coarse steps above. Recurring recipes:

| Where | Value |
|---|---|
| Page side gutter | 16 |
| Card padding | 16 |
| List-row padding / gap | `10px 12px` / 12 |
| Compact-row padding / gap | `8px 10px` / 10 |
| Between list rows | 6 |
| Between cards / page blocks | 10 |
| Sheet section separation | 20 above, then 16 inside, below a hairline |
| Text inside a stacked label/value pair | 2–4 |

For an alignment offset, write it as a sum of scale values, e.g.
`calc(4px + 24px + 6px)`.

### Shape scale

| Token | Value | Use |
|---|---|---|
| `--radius-xs` | 8px | Square icon tiles (accounts) |
| `--radius-sm` | 10px | Inputs, option rows, compact rows, quick tiles, tabs |
| `--radius-md` | 16px | Cards, list rows, banners, metric and stat tiles |
| `--radius-lg` | 22px | Sheets, toasts |
| `--radius-pill` | 999px | Buttons, chips, segmented controls, badges, progress tracks |
| `50%` | — | Circles: icon circles, avatars, dots, FAB |

### Icon scale (`IconCircle`, `CategoryBudgetIcon`)

| Size | Use |
|---|---|
| 24 | Inside a chip |
| 36 | Compact or nested row, picker option |
| 44 | List row (operations, accounts, budget, search) |
| 52 | Category grid tile |
| 64 | Detail-sheet header |
| 72 | Edit-form preview |
| 88 | Icon and color picker preview |

A category or account icon is a filled circle (accounts: a square with
`--radius-xs`) in the item's color at 80%, with a white glyph at about 46% of its
size. Glyphs inside buttons are 16–20px; header action glyphs are 22–26px.

A category with a budget shows its spending as a fill rising in the circle
(`BudgetFillIcon`). The fill springs to each new level (`transform`, never
`height`) and pours in from empty when the icon appears; it never turns red and
never waves on its own. On the Budget page, while the period shown includes
today, a 2px `--on-accent` line at 70% opacity marks the **pace**: the level
spending would be at if it kept step with the days gone by (`utils/budgetPace.ts`).
An expense category more than 5 points ahead of it, still within its budget,
says "Ahead of plan" under its name in `--expense`. Past and future periods
have no pace line.

---

## 6. Depth and elevation

There are only three levels. Don't invent others.

| Level | Token | Used for |
|---|---|---|
| Flat | — | The page, rows inside a sheet or card, chips, inputs |
| Resting | `--shadow-sm` | Every surface on the page: cards, list rows, metric tiles, filter pills, the segmented thumb |
| Floating | `--shadow-md` | The FAB, sheets and dialogs, toasts, popovers, the merge bar |

In dark mode the shadows are nearly invisible by design. There, depth comes from
the surface steps (`--page-bg` → `--surface` → `--surface-2`).

**Press feedback:** every tappable row, tile, option and button shrinks to
`scale(var(--press-scale))` (0.97) while pressed. The FAB shrinks to 0.9.

---

## 7. Motion

Motion explains a change (where a sheet came from, which way the period went,
which row was just saved). It never decorates. Every timing comes from these
tokens:

| Token | Value | Used for |
|---|---|---|
| `--dur-fast` | 0.16s | Press feedback, color changes, exits, the period sliding out |
| `--dur-base` | 0.22s | Most enters: toasts, list rows, segmented panels, the period sliding in |
| `--dur-slow` | 0.32s | A sheet coming up, a dragged sheet or period springing back |
| `--dur-emphasis` | 0.5s | Numbers counting to a new value, a budget fill, the just-saved wash (×2) |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | Default: things arriving and settling |
| `--ease-exit` | `cubic-bezier(0.3, 0, 1, 1)` | Things leaving: accelerates away |
| `--ease-spring` | `linear(…)` with a slight overshoot, `--ease-standard` where `linear()` isn't supported | A sheet coming up, toasts, the budget fill, anything let go by a finger |

- **Enters** use `--ease-standard` or `--ease-spring`. **Exits** are shorter (`--dur-fast` or `--dur-base`) and use `--ease-exit`.
- **Animate `transform` and `opacity` only**, plus colors on hover and selection. The few exceptions are layout that can't be a transform: a category rank's unfolding sub-rows (`grid-template-rows`), progress widths, the savings ring's `--pct`.
- Name the properties: `@include transition((transform, opacity), var(--dur-base))`. The mixin has no default property, and `transition: all` fails the guard test.
- A JS timer waiting on a CSS transition takes its duration from `utils/motion.ts` (`DUR_FAST_MS` …), which a test keeps equal to the tokens. A JS animation (`useCountUp`, ECharts) checks `prefersReducedMotion()`.
- **Gestures follow the finger:** a dragged sheet or period moves with it (rubber-banded where there is nowhere to go), commits past a distance or on a quick flick (`utils/gesture.ts`), and springs back otherwise.
- **Reduced motion** (`prefers-reduced-motion: reduce`): every duration drops to 0.01ms, so movement disappears while the change itself still happens (sheets, pages and periods switch at once, numbers jump to their value). The `.spinner` keeps turning, since it shows that something is still loading.

---

## 8. Money display

- Always format through `formatMoney` (`utils/format.ts`), which respects per-account and per-category `currencyDisplay`. It joins number and symbol with no-break spaces, so an amount never wraps.
- Amounts are weight 700 and right-aligned in rows. In a cross-currency operation, the second amount sits underneath as `.row-amount-secondary` (caption, 75% opacity).
- Color by meaning, not by sign alone: expense red, income green, transfer violet. An account balance or remaining budget is green while healthy and red when negative or over budget. Zero or "not set" is `--text-muted` "—".
- The sign prefix is `-` for expenses and `+` for income; transfers have no sign.
- Green and red never fill a button. They color numbers, the tinted hero tiles, and progress fills.

---

## 9. Do's and don'ts

**Do**

- Use a token (`--fs-*`, `--radius-*`, color tokens) or a global class before writing any new CSS.
- Reuse the row anatomy for anything that lists entities.
- Keep one `.btn-primary` per group. Put the other actions in `.btn-secondary` or `.btn-ghost`.
- Mark selection the same way everywhere: `--accent-soft` fill plus a check icon for options; the item's own color for chips.
- Check every change in **both themes** and at phone width (≈380px).
- Keep labels short enough for Ukrainian and German. When two buttons can't share a line, let `.btn-row` wrap them; never shrink the font.

**Don't**

- Don't use a half-pixel or one-off font size (`13.5px`), or a spacing value off the scale (`7px`, `13px`). The guard test rejects them.
- Don't hard-code colors (`#fff`, `#9a9a9e`, `rgba(...)`) in a component. Use `--on-accent`, `--text-muted`, `--scrim` and the other tokens.
- Don't invent a new `color-mix(var(--accent) N%)` tint. Use `--accent-soft`, `--accent-softer` or `--accent-line`.
- Don't re-declare a global primitive locally (`.empty`, `.hint`, `.page-title`, `.card`, `.chip`, `.fab`, row classes). Add only layout on top.
- Don't put two side-by-side buttons in a fixed-width flex row where the labels can wrap inside the pill.
- Don't use a second accent color, gradients on surfaces, or shadows heavier than `--shadow-md`.
- Don't use the accent blue for money values, or green and red for non-money meaning (except `.field-error` and danger buttons, which use `--expense`).

---

## 10. Responsive behavior

Breakpoint mixins (`src/styles/_mixins.scss`, auto-injected into every SFC
`<style lang="scss">`): `desktop()` ≤1280px, `laptop()` ≤1024px, `tablet()` ≤768px,
`mobile()` ≤480px. **Each one also matches any touch device**
(`hover: none` and `pointer: coarse`), so a tablet always gets the phone layout.

| Width / input | Navigation | Popups | FAB |
|---|---|---|---|
| > 1024px, mouse | `SideNav` (220px, left) | Centered dialog | `bottom: 32px` |
| ≤ 1024px or touch | `BottomNav` (with safe-area inset) | ≤ 768px or touch: bottom sheet | Raised to `84px + safe-area` above the nav |

- Content never exceeds 600px; wider screens center it.
- **Touch targets:** at least 44px tall for buttons, inputs and option rows (chips are 32px but sit in padded groups). Use `@include hover()` for hover styles, so touch devices get `:active` instead.
- Respect `env(safe-area-inset-*)` on anything fixed to an edge (navs, FAB, top toasts).
- Use `@include viewportHeight(...)` (vh plus a dvh fallback) instead of a raw `100vh`.

---

## 11. Agent prompt guide

### Quick reference

```
Surfaces   page #f0f0f2 / #0d0d0d · surface #fff / #1a1a19 · inset #f5f5f4 / #232322
Text       primary #16161a / #fff · secondary #6b6b70 / #c3c2b7 · muted #9a9a9e / #898781
Accent     #2a78d6 / #3987e5 (actions only) · on-accent #fff
Money      expense #e34948 / #e66767 · income #1baf7a / #199e70 · transfer #4a3aa7 / #9085e9
Type       10 · 11 · 12 · 13 · 14 · 15 · 17 · 20 · 22 · 26 · 34  (var(--fs-*)), weights 400/500/600/700
Spacing    0 2 4 6 8 10 12 14 16 20 24 28 32 40 48 56 64
Radius     8 xs · 10 sm · 16 md · 22 lg · pill · 50%
Icons      24 chip · 36 compact · 44 row · 52 tile · 64 header · 72 form · 88 picker
Shadow     sm = resting on page · md = floating
Motion     fast 0.16s · base 0.22s · slow 0.32s · emphasis 0.5s · ease standard / exit / spring
```

### Checklist before finishing any UI change

1. Every font size is `var(--fs-*)`, every radius is `var(--radius-*)` or `50%`, and every color is a token.
2. Spacing values are on the scale.
3. Existing primitives are reused: `.btn*`, `.input`, `.hint`, `.chip`, `.card`, row classes, `.option-row`, `.empty`, `.metric`, `.toast`.
4. The change works in light and dark, at 380px wide and on desktop.
5. Every touch target is at least 44px.
6. Motion uses the tokens and names its properties (see section 7), enters and exits follow the easing rules, and the change still works with reduced motion turned on.
7. `npm test` passes, including `designTokens.test.ts`.

### Example prompts

- "Add a 'Goals' page to TooMoney following DESIGN.md: `.page-title` + `.page-intro`, a `.btn-primary.btn-block` 'Add goal', then one list row per goal (44px icon, `.row-title`, `.row-sub` with the deadline, `.row-amount` in income green)."
- "Build a picker sheet for payment methods with `Modal.vue` and `.option-row` + `.selected` + a trailing accent check, grouped under `.group-label` eyebrows."
- "Show three monthly averages under the chart as a `.metric-row` of `.metric` tiles."
