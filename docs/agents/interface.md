# Interface design system

Every workspace page shares one visual language, first built for Overview. Extend
it instead of styling a page on its own.

- Styles live in `app/styles/*.css`, imported in cascade order by `app/globals.css`
  (tests read them combined through `tests/helpers/stylesheet.mjs`). Tokens live at
  the top of `app/styles/foundation.css`: `--font-ui`, the `--type-*` scale
  (`caption` 13px, `small` 14px, `compact` 15px, `body` 16px, `title`, `stat`,
  `page`), `--radius-card`, `--radius-control`, `--shadow-card`, `--space-page`,
  `--hairline`, `--field`, and the `--positive` / `--negative` / `--caution`
  tones. Use them rather than literal colours, radii or pixel font sizes, so
  light and dark mode stay in step.
- Shared presentational pieces live in the `components/presentation-foundation/`
  module; its `index.ts` is the table of contents. A member takes props and renders
  markup: it may read `useLanguage()` and the `lib/format` helpers, but never
  workspace state, data hooks, screens or the network. Import members by file
  (`@/components/presentation-foundation/stat-tile`) so tests can substitute one
  piece at a time. Put a new piece there once it has more than one real caller,
  and cover it in `tests/presentation-foundation.mjs`, which also enforces the
  purity boundary.
- The look is the shared design language in `docs/design-language.md` (29 November 2026, premium minimal):
  near-white canvas (`#fafafa`), white floating cards with a hairline border, 12px radius and a soft wide shadow,
  true black ink and primary buttons, bold tight-tracked display headings, 11px uppercase micro-labels
  (`--type-label`, `--tracking-label`), tabular figures. Dark mode defines the same roles on near-black. Steppers use
  `NumberedSteps`; a call to action's arrow is `ArrowRight` with `cta-arrow`; Cash flow's month is also picked on
  `MonthScrubber`; only a page's headline figure counts up (`RollingText countUp`).
- Headings are one line. Never put a grey sentence under a page, panel or tile
  heading. Explanations go behind the ⓘ: pass them as `hint` to `PageHeader` or
  `PanelTitle`, or wrap them in `InfoHint`. A tile's second line is a live
  figure (an estimate, a change), never prose.
- Open each page with `PageHeader`. Pass page actions as children; the main
  action is the default `Button`, others `outline`. Inside the workspace the
  title moves into the top bar at `--type-compact` (15px), like a desktop app's
  title bar, with the page's view tabs (`Segmented` with `page-tabs`) and actions
  beside it where the bar has room. When only the actions lack room they open the page and the tabs stay in the bar; when the tabs lack room too, both open the page.
  Every control in the bar, its own and the page's, shares one height (`--topbar-control`: 38px, 44px on touch
  screens), padding, radius and type, centred on the bar's line; icon-only ones are square. Style the bar's controls
  through that one rule in `app/styles/shell.css`, never one by one.
  This title is deliberately smaller than panel and card headings, which carry
  the hierarchy on the page. `--type-page` is for titles that open the page
  itself: the `PageHeader` fallback outside the top bar, full-screen setup steps
  and onboarding. On phones the view tabs wrap rather than scroll.
- Show key figures with `StatTiles` and `StatTile`. Colour a value only when its
  sign carries meaning, through `tone`; derive the tone with `signTone` from
  `tone.ts` rather than an inline comparison.
- Holdings and accounts use `AssetCard`; the product mark is `Brand`.
- Every category is recognisable at a glance: an emoji from `lib/category-icons.ts`
  on a tile in its `categoryColor` hue. Use `CategoryIcon` beside a row's name and
  `CategoryBadge` for labels; `RecordIcon` keeps drawn symbols for holdings. Goal
  covers come from `goalEmoji`.
- Long lists are grouped, with the group total in the group header: accounts by
  type (collapsible `.account-group`), upcoming payments by month
  (`.table-group-row`). Totals in different currencies are listed, never added.
  Colour follows the four jobs in `docs/design-language.md` (meaning, brand, identity, series; the user's rule,
  8 December 2026): orange (`--brand` fills, `--brand-ink` text) for where you are, what is selected and links, never
  for an amount or a warning; chart colours come from the chart kit (`leadColor`, `seriesColor`, `chartColors`,
  `netLine`), category bars from `hueBar`; `tests/color-contrast.mjs` measures the tokens.
  A group heading inside a card is a band a shade off its rows (`--section-band`: a day in Transactions, a day or
  group in Recurring, Budget's column names, group rows and totals), so headings and rows read apart; never give a
  heading band a colour of its own. A row is the hero demo's row everywhere (the user's rule, 7 December 2026): the
  category's tile, the name, one muted line under it (the account in Transactions, `TransactionAccount`), the amount
  at the end. The landing page's hand-drawn demo (`landing-hero-demo.tsx`) draws the same band, row and signed
  amounts; change one, change the other.
