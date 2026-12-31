import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTS } from './helpers/load-ts.mjs';
const { assistantContext, assistantRequestSchema, assistantInstructions } = loadTS('lib/assistant.ts');
const { investmentPnl } = loadTS('lib/investment-pnl.ts');

const record = (id, name, kind, amount, date, extra = {}) => ({ id, name, kind, currency: 'USD', amount, quantity: 1, cost: 0, rate: 0, date, frequency: 'Once', notes: '', ...extra });
const data = { categories: [{ id: 'pets', name: 'Pets', direction: 'expense' }], occurrences: [], activity: [], investmentLinks: [],
 goals: [{ id: 'g', name: 'Emergency fund', allocated: 4200, target: 10000, target_date: '2027-12-02', archived: false, currency: 'USD', monthly_contribution: 400 }, { id: 'old', name: 'Old goal', allocated: 1, target: 2, archived: true }],
 records: [record('cash', 'Main account', 'Cash', 5000.4, '2026-01-01'), record('loan', 'Car loan', 'Loan', 125000000, '2027-01-01', { currency: 'UZS' }), record('rent', 'Rent', 'Rent expense', 900, '2026-01-03', { frequency: 'Monthly' }),
  record('food', 'Market', 'Living expense', 120.6, '2026-09-10'), record('vet', 'Vet', 'Other expense', 80, '2026-10-01', { custom_category_id: 'pets' }), record('pay', 'Payroll', 'Salary', 3000, '2026-09-05')] };

test('the assistant snapshot lists holdings, debts, monthly cash flow, scheduled bills and open goals in whole amounts, with dates and amounts formatted as the app shows them', () => {
 const text = assistantContext(data, '2026-10-02', 'USD', { USD: 1, UZS: 12500 });
 assert.match(text, /Today is 2 October 2026\. Display currency: USD\./);
 assert.match(text, /- Main account \(Cash\): \$5,000\n/);
 assert.match(text, /- Car loan \(Loan\): \$10,000, due 1 January 2027/);
 assert.match(text, /September 2026: income \$3,000, spending \$121 \(Living expense \$121\)/);
 assert.match(text, /October 2026 \(so far\): income \$0, spending \$80 \(Pets \$80\)/);
 assert.match(text, /3 October 2026 Rent \(Rent expense, Monthly\): \$900, Upcoming/);
 assert.match(text, /Emergency fund: \$4,200 of \$10,000 by 2 December 2027, saving \$400 a month/);
 assert.doesNotMatch(text, /Old goal/);
 assert.doesNotMatch(text, /\d{4}-\d{2}/, 'no ISO dates or months reach the model');
 assert.match(assistantInstructions, /exactly as the snapshot writes them/);
 // The snapshot follows the person's language, so the assistant's figures match the rest of the app.
 const ru = assistantContext(data, '2026-10-02', 'USD', { USD: 1, UZS: 12500 }, { language: 'ru' });
 assert.match(ru, /Today is 2 октября 2026\./);
 assert.match(ru, /Main account \(Cash\): 5\s000\s\$/);
 assert.match(ru, /Сентябрь 2026: income 3\s000\s\$/);
 assert.match(assistantContext(data, '2026-10-02', 'USD', { USD: 1, UZS: 12500 }, { language: 'de' }), /Car loan \(Loan\): 10\.000\s\$, due 1\. Januar 2027/);
 assert.equal(assistantContext(data, '2026-10-02', 'USD', { USD: 1 }, { language: 'xx' }), assistantContext(data, '2026-10-02', 'USD', { USD: 1 }), 'an unknown language reads as English');
 assert.match(assistantContext(data, '2026-10-02', 'USD', { USD: 1 }), /Car loan \(Loan\): — \(Exchange rate unavailable\), due/, 'no inferred exchange rate');
 assert.doesNotMatch(assistantInstructions, /\d{4}-\d{2}-\d{2}/, 'the instructions carry no per-request data, so they cache');
});

