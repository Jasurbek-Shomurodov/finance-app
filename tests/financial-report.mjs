import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadTS} from './helpers/load-ts.mjs';
import {entry,reportFixture,reportMarket} from './helpers/report-fixture.mjs';
const {buildFinancialReport,parseFinanceBackup}=loadTS('lib/financial-report.ts');
const text=r=>r.blocks.map(b=>b.kind==='table'?[b.headers.join(' | '),...b.rows.map(r=>r.join(' | '))].join('\n'):[b.text,...(b.lines??[])].join('\n')).join('\n');
const tables=(r,header)=>r.blocks.filter(b=>b.kind==='table'&&b.headers.includes(header));
test('report reconciles native and consolidated wealth, preserves precision, and excludes private technical/deleted fields',()=>{
 const before=JSON.stringify(reportFixture),r=buildFinancialReport(reportFixture,'en','Enjoy travel',reportMarket,{currency:'USD'}),s=text(r);
 assert.match(s,/USD \| \$4,800 \| \$300 \| \$4,500/);
 assert.deepEqual(tables(r,'Total assets').at(-1).rows,[['$5,000','$300','$4,700']]);
 assert.ok(s.includes('$4,700 / $1,000,000'));assert.ok(s.includes('$300 / $3,000'));assert.ok(s.includes('21%'));
 for(const hidden of ['SECRET DELETED','PRIVATE NOTE','user_id','more omitted'])assert.ok(!s.includes(hidden));
 assert.ok(s.includes('Month to date'));assert.ok(s.includes('Enjoy travel'));assert.ok(s.includes('Market quote · Test market'));assert.ok(s.includes('Saved/manual value'));assert.ok(!s.includes('25.123456789'));
 assert.equal(JSON.stringify(reportFixture),before);
});
test('actual cash flow excludes plans, deduplicates linked debt payments, and separates principal from interest',()=>{
 const f=structuredClone(reportFixture);
 f.tables.finance_records.push(entry('Mortgage','Mortgage',10000),entry('Mortgage payment','Other expense',110,'USD',{mortgage_payment_id:'m',payment_principal:100,payment_interest:10}),entry('Loan interest','Other expense',5,'USD',{operation_id:'l'}));
 f.tables.account_activity=[{id:'m',action:'mortgage',account_id:'Cash account',target_id:'Mortgage',amount:100,fee:10,occurred_on:'2026-09-05'},{id:'l',action:'repayment',account_id:'Cash account',target_id:'Loan',amount:20,fee:5,occurred_on:'2026-09-06'}];
 const r=buildFinancialReport(f,'en');
 assert.deepEqual(tables(r,'Debt principal paid')[0].rows[0],['USD','$500','$40','$120','$340']);
 // Cash expenses $25.123... + $10 mortgage interest + $5 loan interest.
 assert.equal(tables(r,'Expense category')[0].rows.find(row=>row[0]==='Other expense')[1],'$40');
 assert.equal(tables(r,'Expected monthly equivalent')[0].rows[0][1],'Not available'); // variable source
});
test('the budget reads as Budget does: a recurring bill or income plans its category when it comes to more, never added to the budget, and only spending through today counts',()=>{
 const f=structuredClone(reportFixture);
 f.tables.finance_records.push(entry('Purchase','Other expense',30,'USD',{custom_category_id:'leisure'}),entry('Future purchase','Other expense',999,'USD',{custom_category_id:'leisure',date:'2026-09-30'}));
 let r=buildFinancialReport(f,'en');
 assert.deepEqual(tables(r,'Budget plan / category')[0].rows.find(row=>row[0]==='Leisure custom'),['Leisure custom','$25','$0','$30','-$5'],'the saved $25 plan; the future purchase is not spent yet');
 assert.ok(text(r).includes('Leisure custom: Budget overspend $5'));
 assert.ok(!text(r).includes('Other expense: Budget overspend'),'spending in a category with no plan is no overspend');
 // A $40 bill under the $25 budget plans $40; a bill under it never adds to it.
 f.tables.finance_records.push(entry('Streaming','Other expense',40,'USD',{custom_category_id:'leisure',frequency:'Monthly',date:'2026-09-20'}),entry('Gym','Living expense',15,'USD',{frequency:'Monthly',date:'2026-08-10'}));
 r=buildFinancialReport(f,'en');
 const rows=tables(r,'Budget plan / category')[0].rows;
 assert.deepEqual(rows.find(row=>row[0]==='Leisure custom'),['Leisure custom','$40','$40','$30','$10']);
 assert.deepEqual(rows.find(row=>row[0]==='Living expense'),['Living expense','$15','$15','$0','$15'],'a category with only a recurring bill is in the budget');
 assert.deepEqual(rows.at(-1),['Total','$55','$55','$55','$0'],'$40 + $15 planned; $10 + $15 left less the $25 spent with no plan');
 assert.deepEqual(tables(r,'Income category')[0].rows,[['Salary','$9,000','$9,000','$500']],'a recurring income plans its category too');
 // A bill smaller than the budget leaves the budget as it is.
 f.tables.budget_amounts.push({category_key:'Living expense',month:'2026-09-01',amount:100,currency:'USD',applies_forward:true});
 assert.deepEqual(tables(buildFinancialReport(f,'en'),'Budget plan / category')[0].rows.find(row=>row[0]==='Living expense').slice(0,3),['Living expense','$100','$15']);
});
test('a bill in a currency without a rate leaves its budget unknown, never counted as zero; an excluded category is left out',()=>{
 const f=structuredClone(reportFixture);
 f.tables.finance_records.push(entry('Tuition','Other expense',1000000,'UZS',{custom_category_id:'leisure',frequency:'Monthly',date:'2026-09-20'}));
 let row=tables(buildFinancialReport(f,'en'),'Budget plan / category')[0].rows.find(row=>row[0]==='Leisure custom');
 assert.deepEqual(row.slice(0,3),['Leisure custom','Not available','Not available']);
 row=tables(buildFinancialReport(f,'en','',reportMarket),'Budget plan / category')[0].rows.find(row=>row[0]==='Leisure custom');
 assert.deepEqual(row.slice(0,3),['Leisure custom','$100','$100'],'UZS 1,000,000 at 10,000 per dollar');
 f.tables.budget_categories=[{category_key:'leisure',budget_type:'flexible',rollover:false,rollover_start:null,excluded:true}];
 assert.ok(!tables(buildFinancialReport(f,'en','',reportMarket),'Budget plan / category')[0].rows.some(row=>row[0]==='Leisure custom'));
});
test('the Recurring section lists the month as Recurring does: totals, each payment with its status as entered, and the schedules that run',()=>{
 const f=structuredClone(reportFixture);
 f.tables.finance_records.push(entry('Gym','Living expense',40,'USD',{frequency:'Monthly',date:'2026-08-10'}),entry('Gym paid','Living expense',40,'USD',{date:'2026-09-10'}),entry('Old cable','Living expense',30,'USD',{frequency:'Monthly',end_date:'2026-08-31'}),entry('Ends later','Living expense',20,'USD',{frequency:'Monthly',end_date:'2026-09-15'}),
  entry('Paused','Living expense',10,'USD',{frequency:'Monthly',source_paused:true}),entry('Archived','Living expense',11,'USD',{frequency:'Monthly',archived:true}),entry('Archived this month','Living expense',12,'USD',{frequency:'Monthly',archived:true,archive_pauses:[{from:'2026-09-03',to:null}]}),entry('Restored','Living expense',13,'USD',{frequency:'Monthly',archived:false,archive_pauses:[{from:'2026-07-01',to:'2026-09-01'}]}),
  entry('Rent','Rent expense',500000,'UZS',{frequency:'Monthly',date:'2026-08-25'}));
 f.tables.payment_occurrences=[{id:'o1',record_id:'Gym',due_on:'2026-09-10',status:'paid',transaction_id:'Gym paid'}];
 const r=buildFinancialReport(f,'en','',reportMarket);
 const schedules=tables(r,'Frequency').find(table=>table.headers.includes('End date')).rows.map(row=>row[0]);
 assert.deepEqual(schedules,['Salary schedule · Salary','Gym · Living expense','Ends later · Living expense','Restored · Living expense','Rent · Rent expense'],'a schedule that ended before this month, is paused, or is archived (now or from this month) is left out');
 const payments=tables(r,'Status')[0].rows;
 assert.deepEqual(payments.find(row=>row[1].startsWith('Gym')),['10 September 2026','Gym · Living expense','Paid','','$40']);
 assert.deepEqual(payments.find(row=>row[1].startsWith('Rent')).map(cell=>cell.replace(/\s/g,' ')),['25 September 2026','Rent · Rent expense','Upcoming','','UZS 500,000'],'a payment reads in its own currency');
 assert.deepEqual(tables(r,'Income minus bills')[0].rows,[['This month','$9,000','$123','$8,877'],['So far','$0','$40','-$40']],'$40 + $20 + $13 + UZS 500,000 ($50), in the reporting currency');
 assert.equal(tables(buildFinancialReport(f,'en'),'Income minus bills')[0].rows[0][3],'Not available','a bill without a rate leaves the net unknown');
});
test('a currency without a rate is left out of the consolidated total and named, like Overview, and goals never show fake progress',()=>{
 const f=structuredClone(reportFixture);
 let r=buildFinancialReport(f,'en');
 // No rate for UZS: the USD holdings still total (BTC at its saved price), and UZS is named rather than added as dollars.
 assert.deepEqual(tables(r,'Total assets').at(-1).rows,[['$4,700','$300','$4,400']]);
 assert.ok(text(r).includes('Partial total · Excluded currencies: UZS'));
 assert.ok(!text(buildFinancialReport(f,'en','',reportMarket)).includes('Partial total'),'with every rate the total is whole');
 assert.ok(text(r).includes('Not available / $1,000,000'),'a net-worth goal is unknown while a currency is left out');
 f.tables.finance_records[0].amount=null;f.tables.finance_records.find(r=>r.kind==='Deposit').rate=null;
 r=buildFinancialReport(f,'en','',reportMarket);
 assert.equal(tables(r,'Total assets')[0].rows[0][1],'Not available');
 assert.equal(tables(r,'Deposit')[0].rows[0][2],'Not available');
 assert.ok(!text(r).includes('—'));
 for(const value of [null,{}, {...f,tables:{finance_records:[]}}, {...f,tables:{...f.tables,broken:'bad'}}])assert.throws(()=>parseFinanceBackup(value));
});
test('previous periods are shown only with historical evidence and full month is explicit',()=>{
 const f=structuredClone(reportFixture);assert.ok(text(buildFinancialReport(f,'en')).includes('no recorded history'));
 f.tables.finance_records.push(entry('Previous salary','Salary',100,'USD',{date:'2026-08-01'}));
 f.exported_at='2026-09-30T10:30:00Z';
 const s=text(buildFinancialReport(f,'en'));assert.ok(s.includes('Full month'));assert.ok(s.includes('Previous recorded period'));assert.ok(s.includes('$100'));
});
test('investment goals use owned quantities rather than treating units as money',()=>{
 const f=structuredClone(reportFixture);f.tables.finance_records.find(r=>r.kind==='Crypto').holding_account_id='wallet';
 f.tables.holding_accounts=[{id:'wallet',name:'Wallet',kind:'Crypto',currency:'USD'}];
 f.tables.savings_goals.push({id:'units',name:'BTC target',kind:'investment',holding_account_id:'wallet',asset_kind:'Crypto',asset_symbol:'BTC',target:4,allocated:0,target_date:'2027-01-01'});
 const r=buildFinancialReport(f,'en');assert.deepEqual(tables(r,'Investment target')[0].rows[0].slice(0,3),['BTC','2 / 4','50%']);
});
test('all relevant records and long names remain present in readable multipage PDFs in every language the bundled font can draw',async()=>{
 const {renderFinancialReportPdf}=loadTS('lib/financial-report-pdf.ts'),{PDFDocument}=await import('pdf-lib');
 const f=structuredClone(reportFixture);
 f.tables.finance_records.push(...Array.from({length:35},(_,i)=>entry(`Asset ${i} Мои сбережения O‘zbekcha ${'long '.repeat(i===0?300:3)}`,'Property',1000)));
 for(const language of ['en','ru','uz','es','pt','fr','vi','de','it','tr','id','ms','pl','uk','nl','cs','ro','fil','sw']){
  const r=buildFinancialReport(f,language,'Interests and priorities',reportMarket);
  const assetRows=r.blocks.filter(b=>b.kind==='table'&&b.headers.length===3).flatMap(b=>b.rows).filter(row=>row[0].startsWith('Asset '));assert.equal(assetRows.length,35);
  const bytes=await renderFinancialReportPdf(r,fs.readFileSync('public/fonts/NotoSans-Regular.ttf'));
  const doc=await PDFDocument.load(bytes);assert.ok(doc.getPageCount()>3);assert.ok(doc.getPageCount()<30);
 }
});