- Income amounts are green; expenses stay in the ink colour. Red marks overdue,
  overspent or owed amounts only.
- Rare row actions go in a ⋯ menu rather than a row of buttons.
- Every transaction can be changed from wherever it is shown (the user's rule, 15 November 2026). Its category,
  business and tags change in place, also on a transaction a larger action wrote (`isLinkedTransaction`); a mortgage
  payment's Edit opens its own form (`edit_mortgage_payment`, migration 164). Never leave a row without actions or a
  dialog without saying where the transaction came from.
- Delete is always a bin. A delete button is `DeleteButton`
  (`presentation-foundation/delete-button.tsx`): icon only, its label naming what
  it deletes; in a form footer it sits apart at the start. A ⋯ menu's delete is a
  `RowMenu` item with `deletes: true`, and a confirmation that deletes passes
  `deletes` to `ConfirmDialog`; both show the bin beside the label.
- Close and Delete are different things and are never offered as one (migration 168). Close retires an account or
  holding that has history: it leaves the lists and waits in the Closed fold (`ClosedFold`) with Reopen. Delete is for
  mistakes. A menu that offers Delete on an account or holding offers Close above it; the delete confirmation
  (`DeleteHeldDialog`) names what still points at the record and then offers Close in place of Delete, so a person
  never presses Delete to read a refusal. The fold is rendered only while something is closed, at the foot of its
  screen, so the loading shimmer has no block for it.
- Every list whose order the person chooses (goals, accounts, categories, cards,
  templates and the like) is reorderable by drag and drop with `SortableList` /
  `SortableItem` from `presentation-foundation/sortable.tsx`; chronological or
  sorted lists are not. `UI-AGENT.md` has the full rules and the reference
  reference workflow; read it before UI work.
- Surfaces are `.panel`; their heading row is `PanelTitle` (title, `Count` pill,
  description, and an aside or action as children). Secondary tools sit in
  `.panel.tools-panel`, with rarely used settings behind `<details>`.
- Switches between views of the same data use `Segmented`, which renders
  `.segmented` with `aria-pressed` buttons. Row actions go in `.row-actions` with
  `size="sm"` buttons; status text uses `.status-badge`.
- Empty states use `EmptyState` (icon, optional title, guidance, actions).
  A failed load is `InlineError` with its Retry callback; a fetched resource's
  loading, failed and ready states are `ResourceState`. Confirmations use
  `ConfirmDialog`; dialog forms close with `FormFooter`.
- Every dialog is the one shell in `components/ui/dialog.tsx` / `alert-dialog.tsx`, styled only in
  `app/styles/dialogs.css`: pick its width with `size` (`sm` 420 for questions and short forms, `md` 560 forms,
  `lg` 760 several editors or details, `xl` 960 tables, `full` steppers and phone pickers), never with a class. The
  body scrolls between a fixed Close and the footer (`FormFooter`, `DialogFooter`, a question's buttons), which stays
  in reach at the bottom. On a phone (640px and below) every dialog but `full` is a bottom sheet that rises above the
  keyboard, with a grab handle that closes it when pulled down (through Escape, so busy dialogs stay and unsaved
  input asks first); a question's buttons stack full width with the action on top. A dialog's own class styles what is
  inside it, never its width, padding, radius, height or scroll.
- **Keyboard (the user's rule, 7 December 2026).** Every form, dialog, menu and popover works from the keyboard, through
  shared code only; a screen never writes its own version.
  - *Escape* closes the topmost layer and nothing under it: a picker's popover, then the dialog around it. The Radix
    shells do this (`ui/dialog.tsx`, `alert-dialog.tsx`, `popover.tsx`, `dropdown-menu.tsx`, `sheet.tsx`, `tooltip.tsx`);
    never build a floating layer without one of them. A busy dialog stays, unsaved input asks first
    (`useDiscardChanges`), and an inline editor inside a dialog takes Escape for itself by stopping it
    (`onEscapeKeyDown`, as the transaction comment does). An Escape that no layer took dismisses the alerts on screen.
  - *Focus*: a dialog opens on its first field (or `data-autofocus`), keeps Tab inside, and hands the focus back to what
    opened it (`ui/return-focus.ts`). A menu or dialog that opens another dialog leaves the focus there as it closes
    (`focusMovedOn`), or the next key would replace what was typed. A question (`AlertDialog`, `ConfirmDialog`) opens on Cancel, so Enter never
    deletes by accident.
  - *Enter* in a single-line field goes to the next field and saves from the last one; ⌘Enter / Ctrl+Enter saves from
    any field, a note included. The rules are `lib/keyboard-flow.ts`, heard once for the whole document by
    `KeyboardFlow` (`components/keyboard-flow.tsx`, mounted in `app/layout.tsx`), so a new form gets them by being a
    `<form>` with a submit button. A field is anything filled in or chosen: typed inputs, lists, notes, and buttons that
    open a picker (a date, an account, a category). Checkboxes, switches, segmented buttons, the ⓘ and the footer are
    passed over and reached with Tab; mark any other control Enter should pass with `data-field-skip`. A note keeps
    Enter for line breaks, a button or picker opens, a search searches, a field with a highlighted suggestion takes it.
    A dialog with fields but no form still moves on, and saves nothing by itself.
  - A component that uses Enter or Escape itself calls `preventDefault()`, and the shared rule leaves that key alone. A
    field where Enter must act at once (a chat box, a one-line search) says so with `enterKeyHint` (`send`, `search`,
    `go`, `done`). Never read `event.key === 'Enter'` without `isComposingKey` from `lib/keyboard-flow.ts`: the Enter
    that confirms a Chinese, Japanese or Korean word is not the form's, and Safari sends it after the composition ended.
  - On a phone the keyboard's action key reads Next while fields follow and Done on a form's last field; the module
    writes `enterkeyhint` when a field takes the focus, and never over one the author set.
  - A block of fields inside another form (the inline `PaymentForm`) cannot be a form: it handles Enter with
    `focusNextField` / `leavesOnEnter` over its own wrapper and saves from its last field.
  `tests/keyboard-flow.mjs` and `e2e/keyboard.spec.mjs` pin all of this.
- A form says what is wrong under the field it belongs to, never only in a toast: `FieldError`
  (`presentation-foundation/field-error.tsx`) under the control, which carries `aria-invalid` and `aria-describedby`
  (`AmountCurrencyFields`, `GroupedPicker`, `CashAccountField` and `RecordNameInput` take the message as a prop). The
  income and expense forms list their problems with `entryFieldProblems` (`lib/record-save.ts`) and submit through
  `useEntrySubmit` (`components/record-dialog/entry-submit.ts`), which focuses the first field at fault and shakes each
  of them (`shakeField`, `lib/shake-field.ts`; still under reduced motion). An income or expense needs a name of at least
  one word: `useNameField` reads a category standing in for one as empty. The bot and imports still save without one; ⌘Enter /
  Ctrl+Enter there is Save and add another. A Save button is switched off only while something loads or saves, and
  then `FormFooter`'s `blocked` says why in words beside it, never in a hover title alone. Server errors stay in
  `ErrorPopup`.
- **Alignment (the user's rule, 7 December 2026).** Things that share a line share its edges, and a browser test
  measures it, so this is never left to the eye.
  - *Controls side by side share one top and one height.* Everything filled in, picked or pressed inside a form is
    `--control-height` tall (44px, `foundation.css`): inputs, selects, date pickers, a `Segmented` switch, and a button
    that sits beside a field. Never write that height in pixels again.
  - *A row of fields is `FieldRow` with a `Field` per control* (`presentation-foundation/field-row.tsx`, styles in
    `forms.css`). `Field` draws the label's line and the control; pass `group` when the control is a set of buttons
    (a `<label>` cannot wrap them), `fit` when it should be as wide as itself, and no `label` for the row's button. The
    row lines its fields up from the bottom, so a control without a label still shares the others' top. Do not lay a
    row out with a class of its own.
  - *Why it kept coming back:* `label` carries a 20px bottom margin for forms that stack. In a hand-made row aligned
    to the bottom that margin lifts every labelled field above the unlabelled switch or button beside it, and a
    default button is 40px beside a 44px field. A row that must stay hand-made clears its labels' margin and sizes
    its button with the token (`tests/alignment-rules.mjs` refuses one that does not).
  - *A table header starts where its column's cells start.* Browsers centre a `th`; the base rule in `tables.css`
    sets `text-align:start` once. A column of figures ends its header with its cells (`.amount`, a table's last
    column). Never centre a header over cells that are not centred.
  - *The check:* `e2e/alignment.spec.mjs` opens every screen, each of its tabs, every Settings section and every dialog
    at desktop, tablet and phone width and runs `alignmentProblems` (`e2e/alignment-audit.mjs`): tops and heights of
    the controls in each row, and each header's edge against its column, within 1.5px. A new screen or dialog in
    `e2e/screen-list.mjs` is checked by itself. `/dr` runs the same function at every size (Audit R). A row that is
    meant to differ carries `data-align-skip` with the reason in a comment beside it; a note (`textarea`) and a button
    drawn as words or an icon are centred on the row instead of sized to it.
- **Shimmer follows the screen (the user's rule, 15 November 2026).** Whenever a screen, tab or panel changes
  (a block added, removed, moved, resized or restyled), update its loading shimmer in the same change. Every loading
  shape is built from the loaded blocks' own classes, in the same order and columns: the drawer shimmer per route in
  `presentation-foundation/screen-skeletons.tsx` (`screenSkeletons`), the in-screen skeletons in
  `presentation-foundation/loading-placeholder.tsx`, and any panel's own loading state. When records arrive nothing
  may jump, appear from nowhere or vanish. Check it in the browser: capture the shimmer (a drawer tap) and the loaded
  page at the same width and compare them block for block. `tests/screen-shimmer.mjs` pins the order for Cash flow.
  A block that only some workspaces show (Loans' side column, Goals' list or empty state, Accounts' ⋯) follows a hint
  the workspace already knows before the records (`lib/shimmer-hints.ts`); an unknown hint keeps the usual shape. The
  page's actions row is reserved when they will not fit the top bar (`pageHeadings`, widths measured in English), and
  `e2e/screens.spec.mjs` pictures every shimmer beside its loaded screen.
- Every chart takes its look from the chart kit, `presentation-foundation/chart.tsx`: spread
  `chartGrid`, `chartAxis` / `chartValueAxis`, `chartTooltip`, `chartBar` (`groupedBar`, `stackTop`),
  `plannedBar` for anything scheduled or estimated (legend swatch `.chart-planned-key`), `sideBar` / `sideGrid` for bars drawn sideways from zero and `toneColor` for a gain or loss, `leadLine` /
  `leadArea` with `ChartGradient`, `chartLine`, `guideLine`, `referenceLine`, `chartDonut`, `chartSankey`
  and `chartHeight`; label ticks with `moneyTick`, `monthTick`, `monthLabel`. A time axis over days is `dayAxis`
  (a few whole days, each written as a date, never a month name that repeats on every tick; `dayLabel` in the tooltip),
  and a line through known days is drawn straight (`linear`), never as a curve that overshoots them. Never write grid dashes,
  axis lines, tooltip boxes, bar widths or gradients inline; change the kit and every chart follows.
  Charts over months show the whole period: months not reached yet are filled with what is planned.
  `tests/presentation-foundation.mjs` enforces this.
- Percentages go through `formatPercent` from `lib/format.ts`.
- **No blank strip beside a long column (the user's rule, 10 December 2026).** A side column beside a longer one
  (Dashboard's shorter column, the Transactions and Reports summaries, Budget's side, Recurring's Coming up, the
  selected account, Cash flow's Still to come) is a `StickySide` (`components/presentation-foundation/sticky-side.tsx`)
  or takes `useStickySide`: one that fits the screen stays under the top bar, a taller one scrolls until its foot shows
  and holds there. Drop the pin where the page falls to one column. Short side panels take the long page's secondary
  blocks (Recurring's review suggestions sit under Coming up) rather than leaving the side empty under them.
- Page children are spaced by the `.content` flex gap. Do not add outer margins
  to page sections, and give a centred child an explicit `width:100%`.
- Size layouts with `@container content (...)` queries, because the sidebar
  changes the room a page really has. Record tables keep their columns and
  scroll sideways when they do not fit, with the name column frozen
  (`position: sticky`) and at least 13rem wide; on a phone (560px and below)
  each record is a card with name and value on the first line. Names are never
  ellipsised, squeezed under another column or broken between letters, and no
  script measures a table to choose its layout (that flickered). Never hide a
  figure for lack of room: move it under the name with a label instead (Budget
  shows "Actual $1,231" under the category on a phone). Upcoming tables turn
  into stacked cards below 720px.
- Never stack a row while it still has room. A breakpoint guessed for the widest
  possible row (long UZS amounts, a progress line) stacks every ordinary row too
  early and leaves a gap with the date on a second line. Row lists that line up
  trailing columns (status, amount, actions) beside a name decide with
  `useColumnsFit` (`hooks/use-columns-fit.ts`): it measures what is on screen and
  sets `data-layout="columns"` or `"stacked"`, which the stylesheet lays out.
  Prefer `flex-wrap` / `auto-fit` grids that wrap by themselves; keep fixed
  `@container` widths for page-level layout (columns of panels), not for rows.
  `/dr` Audit L finds rows that wrapped while their first line had room.
- Motion lives in `app/styles/motion.css` and is timed by the tokens in
  `foundation.css` (`--ease-out`, `--ease-in`, `--motion-quick`, `--motion-settle`,
  `--motion-exit`, `--motion-lead`), never a literal curve. Every motion has a cause:
  a row that joins a list after a press or submit arrives (one watcher on the workspace,
  `useArrivalMarks`, sets `data-arrived` on every screen), then the totals it changed roll
  after it by the lead: group and section totals use `RollingText`, not plain text. Overlays leave as well as arrive, sooner than they came;
  the shared `DialogContent` plays its exit even when the parent removes it while open.
  A page's entrance plays once, on the first thing it shows after a link or Back; a
  skeleton swapped for content on the same page appears in place (`data-settled`). Transform and opacity only. Under reduced motion nothing travels, but arrivals and
  overlays still fade (≤150ms), so a change is never silent.
- What answers the pointer lives in `app/styles/interaction.css`: a pressed control gives (`scale(.97)`, wide rows
  half of that), fields and panels firm up their edge on hover, the drawer marks the open page with a bar, stat tiles
  and asset cards glow where the pointer is (`usePointerGlow`), and the top bar draws its edge once the page scrolls.
  `Segmented` slides its pressed marker (the option's `::before`) from the option pressed before; style the marker,
  never the pressed button's own background. A new clickable row or card needs a hover state and a focus ring.
- The command menu (`components/workspace/command-menu.tsx`, styles in `app/styles/command.css`, rules in
  `lib/command-menu.ts`) opens with ⌘K / Ctrl+K, "/" outside a field, or the top bar's search button. It lists every
  drawer destination (read from `navigation.ts`, so a new page appears by itself), the common actions and, once
  something is typed, saved records and goals plus a search of Transactions. A new workspace-wide action gets a line
  there. The shell renders it once; the top bar opens it by event (`openCommandMenu`) and never imports it.
- Light and dark trade places as a circle opening from the toggle (`useThemeSwitch` in `components/theme-provider.tsx`,
  a view transition); change the theme through it, never `setTheme` directly. A tapped destination draws a line along
  the top bar's edge (`data-pending`) until its route arrives.
- Define each shared selector once. Change the existing rule instead of adding a
  later override, and delete rules when their class is no longer rendered.
- Cover shared UI pieces and label translations in `tests/design-system.mjs`.
- Category colors must come from `lib/category-colors.ts`. Use `CategoryBadge` for category labels and `categoryColor` for category charts. Keep colors stable across sorting and languages, with readable light/dark badge styles.

## Landing and sign-in

- Signed-out visitors see `LandingPage` (`components/landing-page.tsx`) at `/`: the
public product tour (floating nav, the headline, straight under it the tinted "what is it"
block with the app itself, which is the selling point and stays first (the user's rule, 24 November 2026),
a short demo of one expense going in, a grid of feature tiles, closing band). Nothing on it is a
grey stand-in: every row a visitor sees is a real one with sample figures. Say a thing once: no second heading
repeating the one above it. Sign-in is its own page at
`signInPath` (`lib/sign-in-path.ts`), a single centred card beside a wider showcase panel that holds the app itself
(`AuthShowcase`), laid out wide enough that the dashboard's net worth chart comes first and shows in full; no chart
there is drawn by hand. Its other ways in (Google, phone) are
buttons that show their names, and a form there never switches its button off to say something is
wrong: the reason goes under the field (`FieldError`), as in the workspace. The shell picks
between them; link to `signInPath`, never to `/`, when someone needs to sign in.
Landing figures are sample data through the shared formatters, and every claim
on it must match the privacy policy and a feature that exists.
Both are rendered on the server for visitors without session cookies
(`VisitorHint` in the workspace layout), in the language of the request's
`Accept-Language`; keep them free of browser-only code during render.
`tests/landing-page.mjs` covers all of this.
