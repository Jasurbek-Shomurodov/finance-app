// The blocks of the report picture below its header: the figures with their icons, a budget bar, the
// Sankey of where money went, and small cards such as a savings goal or the month-end forecast. Each draws itself
// from `top` and returns where it ends; every text arrives translated and formatted.
import {at,badge,box,color,content,fitted,icon,left,oneLine,progress,right,text,tone,wrapText,type CardTone,type Draw} from './report-card-kit';
import type {CardIcon} from './report-card-icons';
export type CardTile={label:string;value:string;detail?:string;tone?:CardTone;icon?:CardIcon};
/** A bar filled to `share` of a whole, such as the month's budget spent: what is left beside the title, and under the
 * bar the `total` and a `note`, such as what can be spent a day. */
export type CardMeter={title:string;total:string;remaining:string;share:number;tone?:CardTone;note?:string};
/** A Sankey of where money went: the sources on the left (each income, and what came from savings) into one total, out
 * to each target on the right, with bars and flows as wide as their amounts. Every node names itself and its amount, so
 * colour is never the only key; `total` names the middle bar. */
export type FlowNode={label:string;value:string;amount:number;color:string;detail?:string;icon?:CardIcon};
export type CardFlow={kind:'flow';title:string;sources:FlowNode[];targets:FlowNode[];total?:{label:string;value:string}};
/** A small card with a title and an icon: a status in large type (`lead`), a figure, a bar and a note, each when given. */
export type CardPanel={title:string;icon:CardIcon;lead?:string;leadTone?:CardTone;label?:string;value?:string;detail?:string;share?:number;note?:string;noteTone?:CardTone};
const gap=16,cardTitle=25;

/** The figures in one card, a hairline between them: three to a row, or two when there are four, so none is left alone
 * on a row. Each is an icon and its label, the figure under them and a line of detail. */
export function figureCards(draw:Draw,items:CardTile[],top:number){
 const perRow=items.length===4?2:Math.min(3,items.length),width=content/perRow,part:Draw={svg:[],measure:draw.measure};
 let y=top;
 for(let index=0;index<items.length;index+=perRow){
  // A detail too long for its column takes a second line rather than being cut.
  const row=items.slice(index,index+perRow).map(tile=>({tile,details:tile.detail?wrapText(tile.detail,width-52,19,draw.measure,{limit:2}):[]}));
  const height=108+Math.max(...row.map(item=>item.details.length))*28+(row.some(item=>item.details.length)?4:0);
  if(index)part.svg.push(`<rect x="${left+24}" y="${at(y)}" width="${content-48}" height="1.5" fill="${color.rule}"/>`);
  row.forEach(({tile,details},column)=>{
   const x=left+column*width+26,room=width-52;
   if(column)part.svg.push(`<rect x="${at(left+column*width)}" y="${at(y+22)}" width="1.5" height="${height-44}" fill="${color.rule}"/>`);
   icon(part,tile.icon??'wallet',{x:x+12,y:y+35},24,color.iconInk);
   text(part,x+34,y+42,oneLine(part,tile.label,room-34,20),{size:20,fill:color.muted});
   text(part,x,y+88,tile.value,{size:fitted(part,tile.value,36,room),fill:color.ink,bold:true});
   details.forEach((line,number)=>text(part,x,y+118+number*28,line,{size:19,fill:tone(tile.tone,color.muted)}));
  });
  y+=height;
 }
 // The card lies behind its figures.
 box(draw,{x:left,y:top,width:content,height:y-top});
 draw.svg.push(...part.svg);
 return y;
}

export function meter(draw:Draw,item:CardMeter,top:number){
 const inner=left+28,width=content-56,height=150;
 box(draw,{x:left,y:top,width:content,height});
 text(draw,inner,top+50,item.title,{size:cardTitle,fill:color.ink,bold:true});
 text(draw,inner+width,top+50,item.remaining,{size:cardTitle,fill:tone(item.tone,color.good),bold:true,anchor:'end'});
 progress(draw,{x:inner,y:top+72,width,height:16},item.share,tone(item.tone,color.good));
 const totalWidth=draw.measure(item.total,21);
 text(draw,inner,top+122,item.total,{size:21,fill:color.muted});
 if(item.note)text(draw,inner+width,top+122,oneLine(draw,item.note,width-totalWidth-24,21),{size:21,fill:color.muted,anchor:'end'});
 return top+height;
}

