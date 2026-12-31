import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadTS} from './helpers/load-ts.mjs';

// The firewall rule in vercel.json runs before the app, so it is checked here the way Vercel reads it: `src` is a
// regular expression on the path, and the header value has to match the whole user agent.
const {routes}=JSON.parse(fs.readFileSync('vercel.json','utf8'));
const {privatePaths}=loadTS('app/robots.ts');
const refused=(path,agent)=>routes.some(({src,has,mitigate})=>mitigate?.action==='deny'&&new RegExp(src).test(path)
 &&has.every(({type,key,value})=>type==='header'&&key==='user-agent'&&new RegExp(`^(?:${value})$`).test(agent)));

const publicPaths=['/','/privacy','/terms'];
// The API answers machines (cron, Telegram, connected apps) and checks its own secrets, so the rule leaves it alone.
const privateScreens=privatePaths.filter(path=>path!=='/api/');
const machinePaths=['/api/mcp/token','/api/cron/exchange-rates','/mcp','/.well-known/oauth-protected-resource/mcp','/robots.txt'];

const crawlers={
 GPTBot:'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.4; +https://openai.com/gptbot)',
 ClaudeBot:'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
 'meta-externalagent':'meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)',
 CCBot:'CCBot/2.0 (https://commoncrawl.org/faq/)',
 AhrefsBot:'Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)',
 SemrushBot:'Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)',
 // The rest of the rule's names, each in the common "compatible" form.
 ...Object.fromEntries(['anthropic-ai','Meta-ExternalAgent','FacebookBot','Bytespider','TikTokSpider','Amazonbot','Google-CloudVertexBot','Reflectionbot','cohere-training-data-crawler','AI2Bot','Ai2Bot-Dolma','Diffbot','MJ12bot','DotBot','BLEXBot','DataForSeoBot','Barkrowler','omgili','ImagesiftBot','Timpibot']
  .map(name=>[name,`Mozilla/5.0 (compatible; ${name}/1.0)`])),
};
const welcome={
 'iPhone Safari':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
 Googlebot:'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
 bingbot:'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36',
 YandexBot:'Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)',
 'OAI-SearchBot':'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)',
 'ChatGPT-User':'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ChatGPT-User/1.0; +https://openai.com/bot)',
 PerplexityBot:'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
 'Claude-User':'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)',
 facebookexternalhit:'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
 TelegramBot:'TelegramBot (like TwitterBot)',
 'vercel-cron':'vercel-cron/1.0',
};

test('every name in the rule has a sample crawler here, so a misspelled or dropped name is noticed',()=>{
 const names=routes.flatMap(({has})=>has.flatMap(({value})=>value.match(/\((.*)\)/)[1].split('|')));
 assert.equal(names.length,24);
 for(const name of names)assert.ok(Object.values(crawlers).some(agent=>new RegExp(name).test(agent)),`${name} has a sample`);
});

test('named AI and SEO crawlers are refused on every private path, and on what is under it',()=>{
 for(const [name,agent] of Object.entries(crawlers))for(const path of privateScreens){
  assert.ok(refused(path,agent),`${name} is refused on ${path}: add a new private path to the rule in vercel.json`);
  assert.ok(refused(path.replace(/\/$/,'')+'/page',agent),`${name} is refused under ${path}`);
 }
});

test('the landing page and the legal pages stay open to those crawlers',()=>{
 for(const [name,agent] of Object.entries(crawlers))for(const path of publicPaths)assert.ok(!refused(path,agent),`${name} may read ${path}`);
});

test('people, search engines, link previews and assistants acting for a person are never refused',()=>{
 for(const [name,agent] of Object.entries(welcome))for(const path of [...publicPaths,...privateScreens])assert.ok(!refused(path,agent),`${name} may open ${path}`);
});

test('nobody is refused on the API, the MCP server, its discovery page or robots.txt',()=>{
 for(const [name,agent] of Object.entries({...crawlers,...welcome}))for(const path of machinePaths)assert.ok(!refused(path,agent),`${name} may reach ${path}`);
});
