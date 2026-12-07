import test from 'node:test';
import assert from 'node:assert/strict';
import { formatNumberInput, numberInputValue, formatMoney, formatConvertedQuote, quoteFractionDigits, formatAccountOption, formatSignedMoney, formatCompactMoney, formatDate, formatDateTime, formatMonthYear, formatPercent, formatSignedPercent, formatRate } from '../lib/format.ts';
test('amount entry groups digits and round-trips supported locales',()=>{
 for(const locale of ['en-US','ru-RU','uz-UZ']) {
  const formatted=numberInputValue(9300.25,locale);
  assert.equal(formatNumberInput(formatted,locale).value,9300.25);
  assert.equal(formatNumberInput('9300',locale).text,numberInputValue(9300,locale));
 }
 assert.equal(formatNumberInput('9300.00','en-US').text,'9,300.00');
 assert.equal(formatNumberInput('9300.','en-US').text,'9,300.');
 assert.equal(formatNumberInput('','en-US').value,null);
 assert.equal(formatNumberInput('abc','en-US'),null);
 assert.equal(formatNumberInput('1.2.3','en-US'),null);
});
test('money preserves unit-price precision and uses currency formatting',()=>{
 assert.equal(formatMoney(9300,'USD','en-US'),'$9,300');
 assert.equal(formatMoney(0.00001234,'USD','en-US',true),'$0.00001234');
 assert.equal(formatMoney(NaN,'USD','en-US'),'—');
});
test('a converted unit quote reads to the minor unit, or four significant digits below one, never a calculation tail (MONEY-006)',()=>{
 const expected={
  'en-US':['€635.14','€0.0001235','¥636','\u2212$2.5'],
  'ru-RU':['635,14\u00a0€','0,0001235\u00a0€','636\u00a0¥','\u22122,5\u00a0$'],
  'uz-UZ':['635,14\u00a0€','0,0001235\u00a0€','636\u00a0JP¥','\u22122,5\u00a0US$'],
 };
 for(const [locale,[quote,small,yen,negative]] of Object.entries(expected)){
  assert.equal(formatConvertedQuote(635.13676472,'EUR',locale),quote);
  // A small crypto price keeps four significant digits instead of rounding to nothing.
  assert.equal(formatConvertedQuote(0.000123456,'EUR',locale),small);
  // A currency without minor units shows none.
  assert.equal(formatConvertedQuote(635.6,'JPY',locale),yen);
  assert.equal(formatConvertedQuote(-2.5,'USD',locale),negative);
 }
 assert.equal(formatConvertedQuote(1,'USD','en-US'),'$1');
 assert.equal(formatConvertedQuote(0.99999,'USD','en-US'),'$1');
 assert.equal(formatConvertedQuote(NaN,'USD','en-US'),'—');
 // The stored quote is untouched: an own-currency quote still keeps up to eight decimals.
 assert.equal(formatMoney(635.13676472,'EUR','en-US',true),'€635.13676472');
});
test('balances display whole amounts across languages without changing input precision',()=>{
 const expected={
  'en-US':['$9,300','$3,174','$0.00001234'],
  'ru-RU':['9\u00a0300\u00a0$','3\u00a0174\u00a0$','0,00001234\u00a0$'],
  'uz-UZ':['9\u00a0300\u00a0US$','3\u00a0174\u00a0US$','0,00001234\u00a0US$'],
 };
 for(const [locale,[whole,rounded,smallQuote]] of Object.entries(expected)){
  assert.equal(formatMoney(9300,'USD',locale),whole);
  assert.equal(formatMoney(9300,'USD',locale,true),whole);
  assert.equal(formatMoney(3173.82,'USD',locale),rounded);
  assert.equal(formatMoney(.00001234,'USD',locale,true),smallQuote);
  assert.equal(formatNumberInput(numberInputValue(3173.82,locale),locale).value,3173.82);
 }
 assert.equal(formatMoney(310894.33,'USD','en-US'),'$310,894');
 assert.equal(formatMoney(-3173.82,'USD','en-US'),'\u2212$3,174');
 // Negatives use the true minus sign everywhere, matching formatSignedMoney, in every language.
 for (const locale of ['en-US','ru-RU','uz-UZ']) assert.ok(!formatMoney(-1250,'USD',locale).includes('-') && formatMoney(-1250,'USD',locale).includes('\u2212'), locale);
 assert.equal(formatCompactMoney(-1500,'USD','en-US'),'\u2212$1.5K');
 // Allocation columns keep one decimal, so whole shares line up with fractional ones.
 assert.equal(formatPercent(2,'en-US',1,1),'2.0%');
 assert.equal(formatPercent(12.24,'en-US',1,1),'12.2%');
 assert.equal(formatPercent(2,'en-US'),'2%');
 assert.equal(formatMoney(-.2,'USD','en-US'),'$0');
 assert.equal(formatMoney(Infinity,'USD','en-US'),'—');
});
test('dates validate calendar days and handle empty values',()=>{
 assert.equal(formatDate('2026-09-16','en-US'),'16 September 2026');
 assert.equal(formatDate('2026-09-16','ru-RU'),'16 сентября 2026');
 assert.equal(formatDate('','en-US'),'—');
 assert.equal(formatDate('2026-02-30','en-US'),'—');
 assert.equal(formatDateTime('invalid','en-US'),'—');
});

