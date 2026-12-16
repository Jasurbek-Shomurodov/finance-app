import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {value} from '../lib/finance.ts';
import {loadTS} from './helpers/load-ts.mjs';
import {convertAmount,instrumentFor,instrumentKey,marketRates,quotedUnitPrice} from '../lib/market.ts';
const source=ts.transpileModule(fs.readFileSync('lib/portfolio-snapshots.ts','utf8').replace(/^import .*;\n/gm,'').replace(/export /g,''),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const {netWorthBy,netWorthPart}=loadTS('lib/net-worth.ts');
const deps={netWorthBy,netWorthPart,value,convertAmount,instrumentFor,instrumentKey,marketRates,quotedUnitPrice};
const {snapshotTotals,snapshotPoints,mergePortfolioPoints}=new Function(...Object.keys(deps),source+';return {snapshotTotals,snapshotPoints,mergePortfolioPoints};')(...Object.values(deps));
const cash={id:'cash',kind:'Cash',amount:1200000,currency:'UZS'};
const btc={id:'btc',kind:'Crypto',name:'BTC',quantity:2,amount:1,currency:'USD'};
const market={quotes:{'Crypto:BTC':{usd:100}},rates:{USD:1,UZS:12000},fx:null};
test('market prices and holdings quantities change snapshots without changing saved balances',()=>{
 const records=[cash,btc,{kind:'Business',amount:1000,ownership_percentage:40,currency:'USD'},{kind:'Loan',amount:50,currency:'USD'}];
 const totals=snapshotTotals(records,market);
 assert.deepEqual({assets:totals.assets,debt:totals.debt,rates:totals.rates},{assets:700,debt:50,rates:market.rates});
 // Each record's own part of the day, in USD, so a record deleted later leaves the day exactly (migration 168).
 assert.deepEqual([totals.parts.cash,totals.parts.btc],[100,200]);
 assert.equal(snapshotTotals(records,{...market,quotes:{'Crypto:BTC':{usd:200}}}).assets,900);
 assert.equal(snapshotTotals([{...btc,quantity:3}],market).assets,300);assert.equal(btc.amount,1);
});
test('a holding without a live quote counts at its saved value; missing FX never saves a partial total',()=>{
 // Two BTC saved at 1 USD each: the day is still captured, with the cash beside it, as Overview shows it.
 const unquoted=snapshotTotals([cash,btc,{id:'sber',kind:'Stock',name:'SBER',quantity:10,amount:300,currency:'UZS'}],{...market,quotes:{}});
 assert.deepEqual([unquoted.assets,unquoted.parts.btc,unquoted.parts.sber],[100+2+0.25,2,0.25]);
 assert.equal(snapshotTotals([{...btc,currency:'EUR'}],{...market,quotes:{}}),null,'a saved price in a currency with no rate is still refused');
 assert.equal(snapshotTotals([cash],{quotes:{},fx:null}),null);
 assert.equal(snapshotTotals([{...btc,quantity:0}],{quotes:{},fx:null}).assets,0);
});
test('observations retain historical currency rates without overriding dated corrections',()=>{
 const history=[{occurred_on:'2026-09-17',assets:100,debt:20,rates:{USD:1,UZS:12000},updated_at:'2026-09-17T12:00:00Z'}];
 assert.deepEqual(snapshotPoints(history,'UZS'),[{date:'2026-09-17',assets:1200000,debt:240000,net:960000}]);
 assert.deepEqual(snapshotPoints(history,'EUR'),[]);
 const current={date:'2026-09-18',assets:150,debt:20,net:130};
 const points=mergePortfolioPoints([{date:'2026-09-17',assets:1,debt:0,net:1}],snapshotPoints(history,'USD'),current,'observed');
 assert.deepEqual(points,[{date:'2026-09-17',assets:100,debt:20,net:80},current]);
 assert.deepEqual(mergePortfolioPoints([],[],current),[current]);
});


test('default dated history includes backdated car debt instead of an incomplete daily total',()=>{
 const recorded=[{date:'2026-09-17',assets:398000,debt:99251,net:298749},{date:'2026-09-18',assets:398000,debt:92021,net:305979}];
 const old=[{date:'2026-09-17',assets:397894,debt:87000,net:310894}];
 const current={date:'2026-09-19',assets:398195,debt:92021,net:306174};
 assert.deepEqual(mergePortfolioPoints(recorded,old,current),[...recorded,current]);
 assert.deepEqual(mergePortfolioPoints([],old,current),[current]);
 assert.deepEqual(mergePortfolioPoints(recorded,old,current,'observed'),[...old,current]);
});
