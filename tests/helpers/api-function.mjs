import {loadTS} from './load-ts.mjs';
import {z} from 'zod';
// Routes compiled without their imports get a silent notification hook, and reads leave records undated (no rate feed).
const {workspaceOwner,personalRequest}=loadTS('lib/household.ts');
const {readAllPages,pagePath}=loadTS('lib/owner-rows.ts');
// The records route names a refused account deletion with these.
const {blockersFrom,linkedAccountMessage,linkedRecordMessage}=loadTS('lib/account-deletion.ts');
const {decimalSum,decimalTotalEquals}=loadTS('lib/decimal-amounts.ts');
const {scheduleIn}=loadTS('lib/schedule-amounts.ts');
const validators={z,scheduleIn,decimalSum,decimalTotalEquals,workspaceOwner,personalRequest,blockersFrom,linkedAccountMessage,linkedRecordMessage,...loadTS('lib/api-route.ts'),readAllPages,pagePath,rateLimited:async()=>false,limits:loadTS('lib/rate-limit.ts').limits,...loadTS('lib/api-validation.ts'),...(({recordSchema,recordIssueMessage})=>({recordSchema,recordIssueMessage}))(loadTS('lib/record-schema.ts')),planningSchemas:loadTS('lib/planning-schemas.ts').planningSchemas,queueMilestoneCheck:()=>{},withViewerDayRates:async data=>data,preferredCurrencies:async()=>[],depositForecasts:async()=>[],keepDayRates:async()=>{},keptDayRate:(deps,fallback)=>fallback,depositToday:loadTS('lib/deposit-interest.ts').depositToday,interestKinds:loadTS('lib/finance.ts').interestKinds,interestCompounding:loadTS('lib/finance.ts').interestCompounding};
// Compatibility for older route tests with explicit injected dependencies.
// New tests should use loadTS so the real import graph is tested directly.
export function apiFunction(...args){const names=Object.keys(validators).filter(name=>!args.slice(0,-1).includes(name));return new Function(...names,...args).bind(null,...names.map(name=>validators[name]));}