const ribbon=(x0:number,y0:number,x1:number,y1:number,height:number)=>{
 const middle=at((x0+x1)/2);
 return `M${at(x0)},${at(y0)} C${middle},${at(y0)} ${middle},${at(y1)} ${at(x1)},${at(y1)} L${at(x1)},${at(y1+height)} C${middle},${at(y1+height)} ${middle},${at(y0+height)} ${at(x0)},${at(y0+height)} Z`;
};
// The app's own Sankey: income sources as bars on the left flowing into one total bar, and out of it to a bar for each
// target on the right, every bar as tall as its amount. Sources are named to the left of their bars, targets to the right.
const bar=14,flowGap=8,flowHeight=400,sourceLabel=170,sourceSlot=64,targetSlot=(node:FlowNode)=>node.detail?56:42,totalHead=58;
type Slot={node:FlowNode;top:number;slot:number;h:number};
/** One side's bars down the plot, each in a slot at least as tall as its label, the side centred on `body`. */
function side(nodes:FlowNode[],scale:number,least:(node:FlowNode)=>number){
 let y=0;
 const slots=nodes.map(node=>{const h=Math.max(3,node.amount*scale),slot:Slot={node,top:y,slot:Math.max(h,least(node)),h};y+=slot.slot+flowGap;return slot;});
 return {slots,height:Math.max(0,y-flowGap)};
}
function sourceLabels(draw:Draw,{node,top,slot}:Slot,x:number){
 const middle=top+slot/2;
 text(draw,x,middle-6,oneLine(draw,node.label,sourceLabel,20),{size:20,fill:color.muted,anchor:'end'});
 text(draw,x,middle+22,node.value,{size:fitted(draw,node.value,24,sourceLabel),fill:color.ink,bold:true,anchor:'end'});
}
function targetLabels(draw:Draw,{node,top,slot}:Slot,x:number,width:number){
 const middle=top+slot/2,textX=x+48,room=x+width-textX,valueWidth=draw.measure(node.value,21,true),line=middle+(node.detail?-4:8);
 badge(draw,node.icon??'tag',{x:x+20,y:middle},20,node.color);
 text(draw,textX,line,oneLine(draw,node.label,room-valueWidth-12,21),{size:21,fill:color.ink});
 text(draw,x+width,line,node.value,{size:21,fill:color.ink,bold:true,anchor:'end'});
 if(node.detail)text(draw,textX,middle+22,oneLine(draw,node.detail,room,17),{size:17,fill:color.muted});
}
export function flowCard(draw:Draw,chart:CardFlow,top:number){
 const inner=left+28,innerRight=right-28,leftBar=inner+sourceLabel+12,rightBar=left+content*0.6,mid=(leftBar+bar+rightBar)/2-bar/2;
 const sums=[chart.sources,chart.targets].map(nodes=>nodes.reduce((sum,node)=>sum+node.amount,0)),most=Math.max(...sums,1);
 const count=Math.max(chart.sources.length,chart.targets.length),scale=(flowHeight-(count-1)*flowGap)/most;
 const sides=[side(chart.sources,scale,()=>sourceSlot),side(chart.targets,scale,targetSlot)];
 const body=Math.max(most*scale,...sides.map(item=>item.height)),midHeight=most*scale;
 // The total's name and amount sit above its bar, and need their own room only when the bar starts near the top.
 const plotTop=top+84+Math.max(0,totalHead-(body-midHeight)/2),midTop=plotTop+(body-midHeight)/2,bottom=plotTop+body+28;
 box(draw,{x:left,y:top,width:content,height:bottom-top});
 text(draw,inner,top+52,chart.title,{size:cardTitle,fill:color.ink,bold:true});
 // Flows first, so the bars and labels lie over them; each meets the total stacked in order, centred on it.
 const bars:string[]=[];
 sides.forEach(({slots,height},column)=>{
  const offset=plotTop+(body-height)/2;let stack=midTop+(midHeight-sums[column]*scale)/2;
  for(const item of slots){
   const barTop=offset+item.top+(item.slot-item.h)/2,h=item.node.amount*scale,x=column?rightBar:leftBar;
   const path=column?ribbon(mid+bar,stack,rightBar,barTop,h):ribbon(leftBar+bar,barTop,mid,stack,h);
   draw.svg.push(`<path d="${path}" fill="${item.node.color}" fill-opacity="0.3"/>`);
   bars.push(`<rect x="${at(x)}" y="${at(barTop)}" width="${bar}" height="${at(item.h)}" rx="4" fill="${item.node.color}"/>`);
   stack+=h;
  }
 });
 draw.svg.push(...bars,`<rect x="${at(mid)}" y="${at(midTop)}" width="${bar}" height="${at(Math.max(3,midHeight))}" rx="4" fill="${color.header}"/>`);
 if(chart.total){
  text(draw,mid+bar/2,midTop-34,chart.total.label,{size:19,fill:color.muted,anchor:'middle'});
  text(draw,mid+bar/2,midTop-10,chart.total.value,{size:23,fill:color.ink,bold:true,anchor:'middle'});
 }
 for(const slot of sides[0].slots)sourceLabels(draw,{...slot,top:plotTop+(body-sides[0].height)/2+slot.top},leftBar-12);
 for(const slot of sides[1].slots)targetLabels(draw,{...slot,top:plotTop+(body-sides[1].height)/2+slot.top},rightBar+bar+10,innerRight-rightBar-bar-10);
 return bottom;
}