test('calendar dates round-trip without timezone shifts',async()=>{
 const {parseCalendarDate,calendarIso,formatMonthYear}=await import('../lib/format.ts');
 for(const value of ['2026-09-16','2024-02-29','2026-12-31']) assert.equal(calendarIso(parseCalendarDate(value)),value);
 assert.equal(parseCalendarDate('2026-02-29'),undefined);
 assert.equal(parseCalendarDate(''),undefined);
 assert.equal(formatMonthYear('2026-09-01','en-US'),'September 2026');
});

test('matches POS translated dates and Tashkent timestamp rules',()=>{
 assert.equal(formatDate('2026-09-16','uz-UZ'),'16 sentabr 2026');
 assert.equal(formatDateTime('2026-09-15T20:30:00Z','en-US'),'16 September 2026 01:30');
 assert.equal(formatDateTime('2026-09-16 09:30:00','ru-RU'),'16 сентября 2026 09:30');
});

test('year labels do not contain numeric grouping separators', async () => {
 const { formatYear } = await import('../lib/format.ts');
 for (const locale of ['en-US','ru-RU','uz-UZ']) assert.equal(formatYear(2026, locale), '2026');
});

test('planner input display hides calculated decimal tails without changing precision', () => {
 const calculated = 13782.113487716848;
 for (const locale of ['en-US', 'ru-RU', 'uz-UZ']) {
  assert.equal(numberInputValue(calculated, locale, 0), numberInputValue(13782, locale));
  assert.equal(numberInputValue(3173.82, locale, 0), numberInputValue(3174, locale));
  assert.equal(numberInputValue(0, locale, 0), '0');
  assert.equal(formatNumberInput(numberInputValue(calculated, locale), locale).value, calculated);
  assert.equal(formatNumberInput(numberInputValue(0.00001234, locale), locale).value, 0.00001234);
  assert.equal(formatNumberInput(numberInputValue(123.45, locale), locale).value, 123.45);
 }
});
test('compact money shortens chart axis labels in every supported language',()=>{
 assert.equal(formatCompactMoney(4000000,'USD','en-US'),'$4M');
 assert.equal(formatCompactMoney(1500,'USD','en-US'),'$1.5K');
 assert.equal(formatCompactMoney(0,'USD','en-US'),'$0');
 // Day totals and rows share one signed format with a true minus sign.
 assert.equal(formatSignedMoney(-13,'USD','en-US'),'\u2212$13');
 assert.equal(formatSignedMoney(1200.4,'USD','en-US'),'+$1,200');
 assert.equal(formatSignedMoney(-0.2,'USD','en-US'),'$0');
 assert.equal(formatSignedMoney(NaN,'USD','en-US'),'—');
 for(const locale of ['ru-RU','uz-UZ'])assert.ok(formatSignedMoney(-13,'USD',locale).startsWith('\u2212')&&!formatSignedMoney(-13,'USD',locale).includes('-'));
 // Small compact labels are whole amounts, never a calculation tail such as $12.8.
 assert.equal(formatCompactMoney(12.8,'USD','en-US'),'$13');
 assert.equal(formatCompactMoney(999.4,'USD','en-US'),'$999');
 assert.equal(formatCompactMoney(2480,'USD','en-US'),'$2.5K');
 for(const locale of ['ru-RU','uz-UZ'])assert.ok(!/[.,]\d/.test(formatCompactMoney(12.8,'USD',locale)));
 assert.equal(formatCompactMoney(NaN,'USD','en-US'),'—');
 for(const locale of ['ru-RU','uz-UZ'])assert.ok(formatCompactMoney(25000000,'UZS',locale).startsWith('25'));
});
test('percentages use the locale digits, one decimal by default, and a dash for unknown values',()=>{
 assert.equal(formatPercent(12.345,'en-US'),'12.3%');
 assert.equal(formatPercent(12.345,'ru-RU'),'12,3%');
 assert.equal(formatPercent(1234.5,'uz-UZ'),'1 234,5%');
 assert.equal(formatPercent(8,'en-US',2),'8%');
 assert.equal(formatPercent(-3.14159,'en-US',2),'\u22123.14%');
 // A negative rate uses the same true minus as money (a savings rate below zero).
 assert.equal(formatPercent(-466.8,'ru-RU'),'\u2212466,8%');
 assert.equal(formatPercent(-466.8,'uz-UZ'),'\u2212466,8%');
 assert.equal(formatPercent(NaN,'en-US'),'—');
 assert.equal(formatPercent(Infinity,'en-US'),'—');
});