test('holdings are worth their live quote, as the Net worth card shows them, and kinds, frequencies and statuses read in the person\'s language', () => {
 // Review S2: the snapshot valued a stock at its stored price while Overview showed the live quote, and wrote "Rent expense, Monthly, due" in English whatever the language.
 const stock = record('aapl', 'AAPL', 'Stock', 100, '2026-01-01', { quantity: 2 });
 const market = { rates: { USD: 1, UZS: 12500 }, fx: null, quotes: { 'Stock:AAPL': { usd: 150, source: 'test', fetchedAt: '2026-10-02T00:00:00Z' } }, errors: {}, stocksConfigured: true };
 const records = [...data.records, stock];
 const stored = assistantContext({ ...data, records }, '2026-10-02', 'USD', { USD: 1, UZS: 12500 });
 assert.match(stored, /- AAPL \(Stock\): \$200\n/, 'without market data the stored price stands');
 const live = assistantContext({ ...data, records }, '2026-10-02', 'USD', { USD: 1, UZS: 12500 }, { market });
 assert.match(live, /- AAPL \(Stock\): \$300\n/, '2 × the $150 quote');
 const goals = [{ id: 'n', name: 'Net worth', kind: 'net_worth', allocated: 0, target: 20000, archived: false, currency: 'USD' }];
 assert.match(assistantContext({ ...data, records, goals }, '2026-10-02', 'USD', { USD: 1, UZS: 12500 }, { market }), /- Net worth: −\$4,700 of \$20,000/, '$5,000 cash + $300 of stock − the $10,000 loan, at the live quote');
 assert.match(assistantContext({ ...data, records }, '2026-10-02', 'EUR', { USD: 1, UZS: 12500 }, { market }), /- AAPL \(Stock\): — \(Exchange rate unavailable\)/, 'no rate into the display currency: missing, never under USD');
 const words = { 'Rent expense': 'Аренда', Monthly: 'Ежемесячно', Upcoming: 'Скоро', Loan: 'Кредит', Cash: 'Наличные' };
 const ru = assistantContext(data, '2026-10-02', 'USD', { USD: 1, UZS: 12500 }, { language: 'ru', t: key => words[key] ?? key });
 assert.match(ru, /Rent \(Аренда, Ежемесячно\): 900\s\$, Скоро/);
 assert.match(ru, /Car loan \(Кредит\)/);
 assert.match(ru, /Main account \(Наличные\)/);
 assert.doesNotMatch(ru, /\(Rent expense|\(Loan\)|\(Cash\)|, Monthly/, 'no English kind, frequency or status reaches a Russian reader');
});

test('an investment goal reads in units of its symbol and a net-worth goal by its net worth, never allocated money (MONEY-006)', () => {
 const wallet = { id: 'h', name: 'Coinbase', kind: 'Crypto', currency: 'USD' };
 const goals = [
  { id: 'i', name: 'Half a coin', kind: 'investment', holding_account_id: 'h', asset_kind: 'Crypto', asset_symbol: 'BTC', allocated: 0, target: 0.5, archived: false, target_date: '2027-06-01' },
  { id: 'n', name: 'Net worth', kind: 'net_worth', allocated: 0, target: 20000, archived: false, currency: 'USD' },
 ];
 const records = [...data.records, record('coin', 'Bitcoin', 'Crypto', 60000, '2026-01-01', { quantity: 0.2, holding_account_id: 'h' })];
 const text = assistantContext({ ...data, goals, records, holdingAccounts: [wallet] }, '2026-10-02', 'USD', { USD: 1, UZS: 12500 });
 assert.match(text, /- Half a coin: 0\.2 BTC of 0\.5 BTC by 1 June 2027\n/, 'units, never the target as $1');
 // Net worth: $5,000 cash + 0.2 BTC at $60,000 − the UZS 125,000,000 loan ($10,000); allocated is not its value.
 assert.match(text, /- Net worth: \$7,000 of \$20,000$/);
 const missing = assistantContext({ ...data, goals, records, holdingAccounts: [wallet] }, '2026-10-02', 'USD', { USD: 1 });
 assert.match(missing, /- Net worth: — \(Exchange rate unavailable\) of \$20,000/, 'a debt without a rate leaves the net worth unknown');
});

test('the assistant snapshot shows goals in the display currency too, and never an amount under another currency', () => {
 // Review BOT-004: goals kept their own currency and an amount without a rate kept its own label.
 const goals = [{ id: 'u', name: 'House', allocated: 25000000, target: 125000000, archived: false, currency: 'UZS', funding_monthly: 1250000 }];
 const text = assistantContext({ ...data, goals }, '2026-10-02', 'USD', { USD: 1, UZS: 12500 });
 assert.match(text, /House: \$2,000 of \$10,000, saving \$100 a month/);
 assert.match(text, /Display currency: USD\.\n/, 'nothing is missing');
 const missing = assistantContext({ ...data, goals }, '2026-10-02', 'EUR', { USD: 1, UZS: 12500 });
 assert.match(missing, /House: — \(Exchange rate unavailable\) of — \(Exchange rate unavailable\), saving — \(Exchange rate unavailable\) a month/);
 assert.doesNotMatch(missing, /UZS|\$/);
 assert.match(missing, /Display currency: EUR\. \d+ amounts in currencies without a rate are written as — and left out of any total\./);
 assert.match(missing, /amounts in currencies without a rate are left out/, 'the month counts its own missing amounts');
});

test('assistant requests start and end with the user and stay small', () => {
 const ok = { messages: [{ role: 'user', content: 'Hi' }], currency: 'USD', rates: { USD: 1 }, language: 'en' };
 assert.ok(assistantRequestSchema.safeParse(ok).success);
 assert.ok(!assistantRequestSchema.safeParse({ ...ok, messages: [{ role: 'assistant', content: 'Hi' }] }).success);
 assert.ok(!assistantRequestSchema.safeParse({ ...ok, messages: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Yes' }] }).success);
 assert.ok(!assistantRequestSchema.safeParse({ ...ok, messages: Array.from({ length: 21 }, () => ({ role: 'user', content: 'x' })) }).success);
 assert.ok(!assistantRequestSchema.safeParse({ ...ok, messages: [{ role: 'user', content: 'x'.repeat(4001) }] }).success);
 assert.ok(!assistantRequestSchema.safeParse({ ...ok, rates: { USD: -1 } }).success);
});

test('the assistant route needs a key and a session, reads only the owner rows and asks Claude with fallbacks', async () => {
 const calls = [], reads = [], markets = [];
 // The route reads the real clock and covers this month and the two before it, so the split expense is dated this month
 // (a fixed September date dropped out of that window on 1 December 2026 and failed the test).
 const thisMonth = new Date().toISOString().slice(0, 8) + '01';
 let records = data.records.map(item => item.id === 'food' ? { ...item, date: thisMonth } : item);
 let reply = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'You spent 121 USD.' }] };
 const clients = [], options = [];
 class Fake { constructor(settings) { clients.push(settings); this.beta = { messages: { create: async (body, opts) => { calls.push(body); options.push(opts); if (opts?.signal?.aborted) throw Error('aborted'); return reply; } } }; } }
 Fake.RateLimitError = class extends Error {}; Fake.AuthenticationError = class extends Error {};
 let auth = { token: 'owner-token', user: { id: 'u1' } };
 let planningFails = false, historyFails = false;
 const history = { records: [record('gold', 'Gold coins', 'Valuables', 1300, '2026-01-01')], events: [{ id: 'g1', record_id: 'gold', event_type: 'contribution', amount: 1000, occurred_on: '2026-02-01', created_at: '2026-02-01T10:00:00Z', balance: 1000, notes: '' }, { id: 'g2', record_id: 'gold', event_type: 'valuation', amount: 0, occurred_on: '2026-09-01', created_at: '2026-09-01T10:00:00Z', balance: 1300, notes: '' }] };
 const planningReads = [];
 const route = loadTS('app/api/assistant/route.ts', {
  '@anthropic-ai/sdk': { __esModule: true, default: Fake },
  '@/lib/supabase': { session: async () => auth, sameOrigin: () => true },
  '@/app/api/portfolio-history/route': { GET: async () => historyFails ? Response.json({ error: 'Could not load portfolio history.' }, { status: 503 }) : Response.json(history) },
  '@/app/api/planning/route': { GET: async req => { planningReads.push(req.url); return planningFails ? Response.json({ error: 'Could not load' }, { status: 503 }) : Response.json({ ...data, records }); } },
  '@/lib/server-records': { readOwnerRows: async (table, token) => { reads.push([table, token]); return [{ record_id: 'food', position: 0, category_id: 'pets', amount: 120.6 }]; } },
  '@/lib/monitoring': { reportError: async () => {} },
  '@/lib/market-cache': { cachedMarket: async request => { const args = [request.crypto, request.stocks, request.stockAccess, request.metals]; markets.push(args); return { rates: { USD: 1, UZS: 12500 }, fx: null, quotes: { 'Stock:AAPL': { usd: 150, source: 'test', fetchedAt: '2026-10-02T00:00:00Z' } }, errors: {}, stocksConfigured: true }; } },
 });
 const request = body => new Request('https://app.example/api/assistant', { method: 'POST', body: JSON.stringify(body) });
 const body = { messages: [{ role: 'user', content: 'How much did I spend?' }], currency: 'USD', rates: { USD: 1 }, language: 'en' };
 delete process.env.ANTHROPIC_API_KEY;
 assert.equal((await route.POST(request(body))).status, 503);
 process.env.ANTHROPIC_API_KEY = 'test-key';
 try {
  auth = null; assert.equal((await route.POST(request(body))).status, 401);
  auth = { token: 'owner-token', user: { id: 'u1' } };
  assert.equal((await route.POST(request({ ...body, messages: [] }))).status, 400);
  const response = await route.POST(request(body));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { answer: 'You spent 121 USD.' });
  assert.ok(reads.every(([, token]) => token === 'owner-token'));
  assert.deepEqual(reads.map(([table]) => table), ['transaction_splits']);
  // The Budget and Reports read, with the loan payments, for the current month and the two before it.
  const asked = new URL(planningReads[0]);
  assert.deepEqual([asked.pathname, asked.searchParams.get('scope'), asked.searchParams.has('debts')], ['/api/planning', 'budget', true]);
  assert.match(calls.at(-1).messages[0].content[0].text, /Pets \$121/, 'a split transaction counts under the category it was split into');
  // What the investments earned comes from the history Profit & loss reads, at the request's rates without a market feed.
  assert.match(calls.at(-1).messages[0].content[0].text, /## Investment profit and loss since tracking began \(USD\)\n- Total: \+\$300 \(\+30%\) on \$1,000 invested; value today \$1,300/);
  assert.match(calls.at(-1).messages[0].content[0].text, /- Gold coins \(Valuables\): \+\$300 \(\+30%\), value \$1,300/);
  // A purchase in another currency counts at its own day's rate, which the history brings: 12,000,000 UZS cost $1,200 at
  // 10,000 a dollar and is worth $960 at today's 12,500. At today's rate alone it read as $0 lost.
  const dollars = { ...history };
  Object.assign(history, { records: [record('dep', 'Deposit', 'Valuables', 12000000, '2026-01-01', { currency: 'UZS' })], events: [{ id: 'd1', record_id: 'dep', event_type: 'contribution', amount: 12000000, occurred_on: '2026-02-01', created_at: '2026-02-01T10:00:00Z', balance: 12000000, notes: '' }], fx: [{ date: '2026-01-30', rates: { USD: 1, UZS: 10000 } }] });
  const foreign = { ...body, rates: { USD: 1, UZS: 12500 } };
  assert.equal((await route.POST(request(foreign))).status, 200);
  assert.match(calls.at(-1).messages[0].content[0].text, /- Total: \D?\$240 \(\D?20%\) on \$1,200 invested; value today \$960; .*currency effect \D?\$240\n/);
  assert.match(calls.at(-1).messages[0].content[0].text, /- Deposit \(Valuables\): \D?\$240 \(\D?20%\), value \$960/);
  // No kept rates, or none for that day: today's rate stands in, as on the screen, and the answer still comes.
  for (const fx of [[], undefined, [{ date: '2026-06-01', rates: { USD: 1, UZS: 11000 } }]]) {
   history.fx = fx;
   assert.equal((await route.POST(request(foreign))).status, 200);
   assert.match(calls.at(-1).messages[0].content[0].text, /on \$960 invested; value today \$960/);
  }
  delete history.fx; Object.assign(history, dollars);
  historyFails = true;
  assert.equal((await route.POST(request(body))).status, 200, 'an unreadable history leaves the section out, and still answers');
  assert.doesNotMatch(calls.at(-1).messages[0].content[0].text, /Investment profit and loss/);
  historyFails = false;
  planningFails = true;
  assert.equal((await route.POST(request(body))).status, 503, 'a failed read answers, and asks the model nothing');
  planningFails = false;
  const sent = calls.at(-1);
  assert.equal(sent.model, 'claude-opus-5-5');
  assert.equal(sent.fallbacks, 'default');
  assert.deepEqual(sent.betas, ['server-side-fallback-2026-07-01']);
  assert.match(sent.messages[0].content[0].text, /Snapshot of my finances/);
  assert.deepEqual(sent.messages[0].content[0].cache_control, { type: 'ephemeral' });
  assert.deepEqual(sent.messages.at(-1), body.messages[0]);
  assert.deepEqual(clients.at(-1), { timeout: 60_000, maxRetries: 1 });
  assert.equal(markets.length, 0, 'no holding to quote, no market feed read');
  // A holding is quoted live for the snapshot, as the Net worth card shows it, and the labels follow the language asked for.
  records = [...data.records, record('aapl', 'AAPL', 'Stock', 100, '2026-01-01', { quantity: 2 })];
  assert.equal((await route.POST(request({ ...body, language: 'ru' }))).status, 200);
  assert.deepEqual(markets.at(-1), [[], ['AAPL'], true, []]);
  const snapshot = calls.at(-1).messages[0].content[0].text;
  assert.match(snapshot, /AAPL \(Акции\): 300\s\$/);
  assert.match(snapshot, /Rent \(Расходы на аренду, Ежемесячно\)/);
  records = data.records;
  assert.ok(options.at(-1).signal instanceof AbortSignal);
  // A visitor who leaves before the answer is not reported as an assistant failure.
  const left = new AbortController(); left.abort();
  const gone = await route.POST(new Request('https://app.example/api/assistant', { method: 'POST', body: JSON.stringify(body), signal: left.signal }));
  assert.equal(gone.status, 499);
  reply = { stop_reason: 'refusal', content: [] };
  assert.equal((await route.POST(request(body))).status, 422);
 } finally { delete process.env.ANTHROPIC_API_KEY; }
});

test('an answer longer than a question comes back in the history without failing the next question', () => {
 const ok = { currency: 'USD', rates: { USD: 1 }, language: 'en' };
 const long = 'x'.repeat(20000);
 const parsed = assistantRequestSchema.safeParse({ ...ok, messages: [{ role: 'user', content: 'List my bills' }, { role: 'assistant', content: long }, { role: 'user', content: 'And the total?' }] });
 assert.ok(parsed.success, 'review API-001: one long answer blocked every later question');
 assert.equal(parsed.data.messages.at(-1).content, 'And the total?');
 assert.equal(parsed.data.messages.reduce((total, turn) => total + turn.content.length, 0) <= 12000, true, 'the newest turns that fit still go to the model');
 assert.ok(!assistantRequestSchema.safeParse({ ...ok, messages: [{ role: 'user', content: 'x'.repeat(4001) }] }).success, 'a question stays capped');
 assert.ok(!assistantRequestSchema.safeParse({ ...ok, messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'x'.repeat(40001) }, { role: 'user', content: 'b' }] }).success);
});

