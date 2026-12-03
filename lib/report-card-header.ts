// The dark green band every report picture opens with: the Hoggish mark and the period, the greeting, and the report's
// one large figure with how it compares, beside a bar for each day's spending. Pure; every text arrives translated and
// formatted.
import {at,color,content,fitted,icon,left,oneLine,right,text,wrapText,type Draw} from './report-card-kit';
/** A small bar for each value, such as each day's spending this month; `highlight` is the bar drawn solid (yesterday),
 * and `caption` reads over the bars. */
export type CardSpark={values:number[];highlight?:number;caption?:string};
/** One large figure; `direction` puts an arrow before its detail, such as spending up or down on last month. */
export type CardHero={label:string;value:string;detail?:string;direction?:'up'|'down';spark?:CardSpark};
export type CardHeader={title:string;period?:string;hero?:CardHero};
const sparkWidth=300,sparkHeight=66,heroSize=92;
/** The mark on the left and the period the report covers on the right. */
function brand(draw:Draw,period:string|undefined,top:number){
 draw.svg.push(`<rect x="${left}" y="${top+30}" width="44" height="44" rx="11" fill="none" stroke="${color.brand}" stroke-width="3"/>`);
 text(draw,left+22,top+63,'H',{size:29,fill:color.brand,bold:true,anchor:'middle'});
 text(draw,left+60,top+63,'HOGGISH',{size:28,fill:color.brand,bold:true,spacing:4});
 if(!period)return;
 // A long period, such as a week's two dates, shrinks rather than running into the mark.
 const label=period.toLocaleUpperCase(),size=fitted(draw,label,22,content-320),width=draw.measure(label,size,true)+[...label].length*1.2;
 text(draw,right,top+60,label,{size,fill:color.onDark,bold:true,anchor:'end',spacing:1.2});
 icon(draw,'calendar',{x:right-width-22,y:top+52},24,color.onDark);
}
function spark(draw:Draw,item:CardSpark,bottom:number){
 const count=item.values.length,most=Math.max(...item.values,0),slot=Math.min(18,sparkWidth/count),width=Math.max(3,slot-4);
 item.values.forEach((value,index)=>{
  const height=most>0?Math.max(3,value/most*sparkHeight):3,x=right-(count-index)*slot+slot-width;
  draw.svg.push(`<rect x="${at(x)}" y="${at(bottom-height)}" width="${at(width)}" height="${at(height)}" rx="${at(Math.min(3,width/2))}" fill="${color.brand}"${index===item.highlight?'':' fill-opacity="0.38"'}/>`);
 });
}
/** The large figure under the greeting; returns where it ends. The bars are left out when the figure needs their room. */
function hero(draw:Draw,item:CardHero,top:number){
 const bars=item.spark&&item.spark.values.length>=3&&item.spark.values.some(value=>value>0)&&draw.measure(item.value,heroSize,true)<=content-sparkWidth-48?item.spark:undefined;
 text(draw,left,top+44,item.label,{size:23,fill:color.mutedOnDark});
 text(draw,left,top+134,item.value,{size:fitted(draw,item.value,heroSize,content),fill:color.onDark,bold:true});
 if(bars)spark(draw,bars,top+134);
 // The bars' caption reads over them, level with the figure's label.
 if(bars?.caption)text(draw,right,top+44,bars.caption,{size:21,fill:color.mutedOnDark,anchor:'end'});
 if(!item.detail)return top+150;
 let x=left;
 if(item.direction){
  // Spending more or less is stated plainly, never coloured as good or bad news: the arrow only says which way.
  draw.svg.push(`<circle cx="${x+17}" cy="${top+178}" r="17" fill="${color.washOnDark}"/>`);
  icon(draw,item.direction==='up'?'arrowUp':'arrowDown',{x:x+17,y:top+178},20,color.onDark);
  x+=46;
 }
 text(draw,x,top+186,oneLine(draw,item.detail,right-x,23),{size:23,fill:color.mutedOnDark});
 return top+202;
}
/** Draws the band's contents from `top` and returns where they end; the caller draws the band behind them. */
export function header(draw:Draw,card:CardHeader,top:number){
 brand(draw,card.period,top);
 const titles=wrapText(card.title,content,34,draw.measure,{limit:2,bold:true});
 titles.forEach((line,number)=>text(draw,left,top+132+number*44,line,{size:34,fill:color.onDark,bold:true}));
 const bottom=top+132+(titles.length-1)*44;
 return card.hero?hero(draw,card.hero,bottom+6):bottom+22;
}
