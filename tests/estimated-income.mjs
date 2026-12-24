import test from 'node:test';
import assert from 'node:assert/strict';
import {estimatedCashFlow,value} from '../lib/finance.ts';
import {marketEntry} from '../lib/market.ts';
test('forecast uses personal estimates without multiplying ownership or duplicating linked income',()=>{
 const business={id:'b',kind:'Business',amount:55000,ownership_percentage:40,estimated_monthly_income:1000};
 const result=estimatedCashFlow([business,{id:'p',kind:'Property',estimated_monthly_income:500},{kind:'Other income',business_id:'b',amount:900,frequency:'Monthly'},{kind:'Salary',amount:2000,frequency:'Monthly'},{kind:'Living expense',amount:600,frequency:'Monthly'}]);
 assert.equal(result.estimatedAssets.length,2);assert.equal(result.plannedIncome,3500);assert.equal(result.otherIncome,2000);assert.equal(result.monthlyExpenses,600);assert.equal(result.estimatedIncome,1500);assert.equal(result.forecast,2900);assert.equal(value(business),22000);
});
test('an asset with a plan counts the plan in force, not the estimate entered on it',()=>{
 const asset=(id,kind,estimate)=>({id,kind,estimated_monthly_income:estimate});
 const plan=(link,amount,change={})=>({kind:'Business income',business_id:link,amount,frequency:'Monthly',date:'2020-01-01',...change});
 const rent=(link,amount,change={})=>plan(null,amount,{kind:'Rent income',income_source_id:link,...change});
 const income=(entries,month='2026-12')=>{const flow=estimatedCashFlow(entries,month);assert.equal(flow.otherIncome,0,'the plan is never added twice');return flow.plannedIncome;};
 const cafe=asset('b','Business',1000),flat=asset('p','Property',450);
 assert.equal(income([cafe,plan('b',1)]),1);assert.equal(cafe.estimated_monthly_income,1000,'the entered estimate is only read');
 assert.equal(income([cafe,plan('b',1),flat,rent('p',500)]),501);
 assert.equal(income([cafe]),1000,'no plan');
 assert.equal(income([cafe,plan('b',1,{source_paused:true})]),1000,'a paused plan');
 assert.equal(income([cafe,plan('b',1,{archived:true})]),1000,'an archived plan');
 assert.equal(income([cafe,plan('b',1,{end_date:'2026-10-31'})]),1000,'an ended plan');
 assert.equal(income([cafe,plan('b',1,{frequency:'Once',date:'2026-12-05'})]),1000,'a receipt is not a plan');
 assert.equal(income([cafe,plan('b',12000,{frequency:'Yearly'})]),1000,'a yearly plan is spread over the year');
 // A rent that goes up counts from its own month.
 const rise=[flat,rent('p',400,{end_date:'2027-06-30'}),rent('p',600,{date:'2027-07-01'})];
 assert.deepEqual(['2027-06','2027-07'].map(month=>income(rise,month)),[400,600]);
 assert.equal(estimatedCashFlow([cafe,plan('b',1)]).plannedIncome,1,'an average month');
});
test('estimates convert with records and do not become asset value',()=>{
 const record={id:'p',name:'Rental',kind:'Property',amount:10000,cost:0,currency:'USD',estimated_monthly_income:500};
 const converted=marketEntry(record,'UZS',{fx:{rate:12000},quotes:{}});
 assert.equal(converted.estimated_monthly_income,6000000);assert.equal(value(converted),120000000);
 assert.deepEqual(estimatedCashFlow([]),{estimatedAssets:[],otherIncome:0,plannedIncome:0,monthlyExpenses:0,mortgagePayments:0,mortgageInterest:0,loanPayments:0,estimatedIncome:0,forecast:0});
});