test('the snapshot counts what the screens count: every target of an investment goal, split categories, Tracker expenses and loan installments', () => {
 const wallet = { id: 'h', name: 'Coinbase', kind: 'Crypto', currency: 'USD' }, broker = { id: 's', name: 'Broker', kind: 'Stock', currency: 'USD' };
 const coin = record('btc', 'BTC', 'Crypto', 60000, '2026-01-01', { quantity: 0.2, holding_account_id: 'h' }), shares = record('aapl', 'AAPL', 'Stock', 100, '2026-01-01', { quantity: 3, holding_account_id: 's' });
 const goals = [{ id: 'i', name: 'Portfolio', kind: 'investment', allocated: 0, target: 0, archived: false, investment_targets: [{ holding_account_id: 'h', asset_kind: 'Crypto', asset_symbol: 'BTC', target: 0.5 }, { holding_account_id: 's', asset_kind: 'Stock', asset_symbol: 'AAPL', target: 10 }] },
  { id: 'gone', name: 'Moved', kind: 'investment', allocated: 0, target: 1, archived: false, holding_account_id: 'old', asset_kind: 'Crypto', asset_symbol: 'ETH' }];
 const records = [...data.records, coin, shares];
 const text = assistantContext({ ...data, goals, records, holdingAccounts: [wallet, broker] }, '2026-10-02', 'USD', { USD: 1, UZS: 12500 });
 assert.match(text, /- Portfolio: 0\.2 BTC of 0\.5 BTC, 3 AAPL of 10 AAPL\n/);
 assert.match(text, /- Moved: — of 1 ETH/, 'an account no longer there reads unknown, never 0');
 const words = assistantContext(data, '2026-10-02', 'USD', { USD: 1, UZS: 12500 }, { t: key => key === 'Living expense' ? 'Расходы' : key });
 assert.match(words, /spending \$121 \(Расходы \$121\)/, 'a built-in category reads in the person\'s language');
 const splits = [{ record_id: 'food', position: 0, category_id: 'pets', amount: 100.6 }, { record_id: 'food', position: 1, category_id: 'Living expense', amount: 20 }];
 assert.match(assistantContext(data, '2026-10-02', 'USD', { USD: 1, UZS: 12500 }, { splits }), /September 2026: income \$3,000, spending \$121 \(Pets \$101, Living expense \$20\)/);
 const loan = record('monthly', 'Bank loan', 'Loan', 1000, '2028-01-15', { estimated_monthly_payment: 100, opened_on: '2026-01-15', created_at: '2026-10-01T00:00:00Z' });
 const planned = { ...data, goals: [], records: [...data.records, loan] };
 const reminders = debtPayments => assistantContext({ ...planned, debtPayments }, '2026-10-02', 'USD', { USD: 1, UZS: 12500 }).split('## Debt and deposit reminders')[1].split('## Savings goals')[0];
 assert.match(reminders([]), /15 October 2026 Bank loan \(Loan\): \$100/, 'an unpaid month is listed');
 assert.doesNotMatch(reminders([{ record_id: 'monthly', date: '2026-10-05', amount: 100 }]), /15 October 2026 Bank loan/, 'a paid month is not');
});

