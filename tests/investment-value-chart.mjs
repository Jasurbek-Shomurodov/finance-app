import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTS} from './helpers/load-ts.mjs';
const names=['Area','CartesianGrid','ComposedChart','ResponsiveContainer','Tooltip','XAxis','YAxis'];
// The pan and zoom state is a hook; each test sets the view it wants the chart to draw.
const viewport={view:null,whole:true,dragged:false,calls:[]};
const viewportHook={useChartViewport:(extent,enabled,initial,onMove)=>(viewport.calls.push({extent,enabled,initial,onMove}),{ref:null,view:viewport.view??extent,whole:!enabled||viewport.whole,zoom:()=>{},reset:()=>{},consumeDrag:()=>viewport.dragged})};
const {InvestmentValueChart}=loadTS('components/investment-value-chart.tsx',{'@/hooks/use-chart-viewport':viewportHook,'@/hooks/use-mobile':{useIsMobile:()=>false},react:{useId:()=> 'chart-id'},recharts:Object.fromEntries(names.map(name=>[name,name])),'@/components/language-provider':{useLanguage:()=>({locale:'en',t:s=>s})}});
const chart=points=>InvestmentValueChart({points,currency:'USD',series:[{key:'actual',label:'Investments',color:'green',primary:true}]}).props.children.props.children;
test('date axis starts at the first displayed complete balance, not an earlier hidden repayment',()=>{
 const result=chart([{date:'2026-09-17',actual:396269},{date:'2026-09-20',actual:403026}]);
 const axis=result.props.children.find(child=>child.type==='XAxis');
 assert.deepEqual(axis.props.domain,[Date.parse('2026-09-17T00:00:00Z'),Date.parse('2026-09-20T00:00:00Z')]);
 assert.equal(result.props.data.length,2);
});
test('single point has a bounded axis without fabricating another balance',()=>{
 const result=chart([{date:'2026-09-17',actual:100}]);
 const axis=result.props.children.find(child=>child.type==='XAxis');
 assert.equal(axis.props.domain[1]-axis.props.domain[0],86400000);
 assert.equal(axis.props.ticks.length,1);assert.equal(result.props.data.length,1);
});
test('the date axis labels evenly spread days and lets the chart drop any that would still touch',()=>{
 const at=date=>Date.parse(date+'T00:00:00Z');
 const points=['2026-01-01','2026-01-02','2026-01-03','2026-06-01','2026-11-23'].map((date,index)=>({date,actual:100+index}));
 const axis=chart(points).props.children.find(child=>child.type==='XAxis');
 // Left to itself the chart labelled the first day and the next round timestamp, which could be the day after.
 assert.equal(axis.props.ticks.length,5);assert.equal(axis.props.ticks[0],at('2026-01-01'));assert.equal(axis.props.ticks.at(-1),at('2026-11-23'));
 assert.ok(axis.props.ticks[1]-axis.props.ticks[0]>60*86400000,'the second label is far from the first');
 assert.equal(axis.props.interval,'preserveStartEnd');assert.ok(axis.props.minTickGap>=24);
 assert.equal(axis.props.tickFormatter(at('2026-06-01')),'1 June 2026');
});

test('chart scales only displayed series and preserves gaps in observations',()=>{
 const result=chart([{date:'2026-09-17',actual:100,hidden:999999},{date:'2026-09-18',actual:null},{date:'2026-09-19',actual:120}]);
 const axis=result.props.children.find(child=>child.type==='YAxis');
 assert.deepEqual(axis.props.domain,[90,120]);assert.deepEqual(axis.props.ticks,[90,100,110,120]);
 const series=result.props.children.flat().find(child=>child.type==='Area');
 assert.equal(series.props.connectNulls,false);assert.equal(series.props.dataKey,'actual');
 assert.deepEqual(result.props.data.map(point=>point.actual),[100,null,120]);
});

test('clicking or tapping a point opens that exact date, including the first point, and ignores empty chart clicks',()=>{
 const opened=[];
 const points=[{date:'2026-09-17',actual:100},{date:'2026-09-18',actual:120}];
 const result=InvestmentValueChart({points,currency:'USD',series:[{key:'actual',label:'Net worth',color:'green'}],onPointSelect:date=>opened.push(date)}).props.children.props.children;
 for(const activeTooltipIndex of [0,'1',undefined,null,'',10])result.props.onClick({activeTooltipIndex,isTooltipActive:true});
 assert.deepEqual(opened,['2026-09-17','2026-09-18']);
 // A click in the axis margin keeps recharts' previous index; it must not open that stale date.
 result.props.onClick({activeTooltipIndex:0,isTooltipActive:false});
 assert.deepEqual(opened,['2026-09-17','2026-09-18']);
 const hidden=InvestmentValueChart({points,currency:'USD',series:[],onPointSelect:date=>opened.push(date)}).props.children.props.children;
 hidden.props.onClick({activeTooltipIndex:0,isTooltipActive:true});
 assert.equal(opened.length,2);
});
test('money axis never shows negative ticks for positive balances',()=>{
 const result=chart([{date:'2026-09-17',actual:49645},{date:'2026-09-18',actual:3105952}]);
 const axis=result.props.children.find(child=>child.type==='YAxis');
 assert.ok(axis.props.ticks.every(tick=>tick>=0));assert.equal(axis.props.domain[0],0);
});
test('each shown line ends in a label with its latest figure on a right-hand axis',()=>{
 const result=InvestmentValueChart({points:[{date:'2026-09-17',actual:400000,SPY:401000},{date:'2026-09-18',actual:410000,SPY:433000,BTC:null}],currency:'USD',series:[{key:'actual',label:'Investments',color:'green',primary:true},{key:'SPY',label:'SPY',color:'blue'},{key:'BTC',label:'BTC',color:'orange'}]}).props.children.props.children;
 const ends=result.props.children.find(child=>child&&child.type==='YAxis'&&child.props.yAxisId==='ends');
 assert.equal(ends.props.orientation,'right');
 assert.deepEqual(ends.props.tick.props.labels.map(label=>[label.text,label.color]),[["$433K","blue"],["$410K","green"]]);
 assert.deepEqual(ends.props.ticks,[433000,410000]);
});

