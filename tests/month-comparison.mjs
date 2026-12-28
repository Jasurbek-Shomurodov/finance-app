import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';

const {compareMonths}=loadTS('lib/month-comparison.ts');

test('a running month is compared with last month by the same day, in full precision',()=>{
 assert.deepEqual(compareMonths({current:5770.5,byThisDay:3301,whole:4100}),{byThisDay:3301,whole:4100,change:2469.5,percent:2469.5/3301*100});
 assert.equal(compareMonths({current:-500,byThisDay:1000,whole:200}).percent,-150,'from saving to overspending');
});

test('no percentage of nothing, of a loss, or of an amount that shows as 0',()=>{
 for(const byThisDay of [0,0.4,-400])assert.equal(compareMonths({current:100,byThisDay,whole:900}).percent,null);
 assert.equal(compareMonths({current:100,byThisDay:-400,whole:900}).change,500);
});