test('mortgage estimates reduce forecasts once, ignore paid-off debt and actual one-time payments',()=>{
 const mortgage={kind:'Mortgage',amount:90000,estimated_monthly_payment:1570,currency:'USD',cost:0};
 const salary={kind:'Salary',amount:3000,frequency:'Monthly'};
 assert.equal(estimatedCashFlow([mortgage,salary,{kind:'Other expense',amount:1570,frequency:'Once',mortgage_payment_id:'p'}]).forecast,1430);
 assert.equal(estimatedCashFlow([{...mortgage,amount:0},salary]).forecast,3000);
 const converted=marketEntry(mortgage,'UZS',{fx:{rate:12000},quotes:{}});
 assert.equal(converted.estimated_monthly_payment,18840000);
});

test('salary from an owned business is added independently of the business income estimate',()=>{
 const business={id:'cafe',kind:'Business',estimated_monthly_income:1000};
 const salary={id:'salary',kind:'Salary',business_id:'cafe',amount:2500,frequency:'Monthly',date:'2026-09-01'};
 const distribution={kind:'Other income',business_id:'cafe',amount:1000,frequency:'Monthly',date:'2026-09-01'};
 const result=estimatedCashFlow([business,salary,distribution],'2026-09');
 assert.equal(result.otherIncome,2500);assert.equal(result.plannedIncome,3500);assert.equal(result.forecast,3500);
 assert.equal(estimatedCashFlow([business,{...salary,frequency:'Yearly',amount:30000}],'2026-09').plannedIncome,3500);
 assert.equal(estimatedCashFlow([business,{...salary,frequency:'Once'}],'2026-09').plannedIncome,1000);
 assert.equal(estimatedCashFlow([business,{...salary,date:'2026-10-01'}],'2026-09').plannedIncome,1000);
 assert.equal(estimatedCashFlow([business,{...salary,date:'2026-01-01',end_date:'2026-08-31'}],'2026-09').plannedIncome,1000);
});

test('foreign-currency salary is converted before adding it to the monthly forecast',()=>{
 const salary=marketEntry({kind:'Salary',currency:'UZS',amount:12000000,cost:0,frequency:'Monthly',date:'2026-09-01',business_id:'b'},'USD',{fx:{rate:12000},quotes:{}});
 assert.equal(estimatedCashFlow([{id:'b',kind:'Business',estimated_monthly_income:500},salary],'2026-09').plannedIncome,1500);
});
test('monthly commitments count loan and debt payments alongside mortgages',()=>{
 const result=estimatedCashFlow([{kind:'Mortgage',amount:119300,estimated_monthly_payment:900},{kind:'Loan',amount:7650,estimated_monthly_payment:350},{kind:'Debt',amount:500,estimated_monthly_payment:50},{kind:'Loan',amount:0,estimated_monthly_payment:200},{kind:'Living expense',amount:40,frequency:'Monthly'}]);
 assert.equal(result.mortgagePayments,900);assert.equal(result.loanPayments,400,'repaid loans no longer count');assert.equal(result.forecast,-1340);
});

test('the spending estimate is bills plus mortgage interest only: principal and loan repayments are transfers (lib/spending.ts)',()=>{
 // 90,000 at 12% a year: 900 of the 1,570 payment is interest this month; the 670 principal is not spending.
 const mortgage={kind:'Mortgage',amount:90000,rate:12,estimated_monthly_payment:1570,currency:'USD',cost:0};
 const result=estimatedCashFlow([mortgage,{kind:'Living expense',amount:600,frequency:'Monthly'},{kind:'Loan',amount:5000,estimated_monthly_payment:200}]);
 assert.equal(result.mortgageInterest,900);assert.equal(result.mortgagePayments,1570);assert.equal(result.loanPayments,200);
 assert.equal(result.monthlyExpenses+result.mortgageInterest,1500,'the Cash flow "Monthly estimate" under Actual spending');
 assert.equal(result.forecast,-(600+1570+200),'the net estimate still pays the whole installments');
 assert.equal(estimatedCashFlow([{...mortgage,amount:100000,rate:60}]).mortgageInterest,1570,'never more than the payment itself (5,000 of interest on 100,000 at 60% is capped at the 1,570 payment)');
 assert.equal(estimatedCashFlow([{...mortgage,rate:0}]).mortgageInterest,0,'no rate, no interest');
});