test('the snapshot says what the investments earned, in total and by holding, in the person\'s number style', () => {
 const records = [record('flat', 'Flat', 'Property', 90000, '2026-01-01'), record('btc', 'Bitcoin', 'Valuables', 500, '2026-01-01')];
 const event = (id, record_id, event_type, amount, occurred_on, balance) => ({ id, record_id, event_type, amount, occurred_on, created_at: occurred_on + 'T10:00:00Z', balance, notes: '' });
 const pnl = investmentPnl({ records, events: [event('f1', 'flat', 'contribution', 100000, '2026-02-01', 100000), event('f2', 'flat', 'valuation', 0, '2026-09-01', 90000), event('b1', 'btc', 'contribution', 400, '2026-02-01', 400), event('b2', 'btc', 'valuation', 0, '2026-09-01', 500)], market: { rates: { USD: 1 }, quotes: {}, errors: {}, fx: null, stocksConfigured: false }, currency: 'USD', today: '2026-10-02' });
 const text = assistantContext(data, '2026-10-02', 'USD', { USD: 1, UZS: 12500 }, { pnl, language: 'de' });
 assert.match(text, /- Total: \u22129\.900\s\$ \(\u22129,9\s?%\) on 100\.400\s\$ invested/);
 assert.match(text, /- Flat \(Property\): \u221210\.000\s\$ \(\u221210\s?%\), value 90\.000\s\$/);
 assert.match(text, /- Bitcoin \(Valuables\): \+100\s\$ \(\+25\s?%\)/);
 assert.doesNotMatch(assistantContext(data, '2026-10-02', 'USD', { USD: 1 }), /Investment profit and loss/, 'no history, no section');
});