test('full screen: a zoomed chart draws only the days in view and fits both axes to them',()=>{
 const points=['2026-09-01','2026-09-05','2026-09-10','2026-09-15','2026-09-20'].map((date,index)=>({date,actual:[100,500,200,220,900][index],SPY:[100,150,240,260,300][index]}));
 const series=[{key:'actual',label:'Net worth',color:'green',primary:true},{key:'SPY',label:'SPY',color:'blue'}];
 Object.assign(viewport,{view:{start:Date.parse('2026-09-09T00:00:00Z'),end:Date.parse('2026-09-16T00:00:00Z')},whole:false});
 try{
  const root=InvestmentValueChart({points,series,currency:'USD',floor:100,navigable:true});
  assert.equal(root.props['data-navigable'],'');
  // Full screen has no page below to hang into: the popup stays level with the chart. In the page it may drop below.
  const popup=node=>[node.props.children].flat(3).find(child=>child?.type==='Tooltip')??[node.props.children].flat(3).filter(child=>child?.props).map(popup).find(Boolean);
  assert.deepEqual(popup(root).props.allowEscapeViewBox,{x:false,y:false});
  assert.deepEqual(popup(InvestmentValueChart({points,series,currency:'USD'})).props.allowEscapeViewBox,{x:false,y:true});
  // Level with the chart it lies in the pointer's way, so it must not catch it and hold the chart on one day.
  assert.equal(popup(root).props.wrapperStyle.pointerEvents,'none');
  assert.equal(popup(InvestmentValueChart({points,series,currency:'USD'})).props.wrapperStyle.pointerEvents,'auto');
  const result=root.props.children[1].props.children;
  assert.deepEqual(result.props.data.map(point=>point.date),['2026-09-05','2026-09-10','2026-09-15','2026-09-20']);
  const axis=result.props.children.find(child=>child.type==='XAxis');
  assert.deepEqual(axis.props.domain,[viewport.view.start,viewport.view.end]);assert.equal(axis.props.allowDataOverflow,true);
  assert.equal(axis.props.ticks[0],viewport.view.start);assert.equal(axis.props.ticks.at(-1),viewport.view.end);
  // The value axis starts at the lowest value drawn (SPY's 150 here), not the floor of the whole period, so no line is cut off.
  const values=result.props.children.find(child=>child.type==='YAxis'&&!child.props.yAxisId);
  assert.equal(values.props.domain[0],150);
 }finally{Object.assign(viewport,{view:null,whole:true});}
});
test('full screen: the press that ends a drag through time opens no day',()=>{
 const opened=[];
 viewport.dragged=true;
 try{
  const root=InvestmentValueChart({points:[{date:'2026-09-17',actual:100},{date:'2026-09-18',actual:120}],currency:'USD',series:[{key:'actual',label:'Net worth',color:'green'}],onPointSelect:date=>opened.push(date),navigable:true});
  root.props.children[1].props.children.props.onClick({activeTooltipIndex:0,isTooltipActive:true});
  assert.deepEqual(opened,[]);
 }finally{viewport.dragged=false;}
});

test('full screen: the chart holds the whole history and opens at the chosen period, which only sets the zoom',()=>{
 viewport.calls.length=0;
 const moved=()=>{};
 const points=[{date:'2026-01-01',actual:100},{date:'2026-06-01',actual:150},{date:'2026-11-15',actual:200}];
 InvestmentValueChart({points,currency:'USD',series:[{key:'actual',label:'Net worth',color:'green',primary:true}],navigable:true,initialStart:'2026-08-17',periodPick:3,onViewMove:moved});
 const [call]=viewport.calls;
 assert.deepEqual(call.extent,{start:Date.parse('2026-01-01T00:00:00Z'),end:Date.parse('2026-11-15T00:00:00Z')});
 assert.deepEqual(call.initial,{start:Date.parse('2026-08-17T00:00:00Z'),pick:3});
 // A drag or zoom is reported, so the card can stop showing the period as chosen.
 assert.equal(call.onMove,moved);
 viewport.calls.length=0;
 InvestmentValueChart({points,currency:'USD',series:[]});
 assert.equal(viewport.calls[0].initial,undefined);assert.equal(viewport.calls[0].enabled,false);
});