/** The lines of one small card, top to bottom, at `x` with `width` to fill; returns where it ends. */
function panelBody(draw:Draw,panel:CardPanel,x:number,width:number,top:number){
 let y=top;
 if(panel.lead){text(draw,x,y+40,panel.lead,{size:fitted(draw,panel.lead,38,width),fill:tone(panel.leadTone,color.ink),bold:true});y+=60;}
 if(panel.label){text(draw,x,y+28,oneLine(draw,panel.label,width,22),{size:22,fill:color.muted});y+=40;}
 if(panel.value){text(draw,x,y+44,panel.value,{size:fitted(draw,panel.value,42,width),fill:color.ink,bold:true});y+=58;}
 if(panel.detail){text(draw,x,y+24,oneLine(draw,panel.detail,width,21),{size:21,fill:color.muted});y+=38;}
 if(panel.share!==undefined){progress(draw,{x,y:y+6,width},panel.share,tone(panel.noteTone,color.good));y+=34;}
 if(panel.note){text(draw,x,y+22,oneLine(draw,panel.note,width,21),{size:21,fill:tone(panel.noteTone,color.muted)});y+=34;}
 return y;
}
/** Small cards, two to a row, each as tall as the tallest beside it. */
export function panels(draw:Draw,items:CardPanel[],top:number){
 let y=top;
 for(let index=0;index<items.length;index+=2){
  const row=items.slice(index,index+2),width=(content-gap*(row.length-1))/row.length;
  // Measured once without drawing, to size the row.
  const height=Math.max(...row.map(panel=>panelBody({svg:[],measure:draw.measure},panel,0,width-52,y+76)))-y+20;
  row.forEach((panel,column)=>{
   const x=left+column*(width+gap);
   box(draw,{x,y,width,height});
   const titles=wrapText(panel.title,width-52-60,cardTitle,draw.measure,{limit:1,bold:true});
   text(draw,x+26,y+52,titles[0]??'',{size:cardTitle,fill:color.ink,bold:true});
   badge(draw,panel.icon,{x:x+width-26-24,y:y+26+22},24);
   panelBody(draw,panel,x+26,width-52,y+76);
  });
  y+=height+gap;
 }
 return y-gap;
}