test('scheduled items name the category a person added, and the general one when there is none or it cannot be found', () => {
 const bill = (id, name, extra) => record(id, name, 'Other expense', 50, '2026-01-20', { frequency: 'Monthly', ...extra });
 const records = [bill('a', 'Vet plan', { custom_category_id: 'pets' }), bill('b', 'Storage', {}), bill('c', 'Lost', { custom_category_id: 'gone' })];
 const text = assistantContext({ ...data, records }, '2026-10-02', 'USD', { USD: 1 });
 assert.match(text, /Vet plan \(Pets, Monthly\): \$50/);
 assert.match(text, /Storage \(Other expense, Monthly\): \$50/);
 assert.match(text, /Lost \(Other expense, Monthly\): \$50/);
});

test('the instructions send people only to screens the drawer has, by the drawer\'s own words', () => {
 const { sections } = loadTS('components/workspace/navigation.ts', { 'lucide-react': new Proxy({}, { get: () => () => null }) });
 const labels = sections.map(section => section.label);
 const named = /where in the app to look or what to record \(([^)]+)\)/.exec(assistantInstructions)?.[1].split(', ');
 assert.ok(named?.length, 'the instructions name the screens to look in');
 for (const screen of named) assert.ok(labels.includes(screen), `${screen} is not a screen in the drawer`);
 // Where money is kept and owed: Accounts merged into Investments on 14 December 2026.
 for (const screen of ['Transactions', 'Investments', 'Loans & debts']) assert.ok(named.includes(screen), screen);
 // A screen that was removed or renamed must not come back anywhere in the text, in or out of that list.
 for (const gone of ['Accounts', 'Spending plans', 'Upcoming payments', 'Income & expenses']) assert.doesNotMatch(assistantInstructions, new RegExp(`\\b${gone}\\b`), gone);
});
