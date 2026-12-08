# Design language: premium minimal

One visual language for all four apps (finance-app, game-club-finance, taomiq, zar-kebab-pos), adopted on
29 November 2026. Each repository defines these values once, as CSS custom properties in its own token file, and
every component reads the tokens instead of literal colours, sizes, shadows or curves. In finance-app the tokens
live at the top of `app/styles/foundation.css` (type, space, radius, shadow, motion) and in
`app/styles/forms.css` (the light palette); the dark palette is the `:root` line after `@theme inline` in
`foundation.css`.

The character: a near-white canvas, true black ink and black primary buttons, hairline dividers, large bold
tight-tracked headings, small uppercase micro-labels, floating white cards with soft wide shadows, generous
whitespace and short, smooth, purposeful motion.

## Colour roles

Use the role, never the hex. Dark mode defines the same roles.

| Role | Light | Dark | Use |
|---|---|---|---|
| `--background` (canvas) | `#fafafa` | `#0a0a0a` | Page and drawer |
| `--card` | `#ffffff` | `#141414` | Cards, panels, tiles |
| `--popover` | `#ffffff` | `#18181b` | Menus, popovers, tooltips |
| `--muted` / `--secondary` (panel) | `#f4f4f5` | `#1c1c1f` | Inset panels, tracks, segmented controls |
| `--accent` | `#f0f0f1` | `#232326` | Hover and selected rows, tinted blocks |
| `--foreground` (ink) | `#0a0a0a` | `#fafafa` | Text, active tab lines |
| `--muted-foreground` | `#5f5f66` | `#a1a1aa` | Secondary text and micro-labels (AA on canvas and panel) |
| `--primary` / `--primary-foreground` | `#0a0a0a` / `#ffffff` | `#fafafa` / `#0a0a0a` | Primary buttons |
| `--border` (hairline) | `#e5e5e5` | `#27272a` | 1px dividers and card edges |
| `--input` | `#d9d9dc` | `#3f3f46` | Field borders |
| `--ring` | `#b84a0c` | `#ffa366` | Focus rings (the brand ink) |
| `--mark-bg` / `--mark-fg` | `#0a0a0a` / `#ffffff` | `#fafafa` / `#0a0a0a` | Brand mark |
| `--brand` | `#e8590c` | `#ff8a3d` | Fills and markers: the active drawer marker, tab underline, progress, switches, selected borders, the lead chart line, the dot of the mark |
| `--brand-ink` | `#b84a0c` | `#ffa366` | Brand as text: links, "View all", a solid fill that carries a label (with `--on-brand`) |
| `--brand-soft` | 12% brand on card | 16% brand on card | Tinted chips, empty-state icons |
| `--positive` | `#1d7a52` | `#4cc38a` | Income, gains |
| `--negative` | `#c4262c` | `#ff8a80` | Overdue, overspent, owed |
| `--caution` | `#8a6100` | `#e8c14a` | Warnings (yellow, never the brand orange) |
| `--info` | `#2f5fd0` | `#7aa7ff` | Planned, scheduled, required paths |
| `--spend` | `#5b5bd6` | `#9e9eff` | The spending series in a chart, beside green income |
| `--series-1` … `--series-8` | orange, blue, teal, purple, pink, yellow, green, slate | the same hues, lighter | Chart series without a meaning of their own (`seriesColor(index)`) |

