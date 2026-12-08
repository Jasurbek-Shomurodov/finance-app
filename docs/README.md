# Docs index

Where to read what. Rules for agents start in [`AGENTS.md`](../AGENTS.md); this index adds the reference pages.

## How the app is built

| Page | What it covers |
|---|---|
| [Architecture](architecture.md) | Stack, request flow, front end, routes, cron jobs, Telegram bot, assistant, quality gates |
| [Data model](data-model.md) | The `finance_records` table and its kinds, every other table by job, how data is reached, invariants |
| [Design language](design-language.md) | Colour roles (orange brand, 8 December 2026), type, space, radius, shadow, motion, components |
| [Product map](product-map.md) | What each screen answers, one home per feature, system design notes |
| [Improvement plan, December 2026](improvement-plan-2026-12.md) | What to improve next, in order |

## Rules by area (`docs/agents/`)

[Interface](agents/interface.md) · [UI method](../UI-AGENT.md) · [Formatting](agents/formatting.md) ·
[Households](agents/households.md) · [Scheduled payments](agents/scheduled-payments.md) ·
[Database and tests](agents/database-and-tests.md) · [Shared modules](agents/shared-modules.md) ·
[Languages](agents/languages.md)

## Topics

| Page | Topic |
|---|---|
| [Currencies](currencies.md) | Currency handling |
| [Portfolio snapshots](portfolio-snapshots.md) | Net worth history |
| [Investment comparison](investment-comparison.md) | Benchmarks |
| [Reliability and restore](reliability-and-restore.md) | Backups, restore, revisions |
| [Database backup](database-backup.md) | Backing up the database |
| [Telegram accounts](telegram-accounts.md) | Bot sign-up and web sign-in |
| [Email setup](email-setup-resend.md) | Auth emails through Resend |
| [Cloudflare](cloudflare.md) | Cloudflare in front of Vercel |
| [Vercel](../VERCEL.md) | Vercel setup |
| [Daily finance workflows](daily-finance-workflows.md) | Everyday flows |
| [Business tracking](business-tracking-reference.md) | Businesses, P&L, tax prep |

## History and research (dated, may be out of date)

[Roadmap status](roadmap-implementation.md) · [Feature opportunities, September](feature-opportunities-2026-09.md) ·
[Competitive research](competitive-feature-research.md) · [Reference app research](reference-app-research.md) ·
[Design review, September](design-review-2026-09.md) · [Public launch audit](public-launch-audit.md) ·
[Planning upgrade](planning-upgrade.md) · [Workspace improvements](workspace-improvements.md) ·
[Manual QA results](manual-qa-results.md) · [Review agents](review-agents.md)
