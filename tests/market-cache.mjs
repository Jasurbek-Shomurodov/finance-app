import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';

const {cachedMarket,keepMarket,freshForMs,waitForMs,usableForMs,failedForMs}=loadTS('lib/market-cache.ts');
const NOW=Date.parse('2026-10-29T10:00:00Z');
const at=ago=>new Date(NOW-ago).toISOString();
const quote=(usd,ago=0)=>({usd,source:'Coinbase',fetchedAt:at(ago)});
const ask=(extra={})=>({fx:true,rates:true,crypto:[],stocks:[],metals:[],stockAccess:false,metalAccess:false,...extra});

// A stand-in for the service database: the kept rows, and every read and write it was asked for.
function database(rows=[]){
 const reads=[],writes=[];
 return {reads,writes,db:{
  read:async path=>{reads.push(decodeURIComponent(path));const keys=[...decodeURIComponent(path).matchAll(/"([^"]+)"/g)].map(match=>match[1]);return rows.filter(row=>keys.includes(row.key));},
  write:async(path,init)=>{writes.push({path,rows:JSON.parse(init.body)});return new Response(null,{status:201});},
 }};
}
// Feeds that answer whatever they are asked, and record each request.
function feeds(answer={}){
 const asked=[];
 const load=async request=>{
  asked.push(request);
  const data={fx:null,quotes:{},errors:{},stocksConfigured:false};
  if(request.fx&&answer.fx===null)data.errors.fx='Exchange rate unavailable.';else if(request.fx)data.fx=answer.fx??{rate:12500,date:'2026-10-29',source:'CBU'};
  if(request.rates&&answer.rates===null)data.errors.rates='Exchange rate unavailable.';else if(request.rates)data.rates={EUR:.9,USD:1};
  for(const symbol of request.crypto){if(answer[symbol]===null)data.errors[`Crypto:${symbol}`]='Price unavailable. Saved price is shown.';else data.quotes[`Crypto:${symbol}`]=quote(answer[symbol]??100);}
  for(const symbol of request.stocks)data.errors[`Stock:${symbol}`]='Sign in to fetch stock prices.';
  if(data.fx)data.rates={...data.rates,USD:1,UZS:data.fx.rate};
  return data;
 };
 return {asked,load};
}
const kept=[{key:'fx',data:{rate:12400,date:'2026-10-28',source:'CBU'},fetched_at:at(60_000)},{key:'rates',data:{rates:{EUR:.91,USD:1},ratesDate:'2026-10-28'},fetched_at:at(60_000)},{key:'Crypto:BTC',data:quote(70000,60_000),fetched_at:at(60_000)}];

test('kept and current prices answer at once, with no feed asked',async()=>{
 const {db}=database(kept),{asked,load}=feeds(),later=[];
 const data=await cachedMarket(ask({crypto:['BTC']}),{db,load,now:()=>NOW,later:work=>later.push(work)});
 assert.equal(asked.length,0);assert.equal(later.length,0);
 assert.equal(data.quotes['Crypto:BTC'].usd,70000);assert.deepEqual(data.fx,kept[0].data);
 assert.deepEqual(data.rates,{EUR:.91,USD:1,UZS:12400},'the CBU dollar rate sets UZS, as a live answer does');
 assert.deepEqual(data.errors,{});
});

test('a feed nobody holds yet is fetched before replying and kept after it',async()=>{
 const {db,writes}=database(kept),{asked,load}=feeds({ETH:3000}),later=[];
 const data=await cachedMarket(ask({crypto:['BTC','ETH']}),{db,load,now:()=>NOW,later:work=>later.push(work)});
 assert.deepEqual(asked.map(r=>r.crypto),[['ETH']],'only the missing coin is asked');
 assert.equal(data.quotes['Crypto:ETH'].usd,3000);assert.equal(data.quotes['Crypto:BTC'].usd,70000);
 assert.equal(writes.length,0,'the write waits until the reply is sent');
 for(const work of later)await work();
 assert.deepEqual(writes[0].rows.map(row=>row.key),['Crypto:ETH']);
});

test('a kept price past its freshness answers now and is refreshed after the reply',async()=>{
 const old=[...kept.slice(0,2),{key:'Crypto:BTC',data:quote(69000,freshForMs.quote+1),fetched_at:at(freshForMs.quote+1)}];
 const {db,writes}=database(old),{asked,load}=feeds({BTC:71000}),later=[];
 const data=await cachedMarket(ask({crypto:['BTC']}),{db,load,now:()=>NOW,later:work=>later.push(work)});
 assert.equal(data.quotes['Crypto:BTC'].usd,69000,'the reader is not held for the refresh');
 assert.equal(asked.length,0);
 for(const work of later)await work();
 assert.deepEqual(asked.map(r=>r.crypto),[['BTC']]);
 assert.equal(writes[0].rows[0].data.usd,71000);
});

test('a price from last night is refreshed before replying, and stands in when the feed fails',async()=>{
 const night=[...kept.slice(0,2),{key:'Crypto:BTC',data:quote(69000,waitForMs),fetched_at:at(waitForMs)},{key:'Crypto:ETH',data:quote(3000,freshForMs.quote),fetched_at:at(freshForMs.quote)}];
 const {db,writes}=database(night),{asked,load}=feeds({BTC:71000,ETH:3100}),later=[];
 const data=await cachedMarket(ask({crypto:['BTC','ETH']}),{db,load,now:()=>NOW,later:work=>later.push(work)});
 assert.equal(data.quotes['Crypto:BTC'].usd,71000);assert.equal(data.quotes['Crypto:ETH'].usd,3000,'a price just past its freshness does not hold the reader');
 assert.deepEqual(asked.map(r=>r.crypto),[['BTC']]);
 for(const work of later)await work();
 assert.deepEqual(asked.map(r=>r.crypto),[['BTC'],['ETH']],'each is asked once');assert.equal(writes.length,2);
 const down=feeds({BTC:null}),failing=database(night);
 const old=await cachedMarket(ask({crypto:['BTC']}),{db:failing.db,load:down.load,now:()=>NOW,later:()=>{}});
 assert.equal(old.quotes['Crypto:BTC'].usd,69000);assert.deepEqual(old.errors,{});
 assert.equal(failing.writes.length,0,'a holding with a last good price is never remembered as unpriced');
});

test('a failing feed keeps its last good answer instead of reading as unavailable; a long-gone one is not shown',async()=>{
 const gone={key:'Crypto:SOL',data:quote(150,usableForMs+1),fetched_at:at(usableForMs+1)};
 const {db}=database([...kept,gone]),{load}=feeds({SOL:null});
 const data=await cachedMarket(ask({crypto:['BTC','SOL']}),{db,load,now:()=>NOW,later:()=>{}});
 assert.equal(data.quotes['Crypto:SOL'],undefined,'a price kept longer than three days is never shown');
 assert.equal(data.errors['Crypto:SOL'],'Price unavailable. Saved price is shown.');
});

test('an instrument no feed prices is remembered for a while, so every read does not ask the paid feed again',async()=>{
 const rows=[],{db,writes}=database(rows),{asked,load}=feeds({NOPE:null});
 const first=await cachedMarket(ask({crypto:['NOPE','BTC']}),{db,now:()=>NOW,load});
 assert.equal(asked.length,1);assert.equal(first.errors['Crypto:NOPE'],'Price unavailable. Saved price is shown.');assert.equal(first.quotes['Crypto:BTC'].usd,100);
 const failed=writes[0].rows.find(row=>row.key==='Crypto:NOPE');assert.deepEqual(failed.data,{failed:true});
 rows.push({...failed,fetched_at:at(0)},{key:'Crypto:BTC',data:quote(100),fetched_at:at(0)});
 // The next reads, from anyone, answer from the kept note.
 for(let read=0;read<5;read++){const again=await cachedMarket(ask({crypto:['NOPE','BTC']}),{db,now:()=>NOW+60_000,load});assert.equal(again.errors['Crypto:NOPE'],'Price unavailable. Saved price is shown.');assert.equal(again.quotes['Crypto:NOPE'],undefined);}
 assert.equal(asked.length,1,'nothing is asked while the note stands');
 // After that it is asked once more.
 await cachedMarket(ask({crypto:['NOPE']}),{db,now:()=>NOW+failedForMs+1,load});
 assert.equal(asked.length,2);assert.deepEqual(asked[1].crypto,['NOPE']);
 // A price somebody holds is never replaced by the note, and an access note is never kept.
 const held=database([{key:'Crypto:ETH',data:quote(50,freshForMs.quote+1),fetched_at:at(freshForMs.quote+1)}]),down=feeds({ETH:null});
 const answer=await cachedMarket(ask({crypto:['ETH'],stocks:['AAPL']}),{db:held.db,now:()=>NOW,load:down.load,later:work=>work()});
 assert.equal(answer.quotes['Crypto:ETH'].usd,50);
 assert.ok(held.writes.flatMap(write=>write.rows).every(row=>!row.data.failed));
});

test('exchange rates are read from the kept rows alone: no reader asks for one, however old',async()=>{
 const {db}=database([kept[0],kept[1]]),{asked,load}=feeds(),later=[];
 const day=86400000;
 const late=await cachedMarket(ask(),{db,load,now:()=>NOW+day,later:work=>later.push(work)});
 assert.equal(late.fx.rate,12400);assert.equal(late.rates.EUR,.91);assert.deepEqual(late.errors,{});
 // A dollar rate over three days old gives way to the global table, which stays in use for two weeks.
 const old=await cachedMarket(ask(),{db,load,now:()=>NOW+usableForMs,later:work=>later.push(work)});
 assert.equal(old.fx,null);assert.equal(old.rates.EUR,.91);assert.equal(old.errors.fx,'Exchange rate unavailable.');assert.equal(old.errors.rates,undefined);
 const gone=await cachedMarket(ask(),{db,load,now:()=>NOW+15*day,later:work=>later.push(work)});
 assert.equal(gone.errors.rates,'Exchange rate unavailable.');
 assert.equal(asked.length,0);assert.equal(later.length,0);
});

test('a reader who may not fetch stocks is never answered from kept stock prices',async()=>{
 const before=process.env.TWELVE_DATA_API_KEY;process.env.TWELVE_DATA_API_KEY='test-only-key';
 try{
  const {db,reads}=database([{key:'Stock:AAPL',data:{usd:200,source:'Twelve Data',fetchedAt:at(0)},fetched_at:at(0)}]),{load}=feeds();
  const data=await cachedMarket(ask({fx:false,rates:false,stocks:['AAPL']}),{db,load,now:()=>NOW,later:()=>{}});
  assert.equal(data.quotes['Stock:AAPL'],undefined);assert.equal(data.errors['Stock:AAPL'],'Sign in to fetch stock prices.');
  assert.ok(!reads.join().includes('Stock:AAPL'),'the kept stock price is not even read');
 }finally{if(before===undefined)delete process.env.TWELVE_DATA_API_KEY;else process.env.TWELVE_DATA_API_KEY=before;}
});

test('before migration 156, or without the server key, every quote is fetched and the rates read as missing',async()=>{
 const {load}=feeds();
 const failing={read:async()=>{throw Error('relation does not exist');},write:async()=>new Response(null,{status:404})};
 const data=await cachedMarket(ask({crypto:['BTC']}),{db:failing,load,now:()=>NOW,later:work=>work()});
 assert.equal(data.quotes['Crypto:BTC'].usd,100);assert.equal(data.errors.fx,'Exchange rate unavailable.');
 const offline=await cachedMarket(ask({crypto:['BTC']}),{db:null,load,now:()=>NOW});
 assert.equal(offline.quotes['Crypto:BTC'].usd,100);assert.equal(offline.fx,null);
});

test('keepMarket keeps only answered feeds: an errored rate feed is not kept over a good one',async()=>{
 const {db,writes}=database();
 await keepMarket(db,{fx:null,rates:{USD:1},errors:{fx:'Exchange rate unavailable.',rates:'Exchange rate unavailable.'},quotes:{'Crypto:BTC':quote(1)},stocksConfigured:false});
 assert.deepEqual(writes[0].rows.map(row=>row.key),['Crypto:BTC']);
 // A load that asked only for the CBU rate holds USD and UZS in `rates`: the kept global table is not replaced by it.
 await keepMarket(db,{fx:{rate:12100,date:'2026-10-30',source:'CBU'},rates:{USD:1,UZS:12100},errors:{},quotes:{},stocksConfigured:false});
 assert.deepEqual(writes[1].rows.map(row=>row.key),['fx']);
 assert.equal(writes[0].path,'/rest/v1/market_quotes?on_conflict=key');
 await keepMarket(null,{fx:null,rates:undefined,errors:{},quotes:{},stocksConfigured:false});
 await keepMarket(db,{fx:null,errors:{},quotes:{},stocksConfigured:false});
 assert.equal(writes.length,2,'nothing to keep writes nothing');
});