test('selected reporting currency converts even a single foreign currency and attributes mixed FX sources',()=>{
 const f=structuredClone(reportFixture);f.tables.finance_records=f.tables.finance_records.filter(r=>r.currency==='UZS');
 f.income_sources=[];f.tables.budget_amounts=[];
 const market={...reportMarket,rates:{USD:1,UZS:10000,EUR:.9}};
 const r=buildFinancialReport(f,'en','',market,{currency:'EUR'});
 assert.deepEqual(tables(r,'Total assets').at(-1).rows,[['€180','€0','€180']]);
 assert.equal(tables(r,'Conversion')[0].rows[0][2],'CBU + ExchangeRate-API');
 const s=text(r);assert.ok(s.includes('0.00009'));assert.ok(!s.includes('more omitted'));
});
test('reports read signed backup downloads, including non-ASCII names, and reject broken envelopes',()=>{
 const {signBackup}=loadTS('lib/backup-signature.ts');
 const old=process.env.BACKUP_SIGNING_KEY;
 try{
  process.env.BACKUP_SIGNING_KEY='test-only-backup-signing-key-with-enough-entropy';
  const fixture={...reportFixture,tables:{...reportFixture.tables,savings_goals:[{...reportFixture.tables.savings_goals[0],name:'Запас — Jamg‘arma'}]}};
  const signed=JSON.parse(signBackup(JSON.stringify(fixture)));
  assert.equal(signed.format,'finance-backup-signed-v1');
  const parsed=parseFinanceBackup(signed);
  assert.equal(parsed.version,1);assert.equal(parsed.tables.savings_goals[0].name,'Запас — Jamg‘arma');
  assert.equal(parsed.tables.finance_records.length,reportFixture.tables.finance_records.length);
  assert.ok(buildFinancialReport(signed,'en','',null,{currency:'USD'}).blocks.length);
  for(const broken of [{...signed,payload:'***'},{...signed,payload:12},{...signed,payload:'bm90LWpzb24'}])assert.throws(()=>parseFinanceBackup(broken),/Could not read the complete backup/);
 }finally{if(old===undefined)delete process.env.BACKUP_SIGNING_KEY;else process.env.BACKUP_SIGNING_KEY=old;}
});
test('reports read current version 2 backups exported by the database',()=>{
 const owner='63000000-0000-4000-8000-000000000001';
 const {income_sources,...rest}=reportFixture;
 const v2={version:2,schema_version:67,id:'63000000-0000-4000-8000-000000000002',owner_id:owner,exported_at:'2026-09-28T10:00:00.123456+00:00',tables:{...rest.tables,income_sources:income_sources??[],account_reconciliations:[],corporate_events:[]}};
 const parsed=parseFinanceBackup(v2);
 assert.equal(parsed.version,2);assert.equal(parsed.tables.finance_records.length,reportFixture.tables.finance_records.length);
 assert.ok(buildFinancialReport(v2,'ru','',null,{currency:'USD'}).blocks.length);
 for(const version of [0,3,'2',undefined])assert.throws(()=>parseFinanceBackup({...v2,version}),/Could not read the complete backup/);
});

