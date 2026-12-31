import { timingSafeEqual } from 'node:crypto';
import { reportError } from '@/lib/monitoring';
import { serviceDatabase } from '@/lib/service-role';
import { answerCallback, deliverTelegramMessage, telegramConfig } from '@/lib/telegram';
import { handleTelegramUpdate, type TelegramUpdate } from '@/lib/telegram-bot';
import { handleOnce, type Handled } from '@/lib/telegram-bot/updates';
export const maxDuration=30;
// Telegram retries an update until it gets a 2xx, so only database failures answer with an error.
export async function POST(req:Request){
 const config=telegramConfig();
 if(!config)return new Response(null,{status:503});
 const provided=req.headers.get('x-telegram-bot-api-secret-token')??'';
 if(Buffer.byteLength(provided)!==Buffer.byteLength(config.webhookSecret)||!timingSafeEqual(Buffer.from(provided),Buffer.from(config.webhookSecret)))return new Response(null,{status:401});
 const db=serviceDatabase();
 if(!db)return new Response(null,{status:503});
 let update:TelegramUpdate;
 try{update=await req.json() as TelegramUpdate;}catch{return new Response(null,{status:200});}
 // An update Telegram delivers again is answered without being handled twice (lib/telegram-bot/updates.ts).
 let result:Handled;
 try{result=await handleOnce(db,update,handleTelegramUpdate);}
 catch(error){
  // Nothing was handled and the update was given back: Telegram retries it, so the alert is deduplicated per failure (lib/monitoring.ts).
  await reportError('telegram-webhook',error,{route:'/api/telegram/webhook',status:503},{alert:true});
  return new Response(null,{status:503});
 }
 // Another delivery of this update is at work, or died within the last minute: Telegram is asked to come back. Not a failure, so no alert.
 if(result.status==='busy')return new Response(null,{status:503,headers:{'Retry-After':'60'}});
 // From here the update is handled, so the answer is 200 whatever Telegram does with the replies: sending never throws.
 if(result.status==='seen'){
  if(update.callback_query?.id)await answerCallback(update.callback_query.id,config);
  return new Response(null,{status:200});
 }
 const outcome=result.outcome;
 if(outcome.callbackId)await answerCallback(outcome.callbackId,config);
 let failed=0;
 for(const reply of outcome.replies)if(await deliverTelegramMessage(reply,config)==='failed')failed++;
 // A reply Telegram would not take is not retried (the update was handled), but it is counted: only numbers travel, never a chat or its text.
 if(failed)await reportError('telegram-webhook',Object.assign(new Error('Telegram did not accept every reply.'),{name:'TelegramSendError',stack:''}),{route:'/api/telegram/webhook',status:200,counts:{failed,replies:outcome.replies.length}},{alert:'repeated'});
 return new Response(null,{status:200});
}