const formatLocales = {
  'es-ES': ['16 de septiembre de 2026', 'Septiembre de 2026'],
  'es-MX': ['16 de septiembre de 2026', 'Septiembre de 2026'],
  'pt-BR': ['16 de setembro de 2026', 'Setembro de 2026'],
  'fr-FR': ['16 septembre 2026', 'Septembre 2026'],
  'ar-AE': ['16 سبتمبر 2026', 'سبتمبر 2026'],
  'ur-PK': ['16 ستمبر 2026', 'ستمبر 2026'],
  'hi-IN': ['16 सितंबर 2026', 'सितंबर 2026'],
  'bn-BD-u-nu-latn': ['16 সেপ্টেম্বর 2026', 'সেপ্টেম্বর 2026'],
  'zh-CN': ['2026年9月16日', '2026年9月'],
  'ja-JP': ['2026年9月16日', '2026年9月'],
  'ko-KR': ['2026년 9월 16일', '2026년 9월'],
  'th-TH-u-nu-latn-ca-gregory': ['16 กันยายน 2026', 'กันยายน 2026'],
  'vi-VN': ['16 tháng 9 năm 2026', 'Tháng 9 năm 2026'],
  'de-DE': ['16. September 2026', 'September 2026'],
  'it-IT': ['16 settembre 2026', 'Settembre 2026'],
  'tr-TR': ['16 Eylül 2026', 'Eylül 2026'],
  'id-ID': ['16 September 2026', 'September 2026'],
  'ms-MY': ['16 September 2026', 'September 2026'],
  'pl-PL': ['16 września 2026', 'Wrzesień 2026'],
  'uk-UA': ['16 вересня 2026', 'Вересень 2026'],
  'nl-NL': ['16 september 2026', 'September 2026'],
  'cs-CZ': ['16. září 2026', 'Září 2026'],
  'ro-RO': ['16 septembrie 2026', 'Septembrie 2026'],
  'fa-IR-u-nu-latn': ['16 سپتامبر 2026', 'سپتامبر 2026'],
  'he-IL': ['16 בספטמבר 2026', 'ספטמבר 2026'],
  'fil-PH': ['16 Setyembre 2026', 'Setyembre 2026'],
  'sw-KE': ['16 Septemba 2026', 'Septemba 2026'],
};
test('dates read naturally in every offered language, stay on their calendar day and never depend on the timezone', () => {
  for (const [locale, [day, month]] of Object.entries(formatLocales)) {
    assert.equal(formatDate('2026-09-16', locale), day, locale);
    assert.equal(formatMonthYear('2026-09', locale), month, locale);
    assert.equal(formatDate('', locale), '—', locale);
    assert.equal(formatDate('2026-02-30', locale), '—', locale);
    // A late-evening UTC instant is already the next day in Asia/Tashkent, exactly as in English.
    assert.equal(formatDateTime('2026-09-15T20:30:00Z', locale), day + ' 01:30', locale);
  }
});
test('amounts keep whole numbers, grouping and Latin digits in every offered language', () => {
  for (const locale of Object.keys(formatLocales)) {
    const money = formatMoney(1234567.89, 'USD', locale);
    // Whole amounts only; Hindi and Bengali group in lakhs (12,34,568), which is correct for their readers.
    assert.equal(money.replace(/\D/g, ''), '1234568', locale);
    assert.ok(!/۱|١|১|१/.test(money), locale);
    assert.equal(formatNumberInput('1234', locale)?.value, 1234, locale);
  }
  assert.equal(formatNumberInput('1,5', 'fr-FR')?.value, 1.5);
  assert.equal(formatNumberInput('1.5', 'es-MX')?.value, 1.5);
});