test('the report values holdings and totals net worth exactly as Overview does',()=>{
 const {workspaceTotals}=loadTS('lib/workspace-totals.ts'),{normalizeEntry}=loadTS('lib/finance.ts');
 const {reportLedger,reportWealth,wealthTotals}=loadTS('lib/report-figures.ts');
 for(const market of [reportMarket,null,{...reportMarket,rates:{USD:1,EUR:.9},fx:null}]){
  const ledger=reportLedger(reportFixture.tables),overview=workspaceTotals({records:reportFixture.tables.finance_records.map(normalizeEntry),planningRecords:[],currency:'USD',market});
  const report=wealthTotals(reportWealth(ledger.records,ledger.byId,market),'USD',market);
  assert.equal(report.net,overview.netWorth);assert.equal(report.debt,overview.totalDebt);assert.deepEqual(report.excluded,overview.excludedCurrencies);
 }
});

test('expected income by currency counts an asset plan once, in the plan\'s own currency, never beside the entered estimate',()=>{
 const {expectedMonthlyIncome}=loadTS('lib/report-figures.ts');
 const flat={id:'flat',kind:'Property',name:'Flat',currency:'USD',amount:60000,date:'2026-01-01',frequency:'Once',estimated_monthly_income:1000};
 const rent=(currency,amount)=>({id:'rent',kind:'Rent income',name:'Rent',currency,amount,date:'2026-01-01',frequency:'Monthly',income_source_id:'flat'});
 const expected=(currency,records)=>expectedMonthlyIncome([],records,currency,'2026-09',{start:'2026-09-01',end:'2026-09-30'});
 assert.equal(expected('USD',[flat]),1000);
 assert.equal(expected('USD',[flat,rent('USD',450)]),450);
 assert.equal(expected('USD',[flat,rent('UZS',6000000)]),0);assert.equal(expected('UZS',[flat,rent('UZS',6000000)]),6000000);
});
