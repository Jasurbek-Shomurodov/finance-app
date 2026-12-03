import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';

const {holdingCostStart,changeHoldingCost,fillHoldingCost,derivedHoldingField,shownHoldingTotal}=loadTS('lib/holding-cost.ts');
const blank=()=>({quantity:0,cost:0,total:0,recent:[]});
const enter=(state,...steps)=>steps.reduce((current,[field,value])=>changeHoldingCost(current,field,value),state);

test('quantity and unit price work out the total, shown in whole amounts',()=>{
 const state=enter(holdingCostStart(0,0),['quantity',0.05],['cost',75676]);
 assert.equal(state.total,3783.8);
 assert.equal(shownHoldingTotal(state),3784);
 assert.equal(state.quantity,0.05);assert.equal(state.cost,75676);
});

test('quantity and total work out the unit price, keeping up to eight decimals',()=>{
 const state=enter(holdingCostStart(0,0),['quantity',0.05],['total',3784]);
 assert.equal(state.cost,75680);
 assert.equal(shownHoldingTotal(state),3784);
 assert.equal(enter(holdingCostStart(0,0),['quantity',3],['total',100]).cost,33.33333333);
});

test('unit price and total work out the quantity',()=>{
 const state=enter(holdingCostStart(0,0),['cost',80000],['total',4000]);
 assert.equal(state.quantity,0.05);
 assert.equal(enter(holdingCostStart(0,0),['cost',3],['total',1]).quantity,0.33333333);
});

test('the two fields entered last decide the third, also on a saved holding',()=>{
 // A saved holding starts from its quantity and unit price.
 const saved=holdingCostStart(2,100);
 assert.equal(saved.total,200);
 // Typing a total keeps the quantity and changes the unit price.
 const total=enter(saved,['total',300]);
 assert.equal(total.cost,150);assert.equal(total.quantity,2);
 // Then typing a unit price keeps that total and changes the quantity.
 const price=enter(total,['cost',100]);
 assert.equal(price.quantity,3);assert.equal(price.total,300);
});

test('a zero quantity or unit price leaves the field it would divide by unchanged',()=>{
 const noQuantity=enter(holdingCostStart(0,50),['total',500],['quantity',0]);
 assert.equal(noQuantity.cost,50);
 const noPrice=enter(holdingCostStart(4,0),['cost',0],['total',500]);
 assert.equal(noPrice.quantity,4);
 assert.equal(noPrice.cost,125,'then quantity and total work out the price');
 assert.equal(shownHoldingTotal(noPrice),500);
});

test('a price already filled in pairs with the one value typed: total and a quoted price give the quantity',()=>{
 const quoted=fillHoldingCost(blank(),'cost',80000);
 assert.deepEqual(quoted.recent,[],'a quote is not something the person typed');
 assert.equal(derivedHoldingField(quoted),null,'one value decides nothing');
 const state=changeHoldingCost(quoted,'total',4000);
 assert.equal(state.quantity,0.05);
 assert.equal(derivedHoldingField(state),'quantity');
 // A quantity typed with the quoted price gives the total; a later quote moves the total, not the quantity.
 const bought=changeHoldingCost(fillHoldingCost(blank(),'cost',200),'quantity',4);
 assert.equal(bought.total,800);
 assert.equal(fillHoldingCost(bought,'cost',210).total,840);
});

test('the field being typed in is never overwritten, and an emptied field stops counting as typed',()=>{
 let state=enter(blank(),['quantity',2],['cost',100]);
 assert.equal(state.total,200);
 assert.equal(derivedHoldingField(state),'total');
 // Emptying the price leaves it empty rather than working it out again under the cursor, and the total worked out
 // from it goes with it instead of standing stale.
 state=enter(state,['cost',0]);
 assert.deepEqual([state.quantity,state.cost,state.total,state.recent],[2,0,0,['quantity']]);
 // The next one typed pairs with the quantity again.
 state=enter(state,['cost',150]);
 assert.equal(state.total,300);
 // Emptying the total keeps quantity and price as they were.
 state=enter(state,['total',0]);
 assert.deepEqual([state.quantity,state.cost,state.total],[2,150,0]);
 assert.equal(shownHoldingTotal(state),0);
});

test('nothing typed works nothing out, and blanks, negatives and non-numbers count as empty',()=>{
 assert.equal(derivedHoldingField(blank()),null);
 assert.deepEqual(enter(blank(),['total',100]),{quantity:0,cost:0,total:100,recent:['total']});
 for(const value of [-5,Number.NaN,Number.POSITIVE_INFINITY]){
  const state=enter(blank(),['quantity',2],['cost',value]);
  assert.deepEqual([state.cost,state.total,state.recent],[0,0,['quantity']],String(value));
 }
});

test('worked-out values keep eight decimals without floating-point tails',()=>{
 assert.equal(enter(blank(),['quantity',0.1],['cost',3]).total,0.3);
 assert.equal(enter(blank(),['quantity',0.00012345],['cost',97123.456789]).total,11.98989074);
 assert.equal(enter(blank(),['total',1000],['cost',3]).quantity,333.33333333);
 // A whole total is shown whole; the stored total keeps its precision.
 const state=enter(blank(),['quantity',0.05],['cost',75676.37]);
 assert.equal(state.total,3783.8185);
 assert.equal(shownHoldingTotal(state),3784);
});

test('the two typed last win in any order, with the third always the one left over',()=>{
 const orders=[[['quantity',4],['cost',25]],[['cost',25],['quantity',4]],[['quantity',4],['total',100]],[['total',100],['quantity',4]],[['cost',25],['total',100]],[['total',100],['cost',25]]];
 for(const steps of orders){
  const state=enter(blank(),...steps);
  assert.deepEqual([state.quantity,state.cost,state.total],[4,25,100],JSON.stringify(steps));
 }
});
