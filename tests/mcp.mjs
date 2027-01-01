import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { loadTS } from './helpers/load-ts.mjs';
import { startFakeSupabase } from '../e2e/fake-supabase.mjs';

// The read-only address for connected apps, end to end over a real copy of the schema: signing an app in, what its
// token can read, and that it can reach nobody else's records and change nothing.
const me = '18300000-0000-4000-8000-000000000001', other = '18300000-0000-4000-8000-000000000002', id = n => `18300000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const origin = 'https://hoggish.test', callback = 'https://claude.ai/api/mcp/auth_callback', port = 54397;
const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).slice(0, 7), day = month + '-01';
let fake, jar = new Map(), requests = [];
const realFetch = globalThis.fetch, env = { ...process.env };
const cookies = async () => ({ get: name => jar.has(name) ? { value: jar.get(name) } : undefined, set: (name, value) => jar.set(name, value), delete: name => jar.delete(name) });
const overrides = { 'next/headers': { cookies }, '@/lib/after-response': { afterResponse: work => void work() } };
// One module cache, so the reader the routes ask is the one the tests run them in.
const modules = new Map(), load = file => loadTS(file, overrides, modules), route = file => load(`app/${file}/route.ts`);
const quiet = console.error;

before(async () => {
 console.error = () => {};
 fake = await startFakeSupabase({ port });
 Object.assign(process.env, { SUPABASE_URL: fake.url, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SERVICE_ROLE_KEY: fake.serviceKey, APP_ORIGIN: origin });
 globalThis.fetch = (url, init) => { requests.push({ url: String(url), method: init?.method ?? 'GET' }); return String(url).startsWith(fake.url) ? realFetch(url, init) : Promise.reject(Error('No network in tests: ' + url)); };
 await fake.addUser({ id: me, email: 'me@example.test', password: 'x' }); await fake.addUser({ id: other, email: 'other@example.test', password: 'y' });
 await seed();
});
after(async () => { console.error = quiet; globalThis.fetch = realFetch; for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key]; Object.assign(process.env, env); await fake.close(); });

async function seed() {
 // Links that point at someone else's rows are put in behind the triggers' backs: the read has to hold on its own.
 await fake.query("SET session_replication_role=replica");
 const record = (n, user, values) => { const row = { id: id(n), user_id: user, currency: 'USD', quantity: 1, cost: 0, rate: 0, date: day, frequency: 'Once', notes: '', shared: true, revision: 1, ...values }, keys = Object.keys(row); return fake.query(`INSERT INTO finance_records(${keys.join(',')}) VALUES(${keys.map((_, index) => '$' + (index + 1)).join(',')})`, Object.values(row)); };
 await record(10, me, { name: 'My checking', kind: 'Cash', amount: 1000 });
 await record(11, me, { name: 'My loan', kind: 'Loan', amount: 400 });
 await record(12, me, { name: 'Groceries', kind: 'Living expense', amount: 12.75, account_id: id(10), custom_category_id: id(60) });
 await record(13, me, { name: 'Pay', kind: 'Salary', amount: 300 });
 await record(14, me, { name: 'Gym', kind: 'Living expense', amount: 40, frequency: 'Monthly' });
 await record(15, me, { name: 'Tea abroad', kind: 'Living expense', amount: 9.2, currency: 'EUR' });
 await record(20, other, { name: 'SECRET account', kind: 'Cash', amount: 777777 });
 await record(21, other, { name: 'SECRET spend', kind: 'Other expense', amount: 666666 });
 await record(16, me, { name: 'Points away', kind: 'Other expense', amount: 5, account_id: id(20), mortgage_payment_id: id(70), history_event_id: id(71) });
 await fake.query('INSERT INTO transaction_categories(id,user_id,name,direction) VALUES($1,$2,$3,$4),($5,$6,$7,$8)', [id(60), me, 'Food', 'expense', id(61), other, 'SECRET category', 'expense']);
 await fake.query("INSERT INTO payment_occurrences(id,user_id,record_id,due_on,status,transaction_id) VALUES($1,$2,$3,$4,'paid',$5)", [id(65), me, id(14), day, id(21)]);
 await fake.query("INSERT INTO investment_history(id,user_id,record_id,event_type,occurred_on,amount,notes) VALUES($1,$2,$3,'withdrawal',$4,555555,'SECRET event')", [id(71), other, id(20), day]);
 await fake.query("INSERT INTO budget_amounts(user_id,category_key,month,amount,currency,applies_forward) VALUES($1,'Living expense',$2,100,'USD',true),($3,'Living expense',$2,888888,'USD',true)", [me, day, other]);
 await fake.query("INSERT INTO user_preferences(user_id,currencies,language) VALUES($1,'{USD,EUR}','en')", [me]);
 await fake.query("SET session_replication_role=origin");
}

const form = fields => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
const json = body => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const post = async (file, init) => { const response = await route(file).POST(new Request(`${origin}/${file}`, init)); return { status: response.status, headers: response.headers, body: await response.json().catch(() => null) }; };
const register = async (redirect_uris = [callback], client_name = 'Claude') => (await post('api/mcp/register', json({ redirect_uris, client_name }))).body.client_id;
const verifier = 'v'.repeat(50), codeChallenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const authorize = async values => { const params = new URLSearchParams({ response_type: 'code', redirect_uri: callback, code_challenge: codeChallenge, code_challenge_method: 'S256', state: 's1', scope: 'finance:read', resource: origin + '/mcp', ...values }); const response = await route('api/mcp/authorize').GET(new Request(`${origin}/api/mcp/authorize?${params}`)); return response.headers.get('location'); };
/** The routes read the session from cookies; a real password sign-in puts it there. */
async function signIn(email = 'me@example.test', password = 'x') { await fake.query('DELETE FROM rate_limits'); const answer = await (await realFetch(fake.url + '/auth/v1/token?grant_type=password', json({ email, password }))).json(); jar.set('hf_access', answer.access_token); }
const connect = body => post('api/mcp/connect', json(body));
async function connected(email, password) {
 const client_id = await register(); await signIn(email, password); await authorize({ client_id });
 const { body: { shown } } = await connect({ action: 'preview' }), { body: { redirect } } = await connect({ action: 'confirm', shown });
 const code = new URL(redirect).searchParams.get('code'), trade = { grant_type: 'authorization_code', client_id, redirect_uri: callback, code, code_verifier: verifier, resource: origin + '/mcp' };
 const { body: tokens } = await post('api/mcp/token', form(trade));
 return { client_id, trade, tokens };
}
async function call(token, method, params = {}, headers = {}) {
 const response = await route('mcp').POST(new Request(origin + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18', ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }));
 const text = await response.text(); return { status: response.status, headers: response.headers, body: text ? JSON.parse(text.startsWith('event:') ? text.match(/^data: (.*)$/m)[1] : text) : null };
}
const tool = async (token, name, args = {}) => { const { body } = await call(token, 'tools/call', { name, arguments: args }), text = body.result?.content[0].text; return body.result?.isError ? { error: text } : body.error ? { error: body.error.message } : JSON.parse(text); };

test('the metadata an app needs names this address, and a request without a token is told where to look', async () => {
 const resource = await (await route('api/mcp/resource-metadata').GET()).json(), server = await (await route('api/mcp/server-metadata').GET()).json();
 assert.equal(resource.resource, origin + '/mcp'); assert.deepEqual(resource.authorization_servers, [server.issuer]); assert.deepEqual(server.code_challenge_methods_supported, ['S256']);
 for (const [token, error] of [[null, false], ['hfa_' + 'a'.repeat(43), true], ['junk', true]]) {
  const { status, headers } = await call(token, 'tools/list'); assert.equal(status, 401);
  assert.match(headers.get('www-authenticate'), /resource_metadata="https:\/\/hoggish\.test\/\.well-known\/oauth-protected-resource\/mcp"/); assert.equal(/invalid_token/.test(headers.get('www-authenticate')), error);
 }
 const config = fs.readFileSync('next.config.ts', 'utf8'); assert.match(config, /oauth-protected-resource/); assert.match(config, /oauth-authorization-server/);
});

test('only Claude, ChatGPT and apps on the person’s own computer can receive a code', async () => {
 const { allowedRedirect, redirectMatches } = load('lib/mcp/oauth.ts');
 for (const uri of [callback, 'https://claude.com/api/mcp/auth_callback', 'https://chatgpt.com/connector_platform_oauth_redirect', 'https://chatgpt.com/connector/oauth/abc-1', 'http://localhost:4000/callback', 'http://127.0.0.1/cb']) assert.ok(allowedRedirect(uri), uri);
 for (const uri of ['https://evil.test/cb', callback + '/x', callback + '?a=1', 'https://claude.ai.evil.test/api/mcp/auth_callback', 'http://localhost.evil.test/cb', 'http://a@localhost/cb', 'https://localhost/cb', 'javascript:alert(1)', 'http://localhost/cb#x', 'https://chatgpt.com/connector/oauth/../../x']) assert.ok(!allowedRedirect(uri), uri);
 assert.ok(redirectMatches(['http://localhost:1/cb'], 'http://localhost:2/cb')); assert.ok(!redirectMatches(['http://localhost:1/cb'], 'http://localhost:2/other')); assert.ok(!redirectMatches(['http://localhost:1/cb'], callback));
 assert.deepEqual((await post('api/mcp/register', json({ redirect_uris: ['https://evil.test/cb'] }))).body, { error: 'invalid_redirect_uri' });
 assert.equal((await post('api/mcp/register', { method: 'POST', body: '{' })).body.error, 'invalid_client_metadata');
});

test('an unknown or altered app sends nobody anywhere; a bad request of a known one is answered to it', async () => {
 const client_id = await register();
 for (const values of [{ client_id: 'x.y' }, { client_id: client_id.slice(0, -2) + 'zz' }, { client_id, redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect' }]) { assert.equal(await authorize(values), origin + '/connect/app'); assert.ok(!jar.has('hf_mcp_connect')); }
 for (const [values, error] of [[{ code_challenge_method: 'plain' }, 'invalid_request'], [{ response_type: 'token' }, 'unsupported_response_type'], [{ resource: 'https://elsewhere.test/mcp' }, 'invalid_target'], [{ scope: 'finance:write' }, 'invalid_scope']]) { const url = new URL(await authorize({ client_id, ...values })); assert.equal(url.origin, 'https://claude.ai'); assert.equal(url.searchParams.get('error'), error); assert.equal(url.searchParams.get('state'), 's1'); assert.equal(url.searchParams.get('iss'), origin); }
});

test('nothing is connected until a signed-in person allows exactly what they were shown', async () => {
 jar = new Map(); const client_id = await register([callback], 'Cla\u202eude\n<b>');
 assert.equal((await connect({ action: 'preview' })).body.state, 'expired');
 await authorize({ client_id });
 const before = (await fake.query('SELECT count(*)::int AS n FROM mcp_connections')).rows[0].n;
 assert.deepEqual((await connect({ action: 'preview' })).body, { state: 'sign_in', app: 'Cla ude <b>', host: 'claude.ai' });
 assert.equal((await connect({ action: 'confirm', shown: 'x' })).body.state, 'sign_in');
 await signIn(); const first = (await connect({ action: 'preview' })).body; assert.equal(first.account, 'me@example.test');
 const auth = await (await load('app/api/auth/route.ts').GET()).json(); assert.equal(auth.next, '/connect/app');
 // Someone else signs in, or another request arrives, after the page was drawn: shown again instead of allowed.
 await signIn('other@example.test', 'y'); assert.equal((await connect({ action: 'confirm', shown: first.shown })).body.state, 'confirm');
 await signIn(); await authorize({ client_id, state: 's2' }); assert.equal((await connect({ action: 'confirm', shown: first.shown })).body.state, 'confirm');
 assert.equal((await post('api/mcp/connect', { ...json({ action: 'confirm', shown: first.shown }), headers: { 'content-type': 'application/json', origin: 'https://evil.test' } })).status, 403);
 const cancelled = new URL((await connect({ action: 'cancel' })).body.redirect); assert.equal(cancelled.searchParams.get('error'), 'access_denied'); assert.ok(!jar.has('hf_mcp_connect'));
 assert.equal((await fake.query('SELECT count(*)::int AS n FROM mcp_connections')).rows[0].n, before);
});

test('a code works once, only for its app, address and proof, and only for a few minutes', async () => {
 const client_id = await register(); await signIn();
 const code = async () => { await authorize({ client_id }); const { body: { shown } } = await connect({ action: 'preview' }); return new URL((await connect({ action: 'confirm', shown })).body.redirect).searchParams.get('code'); };
 const one = await code(), trade = { grant_type: 'authorization_code', client_id, redirect_uri: callback, code: one, code_verifier: verifier };
 for (const wrong of [{ code_verifier: 'w'.repeat(50) }, { client_id: await register([callback], 'Other') }, { redirect_uri: 'http://localhost/cb' }, { code: 'hfc_' + 'a'.repeat(43) }]) assert.deepEqual((await post('api/mcp/token', form({ ...trade, ...wrong }))).body, { error: 'invalid_grant' });
 assert.equal((await post('api/mcp/token', form({ ...trade, resource: 'https://elsewhere.test' }))).body.error, 'invalid_target');
 const { body: tokens } = await post('api/mcp/token', form(trade)); assert.equal(tokens.token_type, 'Bearer'); assert.equal((await call(tokens.access_token, 'tools/list')).status, 200);
 assert.equal((await post('api/mcp/token', form(trade))).body.error, 'invalid_grant'); assert.equal((await call(tokens.access_token, 'tools/list')).status, 401, 'a replayed code ends the connection it made');
 const late = await code(); await fake.query("UPDATE mcp_connections SET code_expires_at=now()-interval '1 second' WHERE code_used_at IS NULL");
 assert.equal((await post('api/mcp/token', form({ ...trade, code: late }))).body.error, 'invalid_grant');
 const connections = async () => (await fake.query('SELECT count(*)::int AS n FROM mcp_connections WHERE expires_at IS NOT NULL')).rows[0].n, had = await connections();
 const both = await code(), raced = await Promise.all([1, 2].map(() => post('api/mcp/token', form({ ...trade, code: both })))); assert.ok(raced.filter(item => item.body.access_token).length <= 1); assert.ok(await connections() <= had + 1);
 const stored = JSON.stringify([(await fake.query('SELECT * FROM mcp_connections')).rows, (await fake.query('SELECT * FROM mcp_tokens')).rows]); for (const secret of [both, tokens.access_token, tokens.refresh_token]) assert.ok(!stored.includes(secret));
});

test('renewals never undo each other; a token shown again long after it was replaced ends the connection', async () => {
 const works = async tokens => (await call(tokens.access_token, 'tools/list')).status, start = async () => { const made = await connected(); return { ...made, renew: async refresh_token => (await post('api/mcp/token', form({ grant_type: 'refresh_token', client_id: made.client_id, refresh_token }))).body }; };
 const { tokens, renew } = await start(), many = await Promise.all([1, 2, 3, 4].map(() => renew(tokens.refresh_token)));
 for (const given of [tokens, ...many]) assert.equal(await works(given), 200, 'every renewal at once works, and so does a call under way');
 // The app kept the first answer of four: both that one and another go on renewing, much later too.
 const age = () => fake.query("UPDATE mcp_tokens SET replaced_at=replaced_at-interval '10 minutes'"); await age();
 const first = await renew(many[0].refresh_token), third = await renew(many[2].refresh_token); assert.equal(await works(first), 200); assert.equal(await works(third), 200);
 await age(); assert.equal((await renew(tokens.refresh_token)).error, 'invalid_grant'); for (const given of [first, third]) assert.equal(await works(given), 401, 'the replaced token was stolen or replayed');
 const second = await start(), stranger = await register([callback], 'Other'); assert.equal((await post('api/mcp/token', form({ grant_type: 'refresh_token', client_id: stranger, refresh_token: second.tokens.refresh_token }))).body.error, 'invalid_grant'); assert.equal((await second.renew(second.tokens.access_token)).error, 'invalid_grant');
 assert.equal((await call(second.tokens.refresh_token, 'tools/list')).status, 401, 'a refresh token reads nothing');
 await fake.query("UPDATE mcp_tokens SET expires_at=now()-interval '1 second' WHERE kind='access'"); assert.equal(await works(second.tokens), 401);
 await fake.query("UPDATE mcp_tokens SET expires_at=now()-interval '1 second'"); assert.equal((await second.renew(second.tokens.refresh_token)).error, 'invalid_grant');
});

test('approvals nobody finished never use up the limit, and a new password ends every app', async () => {
 await fake.query('DELETE FROM mcp_connections'); const { tokens } = await connected(), theirs = await connected('other@example.test', 'y');
 await fake.query("INSERT INTO mcp_connections(user_id,client_hash,client_name,redirect_uri,code_hash,code_challenge,code_expires_at) SELECT $1,repeat('a',64),'Old','http://localhost/cb',lpad(n::text,64,'0'),repeat('a',43),now()-interval '1 minute' FROM generate_series(1,30) n", [me]);
 assert.ok((await connected()).tokens.access_token);
 const { disconnectAll } = load('lib/mcp/connections.ts'), { serviceDatabase } = load('lib/service-role.ts'); await disconnectAll(serviceDatabase(), me);
 assert.equal((await call(tokens.access_token, 'tools/list')).status, 401); assert.equal((await call(theirs.tokens.access_token, 'tools/list')).status, 200);
 const source = fs.readFileSync('app/api/account-access/route.ts', 'utf8'); assert.equal(source.match(/await endApps\(/g).length, 2, 'on a reset and on a change');
});

test('an editor that names several addresses is registered with the ones a code may go to, and extra scopes are left out', async () => {
 const { body } = await post('api/mcp/register', json({ client_name: 'VS Code', redirect_uris: ['https://insiders.vscode.dev/redirect', 'https://vscode.dev/redirect', 'http://127.0.0.1/', 'http://127.0.0.1:33418/'] })); assert.deepEqual(body.redirect_uris, ['http://127.0.0.1/', 'http://127.0.0.1:33418/']);
 assert.equal(await authorize({ client_id: body.client_id, redirect_uri: 'http://127.0.0.1:33418/', scope: 'finance:read offline_access' }), origin + '/connect/app'); assert.ok(jar.has('hf_mcp_connect')); jar.delete('hf_mcp_connect');
 await authorize({ client_id: body.client_id, redirect_uri: 'https://vscode.dev/redirect' }); assert.ok(!jar.has('hf_mcp_connect'));
});

test('every tool answers with the owner’s figures, says it only reads, and never shows another person’s rows', async () => {
 const { tokens: { access_token: token } } = await connected(), { body } = await call(token, 'tools/list');
 assert.deepEqual(body.result.tools.map(item => item.name), ['get_overview', 'list_accounts', 'search_transactions', 'get_cash_flow', 'get_budget', 'get_recurring']);
 assert.ok(body.result.tools.every(item => item.annotations.readOnlyHint === true && item.annotations.destructiveHint === false));
 requests = []; const answers = {}; for (const { name } of body.result.tools) answers[name] = await tool(token, name);
 for (const [name, answer] of Object.entries(answers)) { assert.ok(!answer.error, `${name}: ${answer.error}`); assert.doesNotMatch(JSON.stringify(answer), /SECRET|777777|666666|555555|888888/, name); }
 assert.equal(answers.get_overview.net_worth, 600); assert.equal(answers.get_overview.currency, 'USD');
 // 12.75 + 5 + €9.20 at 0.92 = 27.75, a whole amount as the app shows it.
 assert.equal(answers.get_overview.this_month_so_far.spending, 28); assert.equal(answers.get_cash_flow.spending, 28); assert.equal(answers.search_transactions.spending, 28); assert.equal(answers.get_cash_flow.income, 300);
 assert.deepEqual(answers.list_accounts.debts.map(row => [row.name, row.balance]), [['My loan', 400]]);
 const tea = answers.search_transactions.transactions.find(row => row.name === 'Tea abroad'); assert.deepEqual([tea.amount, tea.currency], [9.2, 'EUR'], 'as it was entered');
 assert.equal(answers.get_budget.spending.find(row => row.category === 'Living expense').planned, 100);
 assert.ok(answers.get_recurring.items.some(row => row.name === 'Gym'));
 // Nothing but GET reached the owner's tables. The rate counter, the kept prices and the connection's last use are the server's own.
 assert.deepEqual([...new Set(requests.filter(item => item.method !== 'GET').map(item => new URL(item.url).pathname))].filter(path => !['/rest/v1/rpc/hit_rate_limit', '/rest/v1/market_quotes', '/rest/v1/mcp_connections'].includes(path)), []);
 const tables = load('lib/owner-reader.ts').readableTables; for (const { url } of requests) { const at = new URL(url), table = at.pathname.split('/').at(-1); if (tables.has(table)) assert.ok(at.searchParams.getAll('user_id').includes('eq.' + me), url); }
 assert.match(JSON.stringify(await tool((await connected('other@example.test', 'y')).tokens.access_token, 'list_accounts')), /SECRET account/, 'the other person reads their own');
});

test('whole amounts round as the app shows them', () => {
 const { whole } = load('lib/mcp/data.ts'); assert.deepEqual([4.5, -4.5, -0.2, 0, null, NaN].map(whole), [5, -5, 0, 0, null, null]); assert.ok(Object.is(whole(-0.2), 0));
});

test('questions narrow the transactions, and wrong ones are said back plainly', async () => {
 const { tokens: { access_token: token } } = await connected(), ask = args => tool(token, 'search_transactions', args);
 assert.deepEqual((await ask({ category: 'food' })).transactions.map(row => row.name), ['Groceries']); assert.deepEqual((await ask({ search: 'pay' })).transactions.map(row => row.name), ['Pay']);
 const page = await ask({ direction: 'expense', limit: 1 }); assert.equal(page.returned, 1); assert.equal(page.next_offset, 1); assert.equal(page.matching, 3);
 assert.equal((await ask({ direction: 'expense', limit: 1, offset: 50 })).returned, 0);
 assert.match((await ask({ category: 'SECRET category' })).error, /No category/); assert.match((await ask({ from: '2001-01-01' })).error, /24 months/); assert.match((await ask({ currency: 'XQQ' })).error, /currency/);
 for (const args of [{ from: 'yesterday' }, { limit: 5000 }, { user_id: other }]) assert.ok((await ask(args)).error, JSON.stringify(args));
 assert.match((await tool(token, 'get_cash_flow', { from: '2001-01' })).error, /24 months/); assert.equal((await tool(token, 'get_overview', { currency: 'EUR' })).net_worth, 552);
});

test('a currency the person never shows still converts at each day’s rate, and a missing rate is unknown, never too low', async () => {
 const { tokens: { access_token: token } } = await connected();
 const shown = await tool(token, 'get_overview', { currency: 'uzs' }); assert.equal(shown.currency, 'UZS'); assert.equal(shown.this_month_so_far.transactions_without_a_rate, 0); assert.ok(shown.this_month_so_far.income > 1000000 && shown.this_month_so_far.spending > 10000);
 for (const name of ['get_cash_flow', 'search_transactions']) { const answer = await tool(token, name, { currency: 'UZS' }); assert.equal(answer.income, shown.this_month_so_far.income, name); assert.equal(answer.spending, shown.this_month_so_far.spending, name); }
 assert.ok((await tool(token, 'get_budget', { currency: 'UZS' })).spending.every(row => row.actual !== null));
 await fake.query("INSERT INTO finance_records(id,user_id,name,kind,currency,amount,date) VALUES($1,$2,'Far away','Living expense','XPF',5000,$3)", [id(80), me, day]);
 try {
  const flow = await tool(token, 'get_cash_flow'), view = await tool(token, 'get_overview'), list = await tool(token, 'search_transactions');
  for (const answer of [flow, view.this_month_so_far, flow.months.at(-1), list]) { assert.equal(answer.income, null); assert.equal(answer.spending, null); assert.equal(answer.transactions_without_a_rate, 1); }
  assert.equal(flow.savings, null); assert.equal(flow.savings_rate_percent, null); assert.equal(flow.categories_and_payees_are_partial, true); assert.equal(flow.months[0].spending, 0, 'a month without one keeps its figures');
 } finally { await fake.query('DELETE FROM finance_records WHERE id=$1', [id(80)]); }
});

test('a category is found in its own direction, and a built-in one with nothing in it is empty, not unknown', async () => {
 const { tokens: { access_token: token } } = await connected(), ask = args => tool(token, 'search_transactions', args);
 await fake.query("INSERT INTO transaction_categories(id,user_id,name,direction) VALUES($1,$3,'Gifts','income'),($2,$3,'Gifts','expense')", [id(62), id(63), me]);
 await fake.query("INSERT INTO finance_records(id,user_id,name,kind,currency,amount,date,custom_category_id) VALUES($1,$3,'Got','Other income','USD',20,$4,$5),($2,$3,'Gave','Other expense','USD',50,$4,$6)", [id(81), id(82), me, day, id(62), id(63)]);
 try {
  assert.deepEqual((await ask({ category: 'gifts', direction: 'expense' })).transactions.map(row => row.name), ['Gave']); assert.deepEqual((await ask({ category: 'Gifts', direction: 'income' })).transactions.map(row => row.name), ['Got']);
  assert.equal((await ask({ category: 'Gifts' })).matching, 2); assert.equal((await ask({ category: 'charity' })).matching, 0); assert.match((await ask({ category: 'Charity', direction: 'income' })).error, /No income category/);
 } finally { await fake.query('DELETE FROM finance_records WHERE id=ANY($1)', [[id(81), id(82)]]); await fake.query('DELETE FROM transaction_categories WHERE id=ANY($1)', [[id(62), id(63)]]); }
});

test('one request is one message, nothing stays open, and the limit counts every call', async () => {
 const { tokens: { access_token: token } } = await connected(), send = (body, headers = {}) => route('mcp').POST(new Request(origin + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token, ...headers }, body }));
 const one = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_overview', arguments: {} } };
 for (const body of [JSON.stringify([one, one]), ' \n[]']) { requests = []; const response = await send(body); assert.equal(response.status, 400); assert.equal((await response.json()).error.code, -32600); assert.ok(!requests.some(({ url }) => url.includes('finance_records')), 'a batch reads nothing'); }
 assert.equal((await send(JSON.stringify({ ...one, pad: 'x'.repeat(70000) }))).status, 413);
 const listen = await send(JSON.stringify({ jsonrpc: '2.0', id: 's', method: 'subscriptions/listen', params: { notifications: { toolsListChanged: true }, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'x', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } } }), { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'subscriptions/listen' });
 let timer; const ended = await Promise.race([listen.text().then(() => true), new Promise(resolve => { timer = setTimeout(() => resolve(false), 3000); })]); clearTimeout(timer); assert.ok(ended, 'the stream ends at once');
 await fake.query('DELETE FROM rate_limits'); const { limits } = load('lib/rate-limit.ts'), statuses = [];
 for (let n = 0; n <= limits.mcp[0].max; n++) statuses.push((await call(token, 'tools/list')).status);
 assert.deepEqual([statuses.at(-2), statuses.at(-1)], [200, 429]); await fake.query('DELETE FROM rate_limits');
});

test('tokens nobody holds are counted by address and then told to wait; a real, an expired or a misshapen token never is', async () => {
 const { tokens: { access_token: token } } = await connected(), { tokens: { access_token: old } } = await connected();
 const hash = value => crypto.createHash('sha256').update(value).digest('hex');
 assert.equal((await fake.query("UPDATE mcp_tokens SET expires_at=now()-interval '1 minute' WHERE token_hash=$1 RETURNING kind", [hash(old)])).rows.length, 1, 'the second token has run out');
 const { limits } = load('lib/rate-limit.ts'), max = limits.mcpAuth[0].max, here = { 'x-real-ip': '203.0.113.9' }, elsewhere = { 'x-real-ip': '203.0.113.10' };
 const unknown = () => 'hfa_' + crypto.randomBytes(32).toString('base64url'), status = async (bearer, from) => (await call(bearer, 'tools/list', {}, from)).status;
 // The limit counts in whole minutes: keep the run inside one.
 const left = 60000 - Date.now() % 60000; if (left < 8000) await new Promise(resolve => setTimeout(resolve, left + 50));
 await fake.query('DELETE FROM rate_limits');
 // A token of the wrong shape is refused without asking the database, and a run of them counts nothing.
 requests = []; for (let n = 0; n < max + 5; n++) assert.equal(await status('hfa_short', here), 401); assert.deepEqual(requests, []);
 // Neither does a token that ran out: it is told to renew, however often it comes.
 for (let n = 0; n < max + 5; n++) assert.equal(await status(old, here), 401);
 assert.equal((await fake.query("SELECT count(*)::int AS n FROM rate_limits WHERE bucket LIKE 'mcpAuth:%'")).rows[0].n, 0);
 const statuses = []; for (let n = 0; n <= max; n++) statuses.push(await status(unknown(), here));
 assert.deepEqual([statuses.filter(code => code === 401).length, statuses.at(-1)], [max, 429], 'the first unknown token over the limit is told to wait');
 assert.equal(await status(unknown(), here), 429);
 // The address is not shut: a real token still reads, an expired one is still told to renew, no token still asks where to sign in.
 assert.equal(await status(token, here), 200); const renew = await call(old, 'tools/list', {}, here); assert.equal(renew.status, 401); assert.match(renew.headers.get('www-authenticate'), /invalid_token/);
 assert.equal(await status(null, here), 401);
 assert.equal(await status(unknown(), elsewhere), 401); assert.equal(await status(token, elsewhere), 200);
 await fake.query('DELETE FROM rate_limits');
});

test('prices are looked up only where holdings are valued, and an impossible month is said back', async () => {
 const { tokens: { access_token: token } } = await connected(), outside = () => requests.filter(({ url }) => !url.startsWith(fake.url));
 await fake.query("INSERT INTO finance_records(id,user_id,name,kind,currency,amount,quantity,date) VALUES($1,$2,'BTC','Crypto','USD',0,1,$3)", [id(83), me, day]);
 try {
  for (const name of ['search_transactions', 'get_cash_flow', 'get_budget', 'get_recurring']) { requests = []; assert.ok(!(await tool(token, name)).error, name); assert.deepEqual(outside(), [], name); }
  requests = []; await tool(token, 'list_accounts'); assert.ok(outside().length > 0, 'a holding with no kept price is looked up');
 } finally { await fake.query('DELETE FROM investment_history WHERE record_id=$1', [id(83)]); await fake.query('DELETE FROM finance_records WHERE id=$1', [id(83)]); await fake.query('DELETE FROM market_quotes'); }
 for (const [name, args] of [['get_budget', { month: '0000-01' }], ['get_cash_flow', { from: '0001-01' }], ['search_transactions', { from: '0001-01-01', to: '0001-02-01' }]]) { requests = []; const { body } = await call(token, 'tools/call', { name, arguments: args }); assert.ok(body.error || /invalid/i.test(body.result.content[0].text), name); assert.ok(!requests.some(({ url }) => url.includes('finance_records')), name); }
});

test('the reader refuses writes, functions, other tables and any way around the owner', async () => {
 const { ownerPath, readAsOwner, embeddedTables } = load('lib/owner-reader.ts'), path = (value, method) => () => ownerPath(value, method, me);
 for (const method of ['POST', 'PATCH', 'DELETE', 'PUT', 'HEAD']) assert.throws(path('/rest/v1/finance_records', method));
 for (const value of ['/rest/v1/rpc/planning_action', '/rest/v1/mcp_connections', '/rest/v1/mcp_tokens', '/rest/v1/telegram_subscriptions', '/rest/v1/household_members', '/auth/v1/user', '/rest/v1/finance_records/../mcp_connections', '/rest/v1/finance_records#', '/rest/v1/finance_records%3Fx', 'https://evil.test/rest/v1/finance_records',
  '/rest/v1/finance_records?select=*,x:telegram_subscriptions(*)', '/rest/v1/finance_records?select=*,account_activity(*,household_members(*))', '/rest/v1/finance_records?select=*)(', '/rest/v1/finance_records?select=id,(x)']) assert.throws(path(value), value);
 assert.throws(() => ownerPath('/rest/v1/finance_records', 'GET', 'x,y')); assert.throws(() => readAsOwner('nobody', async () => 1));
 assert.equal(ownerPath('/rest/v1/finance_records?select=*,a:mortgage_payments!mortgage_payment_id(mortgage_id)', 'GET', me), `/rest/v1/finance_records?select=*,a:mortgage_payments!mortgage_payment_id(mortgage_id)&user_id=eq.${me}&a.user_id=eq.${me}`);
 assert.deepEqual(embeddedTables('id,a:t!x(b,c:u(d)),e(f)').map(item => item.path), ['a', 'a.c', 'e']);
 // The embedded rows a link points away to are left empty, as row level security leaves them.
 const { supa, session } = load('lib/supabase.ts');
 await readAsOwner(me, async () => {
  assert.equal((await session()).user.id, me);
  const [row] = await (await supa(`/rest/v1/payment_occurrences?select=id,transaction:finance_records!transaction_id(amount)&id=eq.${id(65)}`)).json(); assert.equal(row.transaction, null);
  assert.deepEqual(await (await supa(`/rest/v1/finance_records?select=id&user_id=eq.${other}`)).json(), []); assert.deepEqual(await (await supa(`/rest/v1/finance_records?select=id&or=(user_id.eq.${other},id.eq.${id(20)})`)).json(), []);
  await assert.rejects(supa('/rest/v1/rpc/planning_action', { method: 'POST', body: '{}' }, 'token'));
 });
 // The routes themselves cannot save while an app is being answered.
 const planning = load('app/api/planning/route.ts'), saved = await readAsOwner(me, () => planning.POST(new Request(origin + '/api/planning', json({ action: 'category', data: { id: id(90), name: 'Written', direction: 'expense' } })))); assert.ok(saved.status >= 400);
 assert.equal((await fake.query("SELECT count(*)::int AS n FROM transaction_categories WHERE name='Written'")).rows[0].n, 0);
});

test('Settings lists a person’s own connections and ends them; an app can sign itself out', async () => {
 await fake.query('DELETE FROM mcp_connections'); const mine = await connected(), theirs = await connected('other@example.test', 'y'); await signIn();
 const api = route('api/mcp/connections'), list = await (await api.GET()).json(); assert.equal(list.address, origin + '/mcp'); assert.deepEqual(list.connections.map(row => [row.name, row.host]), [['Claude', 'claude.ai']]);
 const drop = (target, headers = {}) => api.DELETE(new Request(origin + '/api/mcp/connections', { method: 'DELETE', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ id: target }) }));
 const foreign = (await fake.query('SELECT id FROM mcp_connections WHERE user_id=$1', [other])).rows[0].id; await drop(foreign); assert.equal((await call(theirs.tokens.access_token, 'tools/list')).status, 200, 'not theirs to end');
 assert.equal((await drop(list.connections[0].id, { origin: 'https://evil.test' })).status, 403);
 assert.deepEqual((await (await drop(list.connections[0].id)).json()).connections, []); assert.equal((await call(mine.tokens.access_token, 'tools/list')).status, 401);
 await post('api/mcp/revoke', form({ client_id: theirs.client_id, token: theirs.tokens.refresh_token })); assert.equal((await call(theirs.tokens.access_token, 'tools/list')).status, 401);
 jar = new Map(); assert.equal((await api.GET()).status, 401);
});

// MCP_CLIENT_SECRET: app ids get a key of their own once the owner sets one; until then, and for every id made before, the server's key.
const signedWith = (key, payload, version) => crypto.createHmac('sha256', key).update(`mcp-client:${version}:${payload}`).digest('base64url');
const appSecret = () => crypto.randomBytes(36).toString('base64'), payloadOf = client_id => client_id.split('.')[0];
/** Whether the server knows the app: an unknown one is sent to the page with nothing waiting, and gets no tokens. */
const known = async client_id => { jar.delete('hf_mcp_connect'); await authorize({ client_id }); const waits = jar.has('hf_mcp_connect'); jar.delete('hf_mcp_connect'); return waits && (await post('api/mcp/token', form({ client_id, grant_type: 'x' }))).body.error === 'unsupported_grant_type'; };
const withSecret = async (value, work) => { const had = process.env.MCP_CLIENT_SECRET; if (value === undefined) delete process.env.MCP_CLIENT_SECRET; else process.env.MCP_CLIENT_SECRET = value; try { return await work(); } finally { if (had === undefined) delete process.env.MCP_CLIENT_SECRET; else process.env.MCP_CLIENT_SECRET = had; } };

test('without MCP_CLIENT_SECRET an app id is exactly what it always was, signed with the server’s key', async () => {
 await fake.query('DELETE FROM rate_limits');
 await withSecret(undefined, async () => {
  const client_id = await register(), payload = Buffer.from(JSON.stringify({ n: 'Claude', r: [callback] })).toString('base64url');
  assert.equal(client_id, `${payload}.${signedWith(fake.serviceKey, payload, 'v1')}`);
  assert.ok(await known(client_id));
  // An id marked v2 has no key to be checked with, whoever signed it.
  for (const key of [fake.serviceKey, appSecret()]) assert.ok(!await known(`${payload}.v2.${signedWith(key, payload, 'v2')}`));
  const { registerClient, readClient } = load('lib/mcp/oauth.ts'), body = { redirect_uris: [callback], client_name: 'Claude' };
  assert.equal(registerClient(body, fake.serviceKey).client_id, client_id); assert.equal(registerClient(body, { current: null, legacy: fake.serviceKey }).client_id, client_id);
  assert.deepEqual(readClient(client_id, fake.serviceKey), { name: 'Claude', redirects: [callback] });
 });
});

test('with MCP_CLIENT_SECRET new app ids are signed with it, earlier ids still open, and any other key is refused', async () => {
 await fake.query('DELETE FROM rate_limits');
 const earlier = await withSecret(undefined, () => register()), payload = payloadOf(earlier), secret = appSecret(), wrong = appSecret();
 await withSecret(secret, async () => {
  const fresh = await register();
  assert.equal(fresh, `${payload}.v2.${signedWith(secret, payload, 'v2')}`); assert.notEqual(fresh, earlier);
  assert.ok(await known(fresh)); assert.ok(await known(earlier), 'an app registered before the secret stays known');
  const refused = [
   `${payload}.v2.${signedWith(wrong, payload, 'v2')}`, `${payload}.${signedWith(wrong, payload, 'v1')}`,
   // Each form answers to its own key only: the server's key makes no new id, and the new secret no old one.
   `${payload}.v2.${signedWith(fake.serviceKey, payload, 'v2')}`, `${payload}.v2.${signedWith(fake.serviceKey, payload, 'v1')}`, `${payload}.${signedWith(secret, payload, 'v1')}`, `${payload}.${signedWith(secret, payload, 'v2')}`,
   `${payload}.v1.${signedWith(fake.serviceKey, payload, 'v1')}`, `${payload}.v3.${signedWith(secret, payload, 'v2')}`, `${fresh}.x`, `${payload}.v2.`, `${payload}.v2`, fresh.slice(0, -2) + (fresh.endsWith('zz') ? 'yy' : 'zz'),
   // Another app's details under a real signature.
   `${Buffer.from(JSON.stringify({ n: 'Claude', r: ['http://localhost/cb'] })).toString('base64url')}.v2.${fresh.split('.')[2]}`,
  ];
  for (const client_id of refused) assert.ok(!await known(client_id), client_id.slice(payload.length));
  assert.equal((await post('api/mcp/revoke', form({ client_id: refused[0], token: 'x' }))).status, 401);
 });
 // Another secret in its place: ids made with the first stop, the earliest ones go on.
 await withSecret(wrong, async () => { assert.ok(!await known(`${payload}.v2.${signedWith(secret, payload, 'v2')}`)); assert.ok(await known(earlier)); });
});

test('a MCP_CLIENT_SECRET too short to be a secret counts as unset, is reported once and stops nothing', async () => {
 await fake.query('DELETE FROM rate_limits');
 const earlier = await withSecret(undefined, () => register()), payload = payloadOf(earlier), lines = [], silent = console.error; console.error = line => lines.push(String(line));
 try {
  for (const short of ['x'.repeat(31), ' ' + 'x'.repeat(31) + ' ', ' ']) await withSecret(short, async () => {
   assert.equal(await register(), earlier); assert.ok(await known(earlier));
   assert.ok(!await known(`${payload}.v2.${signedWith(short, payload, 'v2')}`)); assert.ok(!await known(`${payload}.v2.${signedWith(short.trim(), payload, 'v2')}`));
  });
  await withSecret('', async () => assert.equal(await register(), earlier));
  await new Promise(done => setTimeout(done, 50));
 } finally { console.error = silent; }
 const reports = lines.filter(line => line.includes('MCP_CLIENT_SECRET'));
 assert.equal(reports.length, 1, 'one report, however many requests'); assert.ok(!reports[0].includes('x'.repeat(31)), 'the value itself is never written');
 // Exactly 32 characters is a secret.
 await withSecret('y'.repeat(32), async () => assert.equal(await register(), `${payload}.v2.${signedWith('y'.repeat(32), payload, 'v2')}`));
});

test('an app connected before MCP_CLIENT_SECRET was added goes on reading, renewing, connecting again and signing out', async () => {
 await fake.query('DELETE FROM mcp_connections');
 const made = await withSecret(undefined, () => connected()), { client_id } = made; assert.ok(!client_id.includes('.v2.'));
 await withSecret(appSecret(), async () => {
  assert.equal((await call(made.tokens.access_token, 'tools/list')).status, 200, 'its access token still reads');
  const { body: renewed } = await post('api/mcp/token', form({ grant_type: 'refresh_token', client_id, refresh_token: made.tokens.refresh_token })); assert.equal(renewed.token_type, 'Bearer');
  assert.equal((await call(renewed.access_token, 'tools/list')).status, 200); assert.equal((await tool(renewed.access_token, 'get_overview')).error, undefined);
  // The same id asks the person again (say, from another device) and trades its code.
  await signIn(); await authorize({ client_id }); const { body: { shown, app } } = await connect({ action: 'preview' }); assert.equal(app, 'Claude');
  const code = new URL((await connect({ action: 'confirm', shown })).body.redirect).searchParams.get('code');
  const { body: again } = await post('api/mcp/token', form({ ...made.trade, code })); assert.equal((await call(again.access_token, 'tools/list')).status, 200);
  // An app registered now cannot renew or end the earlier app's connection, and has the whole flow of its own.
  const fresh = await connected(); assert.ok(fresh.client_id.includes('.v2.')); assert.equal((await call(fresh.tokens.access_token, 'tools/list')).status, 200);
  assert.equal((await post('api/mcp/token', form({ grant_type: 'refresh_token', client_id: fresh.client_id, refresh_token: renewed.refresh_token }))).body.error, 'invalid_grant');
  await post('api/mcp/revoke', form({ client_id: fresh.client_id, token: renewed.refresh_token })); assert.equal((await call(renewed.access_token, 'tools/list')).status, 200);
  assert.equal((await post('api/mcp/revoke', form({ client_id, token: renewed.refresh_token }))).status, 200); assert.equal((await call(renewed.access_token, 'tools/list')).status, 401);
  assert.equal((await call(fresh.tokens.access_token, 'tools/list')).status, 200);
 });
});

test('a page on another site is refused, and the newest protocol is spoken too', async () => {
 const { tokens: { access_token: token } } = await connected(); assert.equal((await call(token, 'tools/list', {}, { origin: 'https://evil.test' })).status, 403);
 const started = await call(token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } }); assert.equal(started.body.result.serverInfo.name, 'hoggish-finance'); assert.match(started.body.result.instructions, /Read-only/);
 assert.equal((await route('mcp').GET(new Request(origin + '/mcp', { headers: { authorization: 'Bearer ' + token, accept: 'text/event-stream' } }))).status, 405);
});

test('migration 183 is in setup.sql, is safe to re-run, and only the server reaches the table', async () => {
 const migration = fs.readFileSync('migrations/183_mcp_connections.sql', 'utf8'); assert.ok(fs.readFileSync('database/setup.sql', 'utf8').includes(migration)); assert.match(fs.readFileSync('lib/database-capabilities.ts', 'utf8'), /requiredSchemaVersion = 189/);
 assert.equal((await fake.query('SELECT finance_capabilities() AS c')).rows[0].c.schema_version, 189);
 const grants = (await fake.query("SELECT DISTINCT grantee FROM information_schema.role_table_grants WHERE table_name IN ('mcp_connections','mcp_tokens')")).rows.map(row => row.grantee); assert.ok(!grants.includes('anon') && !grants.includes('authenticated') && grants.includes('service_role'));
 await connected('other@example.test', 'y'); await fake.query('DELETE FROM auth.users WHERE id=$1', [other]).catch(() => null);
});

test('the page shows what is asked and sends the person back; Settings lists, copies and disconnects', async () => {
 const { createRenderer, hostModule, text, byText } = await import('./helpers/component-tree.mjs'), React = (await import('react')).default, sent = [], pushed = [], realWindow = globalThis.window;
 const settle = async r => { for (let i = 0; i < 4; i++) { await new Promise(resolve => setImmediate(resolve)); r.update(); } };
 globalThis.window = { location: { href: '' } };
 try {
  const answers = { preview: { state: 'confirm', app: 'Claude', host: null, account: 'me@example.test', shown: 'seen' }, confirm: { state: 'connected', redirect: 'http://localhost:1/cb?code=c' } }, r = createRenderer();
  const { default: Page } = r.load('app/connect/app/page.tsx', { 'next/link': { __esModule: true, default: 'a' }, 'next/navigation': { useRouter: () => ({ push: path => pushed.push(path) }) }, '@/components/language-provider': { LanguageProvider: ({ children }) => children, useLanguage: () => ({ t: key => key }) }, '@/components/presentation-foundation/brand': hostModule(), '@/components/presentation-foundation/loading-placeholder': hostModule(), '@/components/ui/button': { Button: 'button' }, '@/lib/api-client': { requestJson: async (url, { body }) => { sent.push(body); return answers[body.action]; } } });
  r.mount(React.createElement(Page)); await settle(r);
  assert.match(text(r.tree), /This computer/); assert.match(text(r.tree), /me@example\.test/); assert.match(text(r.tree), /It cannot change anything/);
  r.fire(r.find(byText('button', 'Allow')), 'onClick'); await settle(r);
  assert.deepEqual(sent, [{ action: 'preview' }, { action: 'confirm', shown: 'seen' }]); assert.equal(globalThis.window.location.href, 'http://localhost:1/cb?code=c'); assert.match(text(r.tree), /The app is connected/);
 } finally { if (realWindow === undefined) delete globalThis.window; else globalThis.window = realWindow; }
 const rows = [{ id: id(1), name: 'Claude', host: 'claude.ai', created_at: '2026-12-01T08:00:00Z', last_used_at: '2026-12-05T08:00:00Z' }, { id: id(2), name: 'Desk', host: null, created_at: '2026-12-02T08:00:00Z', last_used_at: null }], calls = [], copied = [], state = { data: { address: origin + '/mcp', connections: rows }, error: '' }, r = createRenderer();
 const { language, byLabel } = await import('./helpers/component-tree.mjs'), named = name => Object.fromEntries([[name, 'x-' + name.toLowerCase()]]);
 const { ConnectedAppsPanel } = r.load('components/connected-apps-panel.tsx', { '@/components/language-provider': language('en'), '@/components/presentation-foundation/confirm-dialog': named('ConfirmDialog'), '@/components/presentation-foundation/info-hint': hostModule(), '@/components/presentation-foundation/inline-error': named('InlineError'), '@/components/presentation-foundation/loading-placeholder': named('LoadingPlaceholder'), '@/components/ui/button': { Button: 'button' }, '@/components/ui/input': { Input: 'input' },
  '@/hooks/use-owner-resource': { useSessionResource: (url, enabled) => { calls.push([url, enabled]); return state; } }, '@/lib/feedback': { showNotice: message => copied.push(message), showSaved: () => copied.push('saved') }, '@/lib/api-client': { requestJson: async (url, options) => { calls.push([url, options.method, options.body.id]); if (state.fail) throw Error('Connection unavailable. Please try again.'); return { address: origin + '/mcp', connections: [rows[1]] }; } } });
 r.mount(React.createElement(ConnectedAppsPanel, { demo: false })); const dialog = () => r.find(node => node.type === 'x-confirmdialog');
 assert.equal(r.find(byLabel('Connector address')).props.value, origin + '/mcp'); assert.match(text(r.tree), /claude\.ai · Last used 5 December 2026/); assert.match(text(r.tree), /This computer · Connected 2 December 2026/);
 r.fire(r.find(byLabel('Disconnect Claude')), 'onClick'); assert.equal(dialog().props.open, true);
 state.fail = true; await dialog().props.onConfirm(); r.update(); assert.equal(dialog().props.open, true); assert.match(dialog().props.error, /unavailable/);
 state.fail = false; await dialog().props.onConfirm(); r.update(); assert.equal(dialog().props.open, false); assert.deepEqual(calls.at(-2).slice(0, 1).concat(copied), ['/api/mcp/connections', 'saved']); assert.doesNotMatch(text(r.tree), /claude\.ai/);
 // A server that is not set up reads as unavailable with a retry, and the sample workspace asks for nothing.
 state.data = { address: null, connections: [] }; r.mount(React.createElement(ConnectedAppsPanel, { demo: false })); assert.ok(r.find(node => node.type === 'x-inlineerror'));
 state.data = null; r.mount(React.createElement(ConnectedAppsPanel, { demo: true })); assert.equal(calls.at(-1)[1], false); assert.equal(r.find(byText('button', 'Copy link')).props.disabled, true);
});