Colour has four jobs, and each colour has one (the user's rule, 8 December 2026):

- **Meaning:** green for money in, red for something wrong, yellow for a warning, blue for planned. An amount is never
  orange.
- **Brand:** orange marks where you are and what is selected, and is the colour of links. Primary buttons stay ink.
- **Identity:** a category keeps its own hue on its tile and on its bar (`hueBar` in `lib/category-colors.ts`).
- **Series:** a chart line or slice takes `leadColor`, `seriesColor(index)` or `chartColors` from the chart kit, never a
  literal. A net line among coloured bars stays ink (`netLine`).

Colour is never the only signal: a sign, an icon or a label says the same thing. Text reaches 4.5:1 and bars, markers
and focus rings 3:1 on canvas and card in both themes; `tests/color-contrast.mjs` measures the tokens.

## Typography

One sans face (Inter or Onest), also for display headings (`--font-display` is the UI face).

| Token | Value | Use |
|---|---|---|
| `--type-display-xl` | `clamp(40px, 5.4vw, 64px)` | Landing and setup headings; weight 700–800, tracking −0.035em |
| `--type-page` | `clamp(24px, 2.4vw, 30px)` | Page titles outside the top bar |
| `--type-display` | `clamp(20px, 1.8vw, 24px)` | Card, panel and dialog titles |
| `--type-stat` | `clamp(24px, 2.2vw, 30px)` | Key figures |
| `--type-body` | `16px` | Body text and fields (never below 16px in a field on a phone) |
| `--type-small` / `--type-caption` / `--type-micro` | `14px` / `13px` / `12px` | Supporting text |
| `--type-label` | `11px` | Uppercase micro-labels |
| `--weight-display` | `700` | Every display heading |
| `--tracking-display` | `-0.025em` | Every display heading |
| `--tracking-label` | `0.08em` | Micro-labels, always uppercase |

Amounts use tabular numbers (`font-variant-numeric: tabular-nums`) so digits line up.

## Space, radius and shadow

- Spacing scale in 4px steps on an 8px rhythm: `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16,
  `--space-5` 24, `--space-6` 32, `--space-7` 48, `--space-8` 64. Page gap `--space-page` 24px.
- Radius: `--radius-card` 12px for cards, `--radius-control` 10px for buttons and fields, `--radius-chip` 999px for
  pills and chips. Large radii only where they help (dialogs 20px, landing blocks 24–28px).
- Shadow: `--shadow-card` is a hairline plus a soft, large, low shadow
  (`0 1px 2px rgb(0 0 0/4%), 0 20px 40px -20px rgb(0 0 0/18%)` in light). Cards that answer a press lift by
  `--lift` (−2px) to `--shadow-float` under the pointer.

## Components

- **Primary button**: black fill, white label (inverted in dark). A call to action carries an `ArrowRight` with class
  `cta-arrow`, which nudges 3px ahead on hover or focus with the spring curve (mirrored right to left).
- **Cards and panels**: white on the canvas, 1px hairline, `--shadow-card`, no gradients.
- **Micro-labels**: eyebrows, drawer section headings and key-figure labels are 11px uppercase with 0.08em tracking
  in `--muted-foreground`.
- **Tabs**: underlined; the ink line slides from the tab pressed before to the new one. Segmented switches slide a
  white marker the same way.
- **Numbered progress tabs** (`NumberedSteps`): "01 02 03 …" in micro-label type, each over a 2px hairline; passed
  steps are ink, and the current step's line grows in. Used for onboarding, setup flows and the landing page's pillars.
- **Period scrubber** (`MonthScrubber`): the recent months as one track; press or drag to pick, the thumb springs to
  the month; arrow keys, Home and End step through. A `role="slider"` read as the month and year.
- **Headline figure**: the page's one headline amount counts up as it arrives (digits roll up from 0); every other
  figure appears at its value and rolls only when it changes.

## Motion

One set of tokens; transform and opacity only.

| Token | Value | Use |
|---|---|---|
| `--motion-fast` (`--motion-quick`) | 150ms | Presses, colour and hover changes |
| `--motion-base` (`--motion-settle`) | 250ms | Arrivals, sliding markers, lifts |
| `--motion-slow` | 400ms | Growing lines, large reveals |
| `--motion-exit` | 140ms | Overlays leaving (sooner than they came) |
| `--motion-lead` | 120ms | Delay of an effect after its cause |
| `--ease-out` | `cubic-bezier(.22,1,.36,1)` | Everything that enters or settles |
| `--ease-in` | `cubic-bezier(.4,0,1,1)` | Exits |
| `--ease-spring` | `cubic-bezier(.34,1.56,.64,1)` | Small pops: chips, counts, thumbs, the CTA arrow |

- Page entrance: blocks cross-fade up 12px in turn, 40ms apart, none more than 200ms late.
- Press: tappables scale to `--press` (0.97); wide rows and cards to `--press-wide` (0.985).
- Pills and counts pop in with the spring; dialogs and menus scale in from 0.97 and leave faster.
- `prefers-reduced-motion: reduce`: nothing travels, scales, lifts or counts; arrivals and overlays only fade
  (≤150ms) so a change is never silent.

## Where it lives in finance-app

| What | File |
|---|---|
| Colour roles, both themes (`--brand`, `--brand-ink`, `--on-brand`, `--info`, `--spend`, `--series-*`) | `app/styles/foundation.css` |
| Type, space, radius, shadow and motion tokens | `app/styles/foundation.css`, `app/styles/motion.css` |
| Area styles (shell, tables, dialogs, forms, each screen) | `app/styles/*.css`, imported by `app/globals.css` |
| Chart colours: `leadColor`, `seriesColor(index)`, `chartColors`, `netLine` | `components/presentation-foundation/chart.tsx` |
| Category hues on tiles and bars (`categoryColor`, `hueBar`, `rankColor`) | `lib/category-colors.ts` |
| Status tone for pills and figures | `components/presentation-foundation/tone.ts` |
| Shared pieces: `StatTile`, `PageHeader`, `FieldRow` / `Field`, `DatePicker`, `FormattedNumberInput`, `Segmented`, `MonthScrubber`, `NumberedSteps`, `SortableList`, `EmptyState`, `ConfirmDialog`, `RowMenu`, `InfoHint`, skeletons | `components/presentation-foundation/` (index in `index.ts`) |
| Contrast of every role in both themes | `tests/color-contrast.mjs` |
| Alignment of controls and table headers | `tests/alignment-rules.mjs`, `e2e/alignment.spec.mjs` |

Rules for using them (shimmer, alignment, keyboard, lists, dialogs) are in `docs/agents/interface.md`; the working
method is in `UI-AGENT.md`.

## Applying it in another repository

1. Copy the colour roles, type, space, radius, shadow and motion tokens into that repo's token file under the same
   names (keep any existing names as aliases rather than renaming every rule).
2. Point its buttons, cards, tabs, inputs, dialogs, drawer and top bar at the tokens first; screens follow.
3. Keep both themes and reduced motion working, and check phone and desktop widths.
