// The picture the scheduled Telegram messages are sent as: a dark green Hoggish header holding the period, the greeting
// and the report's one large figure, over a cream card with the figures, what happened yesterday, a budget bar, the
// Sankey of where money went, small cards and a list of rows, drawn as SVG. The digest, the weekly recap and the monthly
// report are all this one card. Pure; lib/report-card-render.ts turns it into a PNG. Every text arrives already
// translated and formatted, so the card only lays it out.
import {pdfUnsupportedLanguages} from './languages';
import type {Language} from './i18n';
import {badge,box,cardWidth,color,content,drawable,estimateWidth,left,margin,oneLine,progress,text,tone,wrapText,type CardTone,type Draw,type Measure} from './report-card-kit';
import {header,type CardHero} from './report-card-header';
import type {CardIcon} from './report-card-icons';
import {figureCards,flowCard,meter,panels,type CardFlow,type CardMeter,type CardPanel,type CardTile} from './report-card-parts';
export {cardWidth,drawable,escapeXml,estimateWidth,wrapText,type CardTone,type Measure} from './report-card-kit';
export type {CardHero,CardSpark} from './report-card-header';
export type {CardFlow,CardMeter,CardPanel,CardTile,FlowNode} from './report-card-parts';
/** One row of a list: a name and its amount, a line of detail under the name, and an icon in `color` before it. With
 * `share` (0 to 1) the row draws a bar that long in place of the detail line, and the detail reads at the bar's end. */
export type CardRow={label:string;value:string;detail?:string;tone?:CardTone;detailTone?:CardTone;icon?:CardIcon;color?:string;share?:number};
export type CardSection={title?:string;tone?:CardTone;rows:CardRow[]};
/** Rows in one card under its title, with a summary beside the title; `empty` reads in their place when there are none. */
export type CardList={title?:string;aside?:string;sections:CardSection[];empty?:string};
export type CardChart=CardFlow;
export type ReportCard={
 /** The greeting in the header. */
 title:string;
 /** The period the card covers, in the header's corner, such as "19 October 2026". */
 period?:string;
 hero?:CardHero;
 /** Figures with an icon, in one card. */
 figures?:CardTile[];
 /** What just happened, such as yesterday's transactions, right under the figures. */
 activity?:CardList;
 meter?:CardMeter;charts?:CardChart[];panels?:CardPanel[];
 /** The closing list, such as the upcoming payments or the month's top categories. */
 list?:CardList;
 /** Sentences under the cards, such as "Goals moved forward: 2". */
 lines?:string[];
 footer?:string;
};
/** The card is drawn with the app's bundled Noto Sans (public/fonts), the same font as the PDF reports, so it covers the
 * same scripts; the other languages keep the text message. */
