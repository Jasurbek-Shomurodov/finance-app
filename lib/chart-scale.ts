// Round value-axis ticks (1, 2, 2.5 or 5 × 10ⁿ). The axis never dips below zero
// for non-negative data, so money charts do not show impossible negative ticks.
// Steps are whole amounts: money totals never show decimal ticks such as 0.3.
export function niceAxis(values:readonly number[],count=5):{domain:[number,number];ticks:number[]}{
 const finite=values.filter(Number.isFinite);
 let min=finite.length?Math.min(...finite):0,max=finite.length?Math.max(...finite):1;
 // Floating-point noise is not a range: a step that small can never advance a tick.
 if(max-min<=Math.max(Math.abs(min),Math.abs(max))*1e-9)max=min;
 if(min>=0)min=Math.min(min,Math.max(0,min-(max-min)*.1));
 if(max===min){const pad=Math.max(Math.abs(max)*.1,1);max+=pad;min=min>=0?Math.max(0,min-pad):min-pad;}
 const rough=(max-min)/Math.max(1,count-1),magnitude=10**Math.floor(Math.log10(rough));
 const step=Math.max(1,[1,2,2.5,5,10].map(factor=>factor*magnitude).find(candidate=>candidate>=rough)!);
 const start=Math.floor(min/step)*step,end=Math.ceil(max/step)*step;
 const ticks:number[]=[];
 const steps=Math.round((end-start)/step);
 for(let index=0;index<=steps;index++)ticks.push(Number((start+index*step).toPrecision(12)));
 return {domain:[ticks[0],ticks.at(-1)!],ticks};
}

/** The axis of a path towards `target`, from zero: round ticks, then the target itself. A path that ends a little over
 * the target (4.01 of 4) does not open another step above it; one that goes well past keeps round ticks to its end.
 * Units can be fractions, so the steps may be too. */
export function targetAxis(values:readonly number[],target:number,count=5):{domain:[number,number];ticks:number[]}{
 const top=Math.max(target,...values.filter(Number.isFinite)),reach=top<=target*1.1?target:top;
 const rough=reach/Math.max(1,count-1),magnitude=10**Math.floor(Math.log10(rough));
 const step=[1,2,2.5,5,10].map(factor=>factor*magnitude).find(candidate=>candidate>=rough*(1-1e-9))!;
 const ticks=[target];
 for(let index=0;index*step<=reach*(1+1e-9);index++){const tick=Number((index*step).toPrecision(12));if(Math.abs(tick-target)>=step*.499)ticks.push(tick);}
 ticks.sort((a,b)=>a-b);
 return {domain:[0,Math.max(top,ticks.at(-1)!)],ticks};
}

// A value axis that starts exactly at `floor` (the value a chart's main line opens on), so that line begins in the
// bottom-left corner. Round ticks continue above it, none closer than half a step to the floor. A line that falls
// below the floor lowers the axis to its lowest value, so every line is shown in full.
export function flooredAxis(values:readonly number[],floor:number,count=5):{domain:[number,number];ticks:number[]}{
 if(!Number.isFinite(floor))return niceAxis(values,count);
 floor=values.reduce((lowest,value)=>Number.isFinite(value)&&value<lowest?value:lowest,floor);
 const nice=niceAxis([floor,...values.filter(value=>Number.isFinite(value)&&value>floor)],count);
 const step=nice.ticks.length>1?nice.ticks[1]-nice.ticks[0]:1;
 const above=nice.ticks.filter(tick=>tick-floor>=step/2);
 const top=above.at(-1)??floor+step;
 return {domain:[floor,top],ticks:[floor,...(above.length?above:[top])]};
}

const day=86_400_000;
/** The days a time axis labels between `start` and `end` (timestamps): at most `count`, evenly spread from the first
 * day to the last and each a whole day, so no two fall on the same date or crowd one edge. (Left to itself the chart
 * library labels the first day and then the next round number of milliseconds, which may be the day after.) */
export function evenTimeTicks(start:number,end:number,count:number):number[]{
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return Number.isFinite(start)?[start]:[];
 const steps=Math.max(1,Math.min(Math.floor(count)-1,Math.floor((end-start)/day)));
 const ticks=Array.from({length:steps+1},(_,index)=>index===steps?end:start+Math.round((end-start)*index/steps/day)*day);
 return [...new Set(ticks)];
}

// Where each line's end label sits on the value axis: at its last value, pushed apart so no two are closer than
// `gap` (a value distance), and kept inside the axis. Labels keep the order of their values.
export function spreadLabels<T extends {value:number}>(items:readonly T[],domain:[number,number],gap:number):(T&{at:number})[]{
 const sorted=[...items].sort((a,b)=>b.value-a.value).map(item=>({...item,at:Math.min(domain[1],Math.max(domain[0],item.value))}));
 for(let index=1;index<sorted.length;index++)sorted[index].at=Math.min(sorted[index].at,sorted[index-1].at-gap);
 const last=sorted.length-1;
 if(last>=0&&sorted[last].at<domain[0]){
  sorted[last].at=domain[0];
  for(let index=last-1;index>=0;index--)sorted[index].at=Math.max(sorted[index].at,sorted[index+1].at+gap);
 }
 return sorted;
}