test('short month names stay on their calendar month in EN, RU and UZ', async () => {
 const { formatMonthShort } = await import('../lib/format.ts');
 // A chart tick inside one year: the day and its month, in the language's own order, never a numeric date.
 const { formatDayMonth } = await import('../lib/format.ts');
 assert.deepEqual([formatDayMonth('2026-09-30', 'en-US'), formatDayMonth('2026-09-30', 'ru-RU'), formatDayMonth('30.09.2026', 'en-US'), formatDayMonth('', 'en-US')], ['30 September', '30 сентября', '—', '—']);
 assert.equal(formatMonthShort('2026-09', 'en-US'), 'Sep');
 assert.equal(formatMonthShort('2026-01-01', 'en-US'), 'Jan');
 assert.match(formatMonthShort('2026-09', 'ru-RU'), /^сент/);
 assert.ok(formatMonthShort('2026-12', 'uz-UZ').length > 0);
 assert.equal(formatMonthShort('bad', 'en-US'), '—');
});

test('cash account options show the whole balance so same-named accounts stay distinct',()=>{
 assert.equal(formatAccountOption({name:'QA Wallet',amount:2918.4,currency:'USD'},'en-US'),'QA Wallet · $2,918');
 assert.match(formatAccountOption({name:'QA Wallet',amount:'150000.7',currency:'UZS'},'en-US'),/^QA Wallet · UZS\s150,001$/);
 assert.match(formatAccountOption({name:'Кошелёк',amount:1200,currency:'USD'},'ru-RU'),/^Кошелёк · 1\s200\s\$$/);
 assert.match(formatAccountOption({name:'Hamyon',amount:1200,currency:'USD'},'uz-UZ'),/^Hamyon · /);
});

test('a decimal typed with the grouping key is read as a decimal, never as thousands',()=>{
 // Each keystroke passes the text it replaces, as the amount field does.
 const type=(keys,locale,start='')=>{let text=start,value=null;for(const key of keys){const next=formatNumberInput(text+key,locale,text);if(!next)continue;({text,value}=next);}return {text,value};};
 assert.deepEqual(type('49,99','en-US'),{text:'49,99',value:49.99});
 assert.deepEqual(type('84,30','en-US'),{text:'84,30',value:84.3});
 assert.deepEqual(type('1,000','en-US'),{text:'1,000',value:1000});
 assert.deepEqual(type('1234,5','en-US'),{text:'1,234.5',value:1234.5});
 assert.deepEqual(type('12.75','de-DE'),{text:'12.75',value:12.75});
 assert.equal(type('12,75','ru-RU').value,12.75);
 assert.equal(type('12,75','uz-UZ').value,12.75);
 assert.equal(formatNumberInput('49,99','en-US','').value,49.99);
 assert.equal(formatNumberInput('1,500','en-US','').value,1500);
 // Deleting the last digit of a grouped number keeps it whole.
 assert.deepEqual(formatNumberInput('1,23','en-US','1,234'),{text:'123',value:123});
 assert.equal(formatNumberInput('9.5%','en-US','').value,9.5);
 assert.equal(formatNumberInput('7,5 %','ru-RU','').value,7.5);
});
test('in right-to-left languages an amount is one isolated left-to-right run, so the symbol never splits from its figure', () => {
 const run = (text) => text.startsWith('⁦') && text.endsWith('⁩') && !/[‎‏؜]/.test(text);
 for (const locale of ['ar-AE', 'he-IL', 'fa-IR-u-nu-latn', 'ur-PK']) {
  assert.ok(run(formatMoney(22000, 'USD', locale)), locale);
  assert.ok(run(formatMoney(-22000, 'UZS', locale)), locale);
  assert.ok(run(formatCompactMoney(1250000, 'USD', locale)), locale);
  const signed = formatSignedMoney(-13, 'USD', locale);
  assert.ok(run(signed) && signed[1] === '−', `${locale} keeps the sign inside the run`);
 }
 assert.equal(formatMoney(22000, 'USD', 'ar-AE'), '⁦22,000 US$⁩');
 // Left-to-right languages are unchanged.
 assert.equal(formatMoney(22000, 'USD', 'en-US'), '$22,000');
 assert.equal(formatSignedMoney(-13, 'USD', 'en-US'), '−$13');
});