export const cardLanguage=(language:Language)=>!pdfUnsupportedLanguages.includes(language);
const blockGap=20,overlap=28;
const heading=(draw:Draw,x:number,y:number,title:string,fill=color.muted)=>text(draw,x,y,title.toLocaleUpperCase(),{size:19,fill,bold:true,spacing:1.2});
/** One row from `y`; returns where it ends. */
function listRow(draw:Draw,row:CardRow,{x,width}:{x:number;width:number},y:number){
 const textX=x+(row.icon?60:0),end=x+width,valueWidth=draw.measure(row.value,25,true);
 const labels=wrapText(row.label,end-textX-valueWidth-24,25,draw.measure,{limit:row.icon?1:2});
 let bottom=y+16;
 labels.forEach((line,number)=>text(draw,textX,bottom+28+number*34,line,{size:25,fill:color.ink}));
 text(draw,end,bottom+28,row.value,{size:25,fill:tone(row.tone,color.ink),bold:true,anchor:'end'});
 bottom+=labels.length*34;
 if(row.share!==undefined){
  progress(draw,{x:textX,y:bottom+6,width:end-textX-(row.detail?84:0),height:8},row.share,row.color??color.good);
  if(row.detail)text(draw,end,bottom+17,row.detail,{size:19,fill:color.muted,anchor:'end'});
  bottom+=24;
 }else if(row.detail){text(draw,textX,bottom+20,oneLine(draw,row.detail,end-textX,20),{size:20,fill:tone(row.detailTone,color.muted)});bottom+=28;}
 bottom+=16;
 if(row.icon)badge(draw,row.icon,{x:x+22,y:(y+bottom)/2},22,row.color);
 return bottom;
}
/** A list in one card under its title: each section's rows, a hairline between them. */
function listCard(draw:Draw,item:CardList,top:number){
 const inner=left+28,width=content-56,part:Draw={svg:[],measure:draw.measure};
 const shown=item.sections.filter(section=>section.rows.length);
 let y=top+(item.title?80:20);
 if(item.title){
  text(part,inner,top+52,item.title,{size:25,fill:color.ink,bold:true});
  if(item.aside)text(part,inner+width,top+52,oneLine(part,item.aside,width-draw.measure(item.title,25,true)-28,22),{size:22,fill:color.muted,anchor:'end'});
 }
 if(!shown.length&&item.empty)for(const line of wrapText(item.empty,width,23,draw.measure,{limit:2})){text(part,inner,y+22,line,{size:23,fill:color.muted});y+=34;}
 shown.forEach((section,sectionIndex)=>{
  if(sectionIndex)y+=20;
  if(section.title){heading(part,inner,y+20,section.title,tone(section.tone,color.muted));y+=30;}
  section.rows.forEach((row,rowIndex)=>{
   if(rowIndex)part.svg.push(`<rect x="${inner}" y="${y}" width="${width}" height="1.5" fill="${color.rule}"/>`);
   y=listRow(part,row,{x:inner,width},y);
  });
 });
 const bottom=y+(shown.length?8:20);
 box(draw,{x:left,y:top,width:content,height:bottom-top});
 draw.svg.push(...part.svg);
 return bottom;
}
const listed=(item:CardList|undefined):item is CardList=>!!item&&(item.sections.some(section=>section.rows.length)||!!item.empty);
/** The cards under the header, each when given; returns where they end. */
function drawBlocks(draw:Draw,card:ReportCard,top:number){
 let y=top;
 if(card.figures?.length)y=figureCards(draw,card.figures,y)+blockGap;
 if(listed(card.activity))y=listCard(draw,card.activity,y)+blockGap;
 if(card.meter)y=meter(draw,card.meter,y)+blockGap;
 for(const chart of card.charts??[])y=flowCard(draw,chart,y)+blockGap;
 if(card.panels?.length)y=panels(draw,card.panels,y)+blockGap;
 if(listed(card.list))y=listCard(draw,card.list,y)+blockGap;
 return y;
}
/** The sentences and the footer at the end of the card; returns where they end. */
function drawTail(draw:Draw,card:ReportCard,top:number){
 let y=top;
 for(const sentence of card.lines??[])for(const [number,line] of wrapText(sentence,content-28,25,draw.measure,{limit:4}).entries()){
  if(!number)draw.svg.push(`<circle cx="${left+7}" cy="${y+21}" r="6" fill="${color.good}"/>`);
  text(draw,left+28,y+30,line,{size:25,fill:color.ink});y+=38;
 }
 if(card.lines?.length)y+=blockGap;
 if(card.footer){text(draw,left,y+20,oneLine(draw,card.footer,content,20),{size:20,fill:color.muted});y+=40;}
 return y;
}
/** The card as an SVG document, `cardWidth` pixels wide and as tall as its content. */
export function reportCardSvg(card:ReportCard,measureWith:Measure=estimateWidth):string{
 const measure:Measure=(value,size,bold)=>measureWith(drawable(value),size,bold);
 const draw:Draw={svg:[],measure},band:Draw={svg:[],measure},width=cardWidth-margin*2;
 // The cream card rises over the foot of the band.
 const cardTop=header(band,card,margin)+26,start=cardTop+36;
 const blocks=drawBlocks(draw,card,start),bottom=Math.max(drawTail(draw,card,blocks),start+24)+12,height=bottom+margin;
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${cardWidth}" height="${height}" viewBox="0 0 ${cardWidth} ${height}">
<rect width="${cardWidth}" height="${height}" fill="${color.page}"/>
<g font-family="Noto Sans">
<rect x="${margin}" y="${margin}" width="${width}" height="${cardTop+overlap+28-margin}" rx="28" fill="${color.header}"/>
${band.svg.join('\n')}
<rect x="${margin}" y="${cardTop}" width="${width}" height="${bottom-cardTop}" rx="28" fill="${color.card}"/>
${draw.svg.join('\n')}
</g></svg>`;
}