test('precise compact money keeps three significant digits so close end labels differ in EN, RU and UZ',()=>{
 assert.equal(formatCompactMoney(1445355,'USD','en-US',true),'$1.45M');
 assert.equal(formatCompactMoney(1484820,'USD','en-US',true),'$1.48M');
 assert.equal(formatCompactMoney(433212,'USD','en-US',true),'$433K');
 assert.equal(formatCompactMoney(1445355,'USD','en-US'),'$1.4M');
 assert.equal(formatCompactMoney(812,'USD','en-US',true),'$812');
 for(const locale of ['ru-RU','uz-UZ'])assert.match(formatCompactMoney(1445355,'USD',locale,true),/1[,.]45/);
});

test('a signed percentage shows its direction with a true minus, and a dash when unknown', () => {
 assert.equal(formatSignedPercent(12.44, 'en-US'), '+12.4%');
 assert.equal(formatSignedPercent(-3, 'en-US'), '\u22123%');
 assert.equal(formatSignedPercent(0, 'en-US'), '0%');
 assert.equal(formatSignedPercent(null, 'en-US'), '\u2014');
 assert.equal(formatSignedPercent(Infinity, 'en-US'), '\u2014');
 assert.equal(formatSignedPercent(-1.5, 'de-DE'), '\u22121,5%');
});

test('an exchange rate reads to a sensible precision, never with the tail of a division', () => {
 assert.equal(formatRate(12014.44543183, 'en-US'), '12,014.45');
 assert.equal(formatRate(12500, 'en-US'), '12,500');
 assert.equal(formatRate(100, 'en-US'), '100');
 assert.equal(formatRate(1.08423917, 'en-US'), '1.0842');
 assert.equal(formatRate(92.5, 'en-US'), '92.5');
 // Below one, six significant digits keep a small rate meaningful.
 assert.equal(formatRate(0.00008323514872, 'en-US'), '0.0000832351');
 assert.equal(formatRate(0.9231, 'en-US'), '0.9231');
 assert.equal(formatRate(12014.44543183, 'de-DE'), '12.014,45');
 assert.match(formatRate(12014.44543183, 'ru-RU'), /^12\s014,45$/);
 assert.match(formatRate(12014.44543183, 'uz-UZ'), /^12\s014,45$/);
 assert.equal(formatRate(NaN, 'en-US'), '—');
 assert.equal(formatRate(Infinity, 'en-US'), '—');
});

test('every exchange rate shown to a person goes through formatRate', async () => {
 const fs = await import('node:fs');
 for (const file of ['components/presentation-foundation/exchange-rate-preview.tsx', 'components/transaction-details-dialog.tsx', 'components/settings/preferred-currencies.tsx', 'lib/financial-report.ts', 'lib/telegram-flow/summary.ts']) {
  const source = fs.readFileSync(file, 'utf8');
  assert.match(source, /formatRate\(/, file);
  assert.doesNotMatch(source, /formatNumber\([^()]*(?:\.rate|exchange_rate|fx_rate)[^()]*\)/, file);
 }
});

test('a unit-price field shows a saved price to the minor unit from one up and eight decimals below one', () => {
 assert.equal(quoteFractionDigits(52612.18096379, 'USD'), 2);
 assert.equal(quoteFractionDigits(1, 'USD'), 2);
 assert.equal(quoteFractionDigits(1200.5, 'JPY'), 0);
 assert.equal(quoteFractionDigits(1.2345, 'KWD'), 3);
 assert.equal(quoteFractionDigits(0.00001234, 'USD'), 8);
 assert.equal(quoteFractionDigits(0, 'USD'), 8);
 // Only the text is rounded: the field's figure is still the saved one.
 assert.equal(numberInputValue(52612.18096379, 'en-US', quoteFractionDigits(52612.18096379, 'USD')), '52,612.18');
});
