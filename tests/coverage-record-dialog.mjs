import test from 'node:test';
import assert from 'node:assert/strict';
import {createRenderer,hostModule,language,text,byText,byType,event} from './helpers/component-tree.mjs';
import {loadTS} from './helpers/load-ts.mjs';

const {formatMoney}=loadTS('lib/format.ts');
const finance=loadTS('lib/finance.ts');
const now=new Date('2026-09-30T07:00:00Z');// 30 September 2026 in Tashkent
const stubs=['grouped-picker','loading-placeholder','form-footer','schedule-fields','error-popup','amount-currency-fields','currency-select','currency-value','record-icon','date-picker','formatted-number-input','confirm-dialog','info-hint','segmented'].map(name=>'@/components/presentation-foundation/'+name);
const components=['record-edit-history','cash-investment-option','investment-tracker','investment-tracker-lazy','payments/payment-form','income-record-form','cash-account-field','instrument-picker','record-name-input','business-profile-fields','ui/tabs','ui/button','ui/native-select','ui/dialog','ui/switch'].map(name=>'@/components/'+name);

const record=(id,kind,extra={})=>({id,name:id,kind,amount:100,quantity:1,cost:0,rate:0,currency:'USD',frequency:'Once',date:'2026-09-15',notes:'',...extra});
// A new loan, debt or money lent opens the Add loan or debt flow; a draft saved once (it has a revision) is edited in the
// dialog's loan form like a saved one, so these form tests start from one.
const draft=(id,kind,extra={})=>record(id,kind,{revision:1,...extra});
const planning=(data={},state={})=>({loading:false,error:'',...state,data:{records:[],categories:[],holdingAccounts:[],...data}});

function dialog(t,start,props={}){
 if(!t.dateMocked){t.mock.timers.enable({apis:['Date'],now});t.dateMocked=true;}
 globalThis.window={addEventListener(){},removeEventListener(){}};t.after(()=>{delete globalThis.window;});
 const r=createRenderer(),saves=[],fetches=[],debtPayments=[],navigations=[],state={};
 const {RecordDialog}=r.load('components/record-dialog.tsx',{
  ...Object.fromEntries([...stubs,...components,'lucide-react'].map(name=>[name,hostModule()])),
  'next/link':{__esModule:true,default:'Link'},
  '@/components/language-provider':language('en'),
 });
 const settings={currencies:['USD','EUR'],household:null,busy:false,rows:[],save:e=>{e.preventDefault?.();saves.push(state.editing);},editingCashFlow:false,recordKinds:finance.assets,demo:false,summary:[],availableBusinesses:[],money:(amount,currency)=>formatMoney(amount,currency,'en'),fetchingPrice:false,fetchPrice:next=>fetches.push(next??true),priceMessage:'',error:'',planning:planning(),navigate:path=>navigations.push(path),...props};
 function Host(){
  const [editing,setEditing]=r.react.useState(start);
  state.editing=editing;
  // As in the workspace provider, a closed dialog is never a cash-flow one.
  return r.react.createElement(RecordDialog,{...settings,editingCashFlow:!!editing&&settings.editingCashFlow,editing,setEditing,field:(key,value)=>setEditing(current=>({...current,[key]:value}))});
 }
 r.render(r.react.createElement(Host));
 // A field's name is its label's first text, or the text beside a hinted label's ⓘ.
 const labelled=(name,type)=>{const label=r.find(node=>node.type==='label'&&(node.children[0]===name||(node.children[0]?.props?.className==='hinted-label-text'&&text(node.children[0])===name)));return type?r.find(byType(type),label):label;};
 const select=(...values)=>r.find(node=>node.type==='NativeSelect'&&values.every(value=>node.children.some(option=>option.type==='option'&&option.props.value===value)));
 return {r,state,settings,saves,fetches,debtPayments,navigations,labelled,select,
  title:()=>text(r.find(byType('DialogTitle')).children.filter(node=>node?.type!=='InfoHint')),hint:()=>text(r.find(byType('InfoHint'),r.find(byType('DialogTitle')))),description:()=>text(r.find(byType('DialogDescription'))),
  confirm:()=>r.find(node=>node.type==='ConfirmDialog')};
}

test('asset dialogs are titled and described by what they add',t=>{
 const cases=[
  [record('new-cash','Cash'),{},'Add account','Record an existing account balance. This adds to your assets; it does not record income or transfer money.'],
  [record('new-stock','Stock'),{},'Add holding','Record units you already own and their price. This adds a holding without withdrawing cash from an account.'],
  [record('new-home','Property'),{},'Add asset','Record the value of something you own. This adds to your assets; it does not record a purchase or withdraw cash.'],
  [record('home','Property'),{rows:[record('home','Property')]},'Edit record','Keep a current balance for this record.'],
  [record('planned','Property'),{planning:planning({records:[record('planned','Property')]})},'Edit record','Keep a current balance for this record.'],
 ];
 for(const [entry,props,title,description] of cases){
  const d=dialog(t,entry,props);
  assert.equal(d.title(),title);assert.equal(d.description(),description);
  assert.equal(d.r.find(byType('DialogContent')).props.className,'record-dialog');
 }
});

test('account mode titles, lending and debt records, and edited records use their own wording',t=>{
 const cases=[
  [record('dep','Deposit'),{accountMode:true,recordKinds:['Cash','Deposit']},'Add account'],
  [record('crypto','Crypto'),{accountMode:true},'Add holding'],
  [record('acc','Cash'),{accountMode:true,rows:[record('acc','Cash')]},'Edit record'],
 ];
 for(const [entry,props,title] of cases)assert.equal(dialog(t,entry,props).title(),title);
 // A new loan, debt or money lent is added in the Add loan or debt flow, described by its step.
 for(const kind of ['Money lent','Loan']){const added=dialog(t,record('new',kind));assert.deepEqual([added.title(),added.description()],['Add loan or debt','Kind'],kind);}
 const lent=dialog(t,draft('lent','Money lent'),{rows:[draft('lent','Money lent')]});
 // A saved loan or money lent is titled by its name as saved, over its kind and rate.
 assert.equal(lent.title(),'lentMoney lent');
 const other=dialog(t,record('loan','Loan',{rate:5.4}),{recordKinds:['Loan','Salary'],rows:[record('loan','Loan',{name:'Car loan'})]});
 assert.equal(other.title(),'Car loanLoan · 5.4%');
 assert.equal(other.description(),'Keep a current balance for this record.');
 const mixed=dialog(t,record('x','Valuables',{kind:'Valuables'}),{recordKinds:['Loan','Salary'],accountMode:false});
 assert.equal(mixed.title(),'Add asset');
 const plain=dialog(t,{...record('odd','Loan'),kind:'Unknown'},{recordKinds:['Unknown']});
 assert.equal(plain.description(),'Keep a current balance or record income and expenses.');
 // Account mode describes accounts and holdings.
 const account=dialog(t,{...record('l','Loan'),kind:'Unknown'},{accountMode:true});
 assert.equal(account.title(),'Add account');
 assert.equal(account.description(),'Cash and deposits hold a balance. Stocks and crypto are holdings within an account.');
 // Account type labels name holdings in account mode.
 assert.equal(dialog(t,record('s','Stock'),{accountMode:true}).labelled('Holding type').children[0],'Holding type');
 const deposit=dialog(t,record('d','Deposit'),{accountMode:true,recordKinds:['Cash','Deposit']});
 assert.deepEqual(deposit.labelled('Account type','NativeSelect').children.map(text),['Cash','Interest-bearing deposit']);
});

test('income records are handed to the income form, which can send the person to income sources',t=>{
 const d=dialog(t,record('pay','Salary'),{editingCashFlow:true,recordKinds:finance.income});
 assert.equal(d.title(),'Add income');
 assert.equal(d.description(),'Enter an amount and choose how often it repeats.');
 const form=()=>d.r.find(byType('IncomeRecordForm'));
 const clean=event();d.r.fire(form(),'onLeave',clean,'/income-expenses#income-sources');
 assert.equal(d.state.editing,null,'a clean form closes before the link navigates');
 assert.equal(clean.defaultPrevented,false);
 const sources=dialog(t,record('pay','Salary'),{editingCashFlow:true,earningSources:{sources:[]}});
 assert.equal(sources.description(),'Choose an income source and record the amount received.');
 // A changed form asks first, then closes and navigates.
 sources.r.fire(sources.r.find(byType('IncomeRecordForm')),'setEditing',{...record('pay','Salary'),amount:250});
 const dirty=event();sources.r.fire(sources.r.find(byType('IncomeRecordForm')),'onLeave',dirty,'/income-expenses#income-sources');
 assert.equal(dirty.defaultPrevented,true);
 assert.equal(sources.confirm().props.open,true);
 sources.r.fire(sources.confirm(),'onConfirm');
 assert.equal(sources.state.editing,null);assert.deepEqual(sources.navigations,['/income-expenses#income-sources']);
 // Closing a changed income form goes through the same guard.
 const closing=dialog(t,record('pay','Salary'),{editingCashFlow:true});
 closing.r.fire(closing.r.find(byType('IncomeRecordForm')),'setEditing',{...record('pay','Salary'),amount:5});
 closing.r.fire(closing.r.find(byType('IncomeRecordForm')),'setEditing',null);
 assert.equal(closing.confirm().props.open,true);
 closing.r.fire(closing.confirm(),'onClose');
 assert.equal(closing.confirm().props.open,false);assert.equal(closing.state.editing.amount,5,'keep editing keeps the draft');
});

test('closing asks before discarding a changed record and ignores close requests while saving',t=>{
 const d=dialog(t,record('cash','Cash'));
 const root=()=>d.r.find(byType('Dialog'));
 assert.equal(root().props.open,true);
 d.r.fire(root(),'onOpenChange',true);
 assert.ok(d.state.editing,'opening changes nothing');
 d.r.fire(d.labelled('Opening balance','FormattedNumberInput'),'onValueChange',250);
 assert.equal(d.state.editing.amount,250);
 d.r.fire(root(),'onOpenChange',false);
 assert.equal(d.confirm().props.open,true,'a changed record asks first');
 assert.equal(d.confirm().props.title,'Discard unsaved changes?');
 d.r.fire(d.confirm(),'onConfirm');
 assert.equal(d.state.editing,null);
 const clean=dialog(t,record('cash','Cash'));
 clean.r.fire(clean.r.find(byText('Button','Cancel')),'onClick');
 assert.equal(clean.state.editing,null,'an unchanged record closes at once');
 const busy=dialog(t,record('cash','Cash'),{busy:true});
 busy.r.fire(busy.r.find(byType('Dialog')),'onOpenChange',false);
 assert.ok(busy.state.editing,'a save in progress keeps the dialog open');
 assert.equal(busy.r.find(byType('DialogClose')).props.disabled,true);
 assert.equal(text(busy.r.find(node=>node.type==='Button'&&node.props.className==='primary')),'Saving…');
});

test('opening focuses the expense amount, else the form\'s first field, and otherwise leaves focus to the dialog',t=>{
 const d=dialog(t,record('cash','Cash'));
 const content=d.r.find(byType('DialogContent'));
 let focused=0;const input={focus(){focused++;}};
 const withInput=event({currentTarget:{querySelector:selector=>{assert.equal(selector,':is(.expense-form,.income-form) .amount-value-field input:not([disabled])');return input;}}});
 content.props.onOpenAutoFocus(withInput);
 assert.equal(withInput.defaultPrevented,true);assert.equal(focused,1);
 const asked=[];const firstField=event({currentTarget:{querySelector:selector=>{asked.push(selector);return asked.length===2?input:null;}}});
 content.props.onOpenAutoFocus(firstField);
 assert.match(asked[1],/^form :is\(input/);assert.equal(firstField.defaultPrevented,true);assert.equal(focused,2);
 const without=event({currentTarget:{querySelector:()=>null}});
 content.props.onOpenAutoFocus(without);
 assert.equal(without.defaultPrevented,false);
});

test('a new cash account offers the investment option, an investment account and an opening date',t=>{
 const holdingAccounts=[{id:'broker',name:'Broker',kind:'Stock'},{id:'wallet',name:'Exchange',kind:'Crypto'}];
 const d=dialog(t,record('cash','Cash'),{accountMode:true,planning:planning({holdingAccounts})});
 // The account chooser already asked whether it is a cash investment account; outside it the option stays.
 assert.equal(d.r.all(byType('CashInvestmentOption')).length,0);
 const asset=dialog(t,record('cash','Cash'),{planning:planning({holdingAccounts})});
 asset.r.fire(asset.r.find(byType('CashInvestmentOption')),'onChange',true);
 assert.equal(asset.state.editing.is_investment,true);
 const account=d.labelled('Investment account (optional)','NativeSelect');
 assert.deepEqual(account.children.map(text),['No investment account','Broker · Stock account','Exchange · Crypto account']);
 d.r.fire(account,'onChange',{target:{value:'broker'}});
 assert.equal(d.state.editing.holding_account_id,'broker');
 d.r.fire(d.labelled('Investment account (optional)','NativeSelect'),'onChange',{target:{value:''}});
 assert.equal(d.state.editing.holding_account_id,null);
 assert.equal(d.r.find(node=>node.type==='details').props.open,false,'the investment account and notes fold away');
 const opened=d.labelled('Opening balance date','DatePicker');
 assert.equal(opened.props.value,'2026-09-30','the opening date defaults to today');
 d.r.fire(opened,'onChange','2026-09-01');
 assert.equal(d.state.editing.opened_on,'2026-09-01');
 // A new account has one date: its record date follows the opening date, and no Record date field is shown.
 assert.equal(d.state.editing.date,'2026-09-01');
 assert.equal(d.r.all(node=>node.type==='label'&&node.children[0]==='Record date').length,0);
 // Changing the kind goes through the shared kind change.
 d.r.fire(d.labelled('Account type','NativeSelect'),'onChange',{target:{value:'Deposit'}});
 assert.equal(d.state.editing.kind,'Deposit');
 // Business accounts can be assigned to a business.
 const owned=dialog(t,record('cash','Cash',{business_id:null}),{availableBusinesses:[{id:'cafe',name:'Cafe'}]});
 const business=owned.labelled('Business (optional)','NativeSelect');
 assert.deepEqual(business.children.map(text),['Household','Cafe']);
 owned.r.fire(business,'onChange',{target:{value:'cafe'}});assert.equal(owned.state.editing.business_id,'cafe');
 owned.r.fire(owned.labelled('Business (optional)','NativeSelect'),'onChange',{target:{value:''}});assert.equal(owned.state.editing.business_id,null);
 // A saved account's currency can be corrected, and it skips the opening date.
 const saved=dialog(t,record('cash','Cash'),{rows:[record('cash','Cash')]});
 assert.equal(saved.r.all(byType('CashInvestmentOption')).length,0);
 assert.ok(saved.r.find(byType('CurrencySelect')));assert.equal(saved.r.all(byType('CurrencyValue')).length,0);
 assert.equal(saved.labelled('Current balance').children[0],'Current balance');
 assert.ok(saved.r.find(byType('RecordEditHistory')),'a saved record shows its edit history');
 assert.equal(dialog(t,record('cash','Cash'),{rows:[record('cash','Cash')],demo:true}).r.all(byType('RecordEditHistory')).length,0,'not in the sample workspace');
 const unloaded=dialog(t,record('cash','Cash'),{planning:{loading:false,error:'',data:{records:[],categories:[]}}});
 assert.deepEqual(unloaded.labelled('Investment account (optional)','NativeSelect').children.map(text),['No investment account']);
});

test('new records pick their currency; the currency change clears the account exchange rate',t=>{
 const d=dialog(t,record('cash','Cash',{account_exchange_rate:1.1,account_rate_date:'2026-09-01',account_currency:'EUR'}));
 const picker=d.r.find(byType('CurrencySelect'));
 assert.deepEqual(picker.props.currencies,['USD','EUR']);
 d.r.fire(picker,'onChange','EUR');
 assert.equal(d.state.editing.currency,'EUR');
 assert.equal(d.state.editing.account_exchange_rate,null);assert.equal(d.state.editing.account_rate_date,null);assert.equal(d.state.editing.account_currency,null);
});

test('stocks and crypto take an instrument, price, quantity and cost, and fetch a current price',t=>{
 const d=dialog(t,record('h','Stock',{name:'AAPL',amount:180,quantity:2,cost:150}),{priceMessage:'Price updated.'});
 const picker=()=>d.r.find(byType('InstrumentPicker'));
 assert.equal(picker().props.kind,'Stock');
 d.r.fire(picker(),'onChange','AAPL ');
 assert.equal(d.state.editing.amount,180,'the same instrument keeps its price');
 d.r.fire(picker(),'onChange','MSFT');
 assert.equal(d.state.editing.amount,0,'a different instrument clears the old price');
 assert.deepEqual(d.fetches.map(next=>next.name),['MSFT'],'and its price is fetched at once, for the instrument just picked');
 assert.equal(d.labelled('Current price per unit').children[0],'Current price per unit');
 d.r.fire(d.labelled('Quantity','FormattedNumberInput'),'onValueChange',3);
 d.r.fire(d.labelled('Purchase price per unit','FormattedNumberInput'),'onValueChange',140);
 assert.equal(d.state.editing.quantity,3);assert.equal(d.state.editing.cost,140);
 const fetch=d.r.find(byText('Button','Fetch current price'));
 assert.equal(fetch.props.disabled,false);
 d.r.fire(fetch,'onClick');assert.deepEqual(d.fetches.slice(1),[true],'Fetch asks for the record as it is');
 assert.equal(text(d.r.find(node=>node.props.role==='status')),'Price updated.');
 const unknown=dialog(t,record('h','Crypto',{name:'not a coin'}),{fetchingPrice:true});
 assert.equal(unknown.r.find(byText('Button','Fetching prices…')).props.disabled,true);
 assert.equal(unknown.r.find(node=>node.type==='Button'&&node.props.className==='primary').props.disabled,true,'an unknown instrument cannot be saved');
 assert.equal(text(unknown.r.find(node=>node.props.className==='form-blocked-reason')),'Choose a coin.','and the footer says why Save is off');
 assert.equal(unknown.r.all(node=>node.props.role==='status'&&node.props.className!=='form-blocked-reason').length,0);
});

test('a business takes its value, profile, income estimate and ownership, with the share through the money formatter',t=>{
 const d=dialog(t,record('cafe','Business',{amount:200000,ownership_percentage:25}));
 // How to enter a business sits behind the ownership field's ⓘ.
 assert.ok(d.r.find(node=>node.type==='InfoHint'&&text(node).startsWith('Enter the full business value'),d.labelled('Ownership (%)')));
 d.r.fire(d.r.find(byType('BusinessProfileFields')),'onChange',{business_industry:'Food'});
 assert.equal(d.state.editing.business_industry,'Food');
 assert.equal(d.labelled('Full business value').children[0],'Full business value');
 const summary=view=>text(view.r.find(node=>node.props.className==='ownership-summary owned-summary'));
 assert.equal(summary(d),'You own 25% · your share '+formatMoney(50000,'USD','en'));
 d.r.fire(d.labelled('Ownership (%)','FormattedNumberInput'),'onValueChange',50);
 assert.equal(summary(d),'You own 50% · your share '+formatMoney(100000,'USD','en'));
 // Any asset valued by hand can be part-owned and counted in units; the amount is then the value of one unit.
 const herd=dialog(t,record('herd','Vehicle',{amount:85,quantity:1300,unit_label:'sheep',ownership_percentage:50}));
 assert.equal(herd.labelled('Value per unit').children[0],'Value per unit');
 assert.equal(herd.labelled('Quantity','FormattedNumberInput').props.value,1300);
 assert.equal(summary(herd),'Total value: '+formatMoney(110500,'USD','en')+'You own 50% · your share '+formatMoney(55250,'USD','en'));
 herd.r.fire(herd.labelled('Quantity','FormattedNumberInput'),'onValueChange',1400);
 assert.equal(herd.state.editing.quantity,1400);
 // Switching the count off keeps what the asset is worth.
 herd.r.fire(herd.r.find(byType('Switch')),'onCheckedChange',false);
 assert.deepEqual([herd.state.editing.amount,herd.state.editing.quantity,herd.state.editing.unit_label],[119000,1,null]);
 // A full owner of an uncounted asset sees no summary, and no kind outside the valued ones is offered a share.
 assert.equal(dialog(t,record('car','Vehicle',{amount:9000})).r.all(node=>node.props.className==='ownership-summary owned-summary').length,0);
 assert.equal(dialog(t,record('wallet','Cash',{amount:10})).r.all(byType('Switch')).length,0);
 d.r.fire(d.labelled('Estimated monthly income (your share)','FormattedNumberInput'),'onValueChange',1200);
 assert.equal(d.state.editing.estimated_monthly_income,1200);
 assert.equal(dialog(t,record('cafe','Business')).labelled('Ownership (%)','FormattedNumberInput').props.value,100,'ownership defaults to 100%');
 const home=dialog(t,record('home','Property'));
 assert.equal(home.labelled('Estimated monthly income (your share)','FormattedNumberInput').props.value,0);
 assert.equal(home.labelled('Current value').children[0],'Current value');
});

test('deposits and Treasury bills take a rate, compounding and dates',t=>{
 const d=dialog(t,record('dep','Deposit',{rate:12}),{accountMode:true});
 d.r.fire(d.labelled('Annual interest rate (%)','FormattedNumberInput'),'onValueChange',14);
 assert.equal(d.state.editing.rate,14);
 const compounding=d.labelled('Interest compounding','NativeSelect');
 assert.equal(compounding.props.value,'monthly');
 d.r.fire(compounding,'onChange',{target:{value:'daily'}});
 assert.equal(d.state.editing.deposit_compounding,'daily');
 assert.ok(d.r.find(node=>node.type==='p'&&text(node).startsWith('To fund this deposit from cash')));
 assert.ok(d.r.find(node=>node.type==='p'&&text(node).startsWith('Use Deposit for an interest-bearing savings account.')));
 const due=d.labelled('Due / maturity date','DatePicker');
 d.r.fire(due,'onChange','2027-09-30');assert.equal(d.state.editing.date,'2027-09-30');
 const bill=dialog(t,record('bill','Treasury bill'));
 assert.ok(bill.labelled('Annual yield (%)'));assert.ok(bill.labelled('Maturity date'));assert.ok(bill.labelled('Purchase date'));
 assert.equal(bill.labelled('Amount invested').children[0],'Amount invested');
 assert.equal(dialog(t,record('bill','Treasury bill'),{rows:[record('bill','Treasury bill')]}).labelled('Current value').children[0],'Current value');
 assert.ok(bill.r.find(node=>node.type==='p'&&text(node).startsWith('Use Treasury bill for a government bill held to maturity.')));
});

test('money lent records the borrower, the date lent and an optional due date after it',t=>{
 const d=dialog(t,draft('lent','Money lent',{lent_date:'2026-09-01'}));
 assert.equal(d.r.find(byType('RecordNameInput')).props.label,'Borrower name');
 assert.equal(d.r.find(byType('RecordNameInput')).props.placeholder,'e.g. Full name');
 assert.equal(d.labelled('Amount still owed').children[0],'Amount still owed');
 d.r.fire(d.labelled('Date lent','DatePicker'),'onChange','2026-09-05');
 assert.equal(d.state.editing.lent_date,'2026-09-05');
 const due=d.labelled('Due date (optional)','DatePicker');
 assert.equal(due.props.required,false);assert.equal(due.props.min,'2026-09-05');
 assert.equal(dialog(t,draft('lent','Money lent',{lent_date:''})).labelled('Due date (optional)','DatePicker').props.min,undefined);
 // 21 October 2026: several loans can share a borrower group, which gathers them in Loans & debts.
 d.r.fire(d.labelled('Borrower group (optional)','input'),'onChange',{currentTarget:{value:'Family'}});
 assert.equal(d.state.editing.borrower_group,'Family');
 assert.ok(!dialog(t,draft('loan','Loan')).r.html().includes('Borrower group'),'only money lent has a group');
 d.r.fire(d.r.find(byType('RecordNameInput')),'onChange','Grace');
 assert.equal(d.state.editing.name,'Grace');
});

// Add loan or debt in two steps: the kind, then one page with what it is, how much and how it is repaid, and the account
// its money moved through, if any (3 December 2026: like Add asset, so a first-time user says whether it is new money or
// a loan they had; the same day the person asked for fewer steps than Kind, What, How much, Account).
function loanFlow(t,props={}){
 const d=dialog(t,record('new-loan','Loan',{name:'',amount:0,date:'',opened_on:'2026-09-30'}),{recordKinds:finance.lendingRecordKinds,...props});
 const press=label=>d.r.fire(d.r.find(node=>node.type==='button'&&text(node)===label),'onClick');
 let checked=0;
 return {...d,press,
  steps:()=>d.r.all(byType('li')).map(node=>text(node).replace(/^\d+/,'')),
  heading:()=>text(d.r.find(byType('h1'))),
  tile:kind=>d.r.fire(d.r.find(node=>node.type==='button'&&node.props['aria-pressed']!==undefined&&text(node)===kind),'onClick'),
  save:()=>d.r.fire(d.r.find(byType('form')),'onSubmit',event({currentTarget:{reportValidity:()=>true,querySelector:selector=>{assert.equal(selector,'.record-name-field input');return {checkValidity:()=>{checked++;return false;}};}}})),
  checked:()=>checked,
  problem:()=>d.r.all(node=>node.props?.role==='alert').map(text).join(''),
  name:value=>d.r.fire(d.r.find(byType('RecordNameInput')),'onChange',value),
  route:()=>d.r.all(byType('Segmented')).find(node=>node.props.options.some(option=>option.value==='account')),
  action:()=>text(d.r.all(node=>node.type==='Button'&&node.props.disabled===false).at(-1)),
 };
}

test('a new debt is a kind, then one page: its name, how much from a start date no later than today, and where the money went',t=>{
 const d=loanFlow(t);
 assert.deepEqual(d.steps(),['Kind','Details']);
 assert.equal(d.r.find(byType('DialogContent')).props.className,'goal-setup asset-flow loan-flow');
 d.save();assert.equal(d.heading(),'What are you adding?','nothing moves on before a kind is picked');
 assert.deepEqual(d.r.all(byType('h2')).map(text),['I owe','Owed to me']);
 d.tile('Debt');
 assert.equal(d.heading(),'Details');
 assert.equal(d.r.find(byType('RecordNameInput')).props.placeholder,'e.g. Car loan or credit card');
 d.save();assert.deepEqual([d.checked(),d.problem()],[1,''],'the name field is told, and says it itself');
 d.name('Card');assert.equal(d.problem(),'','the problem goes once the person changes something');
 d.save();assert.equal(d.problem(),'Enter an amount greater than zero.');
 const start=d.labelled('Start date','DatePicker');
 assert.equal(start.props.value,'2026-09-30');assert.equal(start.props.max,'2026-09-30','a debt cannot start after today');
 d.r.fire(start,'onChange','2026-01-10');assert.equal(d.state.editing.opened_on,'2026-01-10');
 assert.equal(d.labelled('Final payment date','DatePicker').props.min,'2026-01-10');
 d.r.fire(d.labelled('Amount owed','FormattedNumberInput'),'onValueChange',900);
 d.save();assert.equal(d.problem(),'Enter the term or the final payment date.','no final day is assumed');
 assert.equal(d.saves.length,0);
 // Back keeps what was typed; the kind can be picked again.
 d.r.fire(d.r.find(node=>node.type==='Button'&&node.props['aria-label']==='Back'),'onClick');
 assert.equal(d.heading(),'What are you adding?');assert.equal(d.state.editing.name,'Card');
 const saved=record('loan','Loan',{opened_on:'2025-03-04'});
 const existing=dialog(t,saved,{rows:[saved],recordKinds:finance.lendingRecordKinds});
 const editable=existing.labelled('Start date','DatePicker');
 assert.equal(editable.props.value,'2025-03-04');
 assert.match(text(existing.r.find(byType('InfoHint'),existing.labelled('Start date'))),/Monthly payments fall.*It cannot be after a recorded payment\./);
 existing.r.fire(editable,'onChange','2024-03-17');assert.equal(existing.state.editing.opened_on,'2024-03-17');
 assert.ok(existing.labelled('Remaining term'),'a saved loan counts its term from today');
 const undated=dialog(t,{...saved,opened_on:null},{rows:[saved]});
 assert.equal(undated.labelled('Start date','DatePicker').props.value,'','a saved debt without a start date can be given one');
});

test('a loan works out its payment from the term, or its term from a typed payment, and asks where its money went',t=>{
 const d=loanFlow(t);
 d.tile('Loan');d.name('Car loan');
 d.r.fire(d.labelled('Amount owed','FormattedNumberInput'),'onValueChange',18500);
 d.r.fire(d.labelled('Annual interest rate (%)','FormattedNumberInput'),'onValueChange',5.4);
 // A new term is in years until the person picks months.
 d.r.fire(d.labelled('Term','FormattedNumberInput'),'onValueChange',3,false);
 assert.deepEqual([d.state.editing.estimated_monthly_payment,d.state.editing.date],[558,'2029-09-30']);
 assert.match(d.r.html(),/Calculated/);
 assert.match(d.r.html(),/36 payments · paid off 30 September 2029/);
 // The payment's label carries a Calculated badge beside its name while the form works it out.
 const payment=()=>d.r.find(byType('FormattedNumberInput'),d.r.find(node=>node.type==='label'&&text(node).startsWith('Monthly payment')));
 d.r.fire(payment(),'onValueChange',700);
 assert.deepEqual([d.state.editing.estimated_monthly_payment,d.state.editing.date],[700,'2029-02-28']);
 assert.doesNotMatch(d.r.html(),/Calculated/,'a typed payment is the person’s own');
 d.r.fire(payment(),'onValueChange',50);
 assert.match(d.r.html(),/This payment does not cover the monthly interest\./);
 d.r.fire(d.labelled('Final payment date','DatePicker'),'onChange','2027-09-30');
 assert.equal(d.state.editing.date,'2027-09-30');
 assert.equal(d.state.editing.estimated_monthly_payment,1588,'the final day sets the term and the payment follows it');
 // The same page asks where the money went, and nothing is assumed.
 assert.ok(d.r.all(byType('h3')).map(text).includes('Where did the money go?'));
 d.save();assert.equal(d.problem(),'Choose whether the money moved through an account.');
 assert.deepEqual(d.route().props.options.map(option=>option.value),['existing','account']);
 d.r.fire(d.route(),'onChange','account');
 assert.ok(d.labelled('Received into account'),'the account it was received into');
 d.save();assert.equal(d.problem(),'Choose an account.');
 d.r.fire(d.route(),'onChange','existing');
 assert.ok(!d.r.html().includes('Received into account'));
 assert.equal(d.action(),'Save');
 d.save();
 assert.equal(d.saves.length,1);
 assert.deepEqual([d.saves[0].kind,d.saves[0].name,d.saves[0].amount,d.saves[0].estimated_monthly_payment,d.saves[0].date,d.saves[0].lent_from??null],['Loan','Car loan',18500,1588,'2027-09-30',null]);
});

test('a mortgage keeps its payment and is not asked for an account; money lent takes a date lent and where it came from',t=>{
 const d=loanFlow(t);
 d.tile('Loan');d.name('Home');
 d.r.fire(d.labelled('Amount owed','FormattedNumberInput'),'onValueChange',18500);
 d.r.fire(d.labelled('Term','FormattedNumberInput'),'onValueChange',3,false);
 const payment=d.state.editing.estimated_monthly_payment;
 d.press('Change');assert.equal(d.heading(),'What are you adding?');
 d.tile('Mortgage');
 assert.deepEqual([d.state.editing.kind,d.state.editing.estimated_monthly_payment],['Mortgage',payment]);
 assert.equal(d.r.all(byType('Segmented')).length,0,'its money went to the seller');
 d.save();assert.equal(d.saves.length,1,'nothing else to answer');
 const lent=loanFlow(t,{demo:true});
 lent.tile('Money lent');
 assert.equal(lent.r.find(byType('RecordNameInput')).props.label,'Borrower name');
 assert.ok(lent.labelled('Borrower group (optional)'));
 assert.ok(lent.labelled('Amount still owed'));assert.ok(!lent.r.html().includes('Final payment date'));
 lent.name('Grace');
 lent.r.fire(lent.labelled('Amount still owed','FormattedNumberInput'),'onValueChange',500);
 assert.ok(lent.r.all(byType('h3')).map(text).includes('Where did the money come from?'));
 assert.equal(lent.route().props.options[1].label,'Lent from an account');
 assert.equal(lent.action(),'Save in demo');
 // Only the kinds this place offers, and none the person removed.
 const owe=loanFlow(t,{recordKinds:finance.liabilities,planning:planning({removedKinds:['Debt']})});
 assert.deepEqual(owe.r.all(node=>node.type==='button'&&node.props['aria-pressed']!==undefined).map(text),['Mortgage','Loan']);
 assert.deepEqual(owe.r.all(byType('h2')).map(text),['I owe']);
});

test('a saved loan is not asked its direction again: amount beside currency, its kind among debts, history above Save',t=>{
 const saved=draft('loan','Loan',{date:'2028-09-30',opened_on:'2026-09-30',estimated_monthly_payment:400});
 const d=dialog(t,saved,{recordKinds:finance.lendingRecordKinds,rows:[saved]});
 assert.equal(d.r.all(byType('Segmented')).length,0,'which way the money is owed was answered when it was added');
 const form=d.r.find(byType('form'));
 const row=d.r.find(node=>node.props?.className==='form-grid amount-currency-row is-prominent',form);
 assert.ok(d.r.find(byType('FormattedNumberInput'),row));assert.ok(d.r.find(byType('CurrencySelect'),row));
 const kind=d.labelled('Category','NativeSelect');
 assert.deepEqual(kind.children.map(text),['Mortgage','Loan','Debt']);
 d.r.fire(kind,'onChange',{target:{value:'Debt'}});
 assert.deepEqual([d.state.editing.kind,d.state.editing.date,d.state.editing.estimated_monthly_payment],['Debt','2028-09-30',400],'a saved loan keeps its terms under another kind');
 // Repayment reads in three pairs: when and at what rate, how long, and each month.
 const pairs=d.r.all(node=>node.props?.className==='form-grid',d.r.find(byType('section'),form)).map(grid=>grid.children.filter(Boolean).map(field=>field.type==='label'?text(field.children[0]):field.type.name==='HintedLabel'?text(field.props.label):field.type.name));
 assert.deepEqual(pairs,[['Start date','Annual interest rate (%)'],['Remaining term','Final payment date'],['Monthly payment','PaymentDayField']]);
 // The change history sits inside the form, above the buttons that stay in view.
 assert.ok(d.r.find(byType('RecordEditHistory'),form));
 assert.equal(d.r.all(byType('RecordEditHistory')).length,1);
 assert.equal(text(d.r.find(node=>node.type==='Button'&&node.props.className==='primary',form)),'Save');
 const demo=dialog(t,saved,{recordKinds:finance.lendingRecordKinds,rows:[saved],demo:true});
 assert.equal(text(demo.r.find(node=>node.type==='Button'&&node.props.className==='primary')),'Save in demo');
 assert.equal(demo.r.all(byType('RecordEditHistory')).length,0);
 // Money lent: who, how much, when, then its group beside its rate; no kind to pick.
 const lent=dialog(t,draft('lent','Money lent',{lent_date:'2026-09-01',date:''}));
 assert.ok(lent.labelled('Borrower group (optional)'));assert.ok(lent.labelled('Amount still owed'));
 assert.ok(lent.labelled('Date lent'));assert.ok(lent.labelled('Annual interest rate (%)'));
 assert.ok(!lent.r.html().includes('Final payment date'),'money lent keeps its optional due date');
 assert.equal(lent.r.all(node=>node.type==='label'&&node.children[0]==='Category').length,0);
 const mortgage=dialog(t,draft('home-loan','Mortgage'));
 mortgage.r.fire(mortgage.labelled('Monthly payment','FormattedNumberInput'),'onValueChange',900);
 assert.equal(mortgage.state.editing.estimated_monthly_payment,900);
 assert.equal(mortgage.r.find(byType('RecordNameInput')).props.placeholder,'e.g. Apartment mortgage');
});

test('a saved loan shows how far it is paid off once its history has loaded and something is paid',()=>{
 const r=createRenderer();
 const {LoanProgress}=r.load('components/record-dialog/loan-form.tsx',{...Object.fromEntries([...stubs,...components].map(name=>[name,hostModule()])),'@/components/language-provider':language('en')});
 const loan={id:'loan',kind:'Loan',amount:750,currency:'USD'};
 const opened={id:'e1',record_id:'loan',event_type:'baseline',occurred_on:'2026-01-01',created_at:'2026-01-01',amount:0,balance:1000};
 const shown=history=>{r.render(r.react.createElement(LoanProgress,{record:loan,history}));return r.html();};
 assert.match(shown([opened]),/Paid off.*\$250.*25% of \$1,000/);
 assert.equal(r.find(node=>node.props?.role==='img').props['aria-label'],'Paid off: 25%');
 assert.equal(r.find(node=>node.props?.role==='img').props['data-tone'],'debt');
 assert.equal(r.find(node=>node.props?.role==='img').children[0].props.style.width,'25%');
 for(const history of [null,'failed',[],[{...opened,balance:750}]])assert.ok(!shown(history).includes('Paid off'),JSON.stringify(history));
 r.render(r.react.createElement(LoanProgress,{record:{...loan,kind:'Money lent'},history:[opened]}));
 assert.equal(r.find(node=>node.props?.role==='img').props['data-tone'],undefined,'money repaid to the person is in the positive tone');
});

test('name placeholders follow the kind of record',t=>{
 for(const [kind,placeholder] of [['Business','e.g. Solar panels, café, or game club'],['Property','e.g. Apartment or land'],['Valuables','e.g. Watch, jewellery or art'],['Vehicle','e.g. Family car or motorbike'],['Retirement account','e.g. Pension, 401(k) or IRA'],['Bond','e.g. 10-year government bond'],['Precious metals','e.g. Gold bars or coins'],['Debt','e.g. Car loan or credit card'],['Cash','e.g. Savings account']]){
  assert.equal(dialog(t,draft('x',kind)).r.find(byType('RecordNameInput')).props.placeholder,placeholder,kind);
 }
 const demo=dialog(t,draft('x','Cash'),{demo:true,rows:[record('y','Cash')],summary:[record('z','Cash')]});
 assert.deepEqual(demo.r.find(byType('RecordNameInput')).props.rows.map(row=>row.id),['y'],'the sample workspace checks names against its own rows');
 assert.equal(text(demo.r.find(node=>node.type==='Button'&&node.props.className==='primary')),'Save in demo');
 const live=dialog(t,draft('x','Cash'),{rows:[record('y','Cash')],summary:[record('z','Cash')]});
 assert.deepEqual(live.r.find(byType('RecordNameInput')).props.rows.map(row=>row.id),['z']);
 assert.equal(text(live.r.find(node=>node.type==='Button'&&node.props.className==='primary')),'Save record');
});

test('a scheduled record of another kind repeats, ends, links a business and an account, and notes and saves',t=>{
 const accounts=[record('acct','Cash',{business_id:'cafe'})];
 const d=dialog(t,record('plan','Valuables',{frequency:'Monthly',amount:1234.5,business_id:null}),{editingCashFlow:true,availableBusinesses:[{id:'cafe',name:'Cafe'}],planning:planning({records:accounts,categories:[{id:'c1',name:'Hobby',direction:'expense'}]})});
 assert.equal(d.title(),'Add asset');
 assert.equal(d.labelled('Amount per occurrence').children[0],'Amount per occurrence');
 assert.equal(d.labelled('Start date').children[0],'Start date');
 assert.equal(text(d.r.find(node=>node.props.className==='recurrence-help')),`${formatMoney(1234.5,'USD','en')} every month from 15 September 2026. This is a recurring plan; it does not automatically create transactions or change account balances.`);
 d.r.fire(d.labelled('End date (optional)','DatePicker'),'onChange','2027-01-31');
 assert.equal(d.state.editing.end_date,'2027-01-31');
 d.r.fire(d.labelled('End date (optional)','DatePicker'),'onChange','');
 assert.equal(d.state.editing.end_date,null);
 d.r.fire(d.labelled('Repeats','NativeSelect'),'onChange',{target:{value:'Yearly'}});
 assert.match(text(d.r.find(node=>node.props.className==='recurrence-help')),/every year from/);
 d.r.fire(d.labelled('Repeats','NativeSelect'),'onChange',{target:{value:'Once'}});
 assert.equal(d.state.editing.end_date,null);assert.equal(d.r.all(node=>node.props.className==='recurrence-help').length,0);
 assert.equal(d.labelled('Record date').children[0],'Record date');
 d.r.fire(d.labelled('Linked business (optional)','NativeSelect'),'onChange',{target:{value:'cafe'}});
 assert.equal(d.state.editing.business_id,'cafe');
 d.r.fire(d.labelled('Linked business (optional)','NativeSelect'),'onChange',{target:{value:''}});
 assert.equal(d.state.editing.business_id,null);
 d.r.fire(d.r.find(byType('CashAccountField')),'onChange','acct');
 assert.equal(d.state.editing.account_id,'acct');assert.equal(d.state.editing.business_id,'cafe','the record follows its account’s business');
 d.r.fire(d.select('','c1'),'onChange',{target:{value:'c1'}});
 assert.equal(d.state.editing.custom_category_id,'c1');
 d.r.fire(d.r.find(byText('NativeSelect','NoneHobby')),'onChange',{target:{value:''}});
 assert.equal(d.state.editing.custom_category_id,null);
 d.r.fire(d.labelled('Notes (optional)','textarea'),'onChange',{target:{value:'Gift'}});
 assert.equal(d.state.editing.notes,'Gift');
 d.r.fire(d.r.find(byType('form')),'onSubmit',event());
 assert.equal(d.saves.at(-1).notes,'Gift');
 // Business income requires its business.
 const required=dialog(t,record('x','Valuables',{kind:'Valuables'}),{editingCashFlow:true});
 assert.equal(required.labelled('Linked business (optional)','NativeSelect').props.required,false);
 const income=dialog(t,record('inc','Salary'),{editingCashFlow:true});
 assert.equal(income.title(),'Add income');
});

test('cash-flow records in a household follow the owner of the account they move to',t=>{
 const household={me:'me',name:'Home',active:'me',role:'owner',people:[{id:'me'},{id:'partner'}]};
 const accounts=[record('mine','Cash',{shared:false,member_id:'me'}),record('theirs','Cash',{shared:false,member_id:'partner'})];
 const d=dialog(t,record('plan','Valuables',{account_id:'mine',shared:false,member_id:'me'}),{editingCashFlow:true,household,planning:planning({records:accounts})});
 d.r.fire(d.r.find(byType('CashAccountField')),'onChange','theirs');
 assert.equal(d.state.editing.account_id,'theirs');
 assert.equal(d.state.editing.member_id,'partner');assert.equal(d.state.editing.shared,false);
 const alone=dialog(t,record('plan','Valuables',{account_id:'mine'}),{editingCashFlow:true,household:{...household,people:[{id:'me'}]},planning:planning({records:accounts})});
 alone.r.fire(alone.r.find(byType('CashAccountField')),'onChange','theirs');
 assert.equal(alone.state.editing.member_id,undefined,'a single-person workspace has no owners to follow');
});

// The expense form.
const expense=(extra={})=>record('spend','Living expense',{amount:45.5,...extra});

test('an expense opens on the expense tab with its category, amount, date and account',t=>{
 const categories=[{id:'c1',name:'Eating out',direction:'expense'},{id:'c2',name:'Bonus',direction:'income'}];
 const d=dialog(t,expense(),{editingCashFlow:true,planning:planning({categories,records:[record('acct','Cash')]})});
 assert.equal(d.title(),'Add expense');
 // A saved expense missing from an older planning list still opens as an edit.
 const saved=dialog(t,expense({revision:2}),{editingCashFlow:true,planning:planning({categories,records:[record('acct','Cash')]})});
 assert.equal(saved.title(),'Edit record');
 assert.equal(d.r.find(byType('DialogContent')).props.className,'record-dialog expense-dialog');
 assert.equal(d.r.find(byType('DialogDescription')).props.className,'sr-only');
 assert.equal(d.description(),'Choose a category and enter an expense amount. Add notes if needed.');
 assert.equal(d.hint(),d.description(),'the explanation sits behind the ⓘ in the title, not under it');
 assert.equal(d.r.find(byType('Tabs')).props.value,'expense');
 assert.equal(d.r.all(byType('TabsTrigger')).length,0,'no tabs without a debt payment action');
 // Category is a searchable picker: the built-in kinds, then the person's own, each in its group.
 const category=d.r.find(node=>node.type==='GroupedPicker'&&node.props.label==='Category');
 assert.deepEqual(category.props.items.map(item=>[item.name,item.group]),[...finance.expenses.map(kind=>[kind,'builtin']),['Eating out','added']]);
 d.r.fire(category,'onChange','c1');
 assert.equal(d.state.editing.custom_category_id,'c1');assert.equal(d.state.editing.kind,'Other expense');
 assert.equal(d.r.find(byType('Link')).props.href,'/settings#categories');
 // Following Manage categories closes an untouched expense rather than leaving it over Settings.
 const untouched=dialog(t,expense(),{editingCashFlow:true,planning:planning({categories,records:[record('acct','Cash')]})});
 const follow=event();untouched.r.fire(untouched.r.find(byType('Link')),'onNavigate',follow);
 assert.equal(untouched.state.editing,null);assert.equal(follow.defaultPrevented,false);
 // A suggested cash account is part of the draft as opened: an otherwise untouched form still closes without asking.
 const fresh=dialog(t,expense({account_id:null}),{editingCashFlow:true,planning:planning({categories,records:[record('acct','Cash')]})});
 fresh.r.fire(fresh.r.find(byType('CashAccountField')),'onSuggest','acct');
 assert.equal(fresh.state.editing.account_id,'acct');
 fresh.r.fire(fresh.r.find(byType('FormFooter')),'onCancel');
 assert.equal(fresh.state.editing,null);
 const amount=d.r.find(byType('AmountCurrencyFields'));
 assert.equal(amount.props.currencyLocked,undefined);assert.equal(amount.props.savedCurrency,undefined);
 d.r.fire(amount,'onAmountChange',12.75);assert.equal(d.state.editing.amount,12.75);
 d.r.fire(d.r.find(byType('AmountCurrencyFields')),'onCurrencyChange','EUR');
 assert.equal(d.state.editing.currency,'EUR');assert.equal(d.state.editing.account_exchange_rate,null);
 const date=d.labelled('Record date','DatePicker');
 assert.equal(date.props.max,'2026-09-30','a one-time expense cannot be dated after today');
 d.r.fire(date,'onChange','2026-09-20');assert.equal(d.state.editing.date,'2026-09-20');
 d.r.fire(d.r.find(byType('CashAccountField')),'onChange','acct');assert.equal(d.state.editing.account_id,'acct');
 // Linked to is offered only to someone with a business or a property; the details fold away behind Optional details.
 assert.ok(!d.r.all(node=>node.type==='GroupedPicker'&&node.props.label==='Linked to (optional)').length);
 assert.equal(d.r.find(node=>node.type==='details').props.open,false,'empty details start folded');
 // One Linked to choice lists businesses and properties together, each in its own group.
 const owner=dialog(t,expense(),{editingCashFlow:true,planning:planning({categories,records:[record('acct','Cash'),record('shop','Business'),record('flat','Property')]})});
 const linked=()=>owner.r.find(node=>node.type==='GroupedPicker'&&node.props.label==='Linked to (optional)');
 assert.deepEqual(linked().props.groups,['Business','Property']);
 assert.deepEqual(linked().props.items.map(item=>[item.id,item.group]),[['',''],['business:shop','Business'],['property:flat','Property']]);
 owner.r.fire(linked(),'onChange','business:shop');assert.equal(owner.state.editing.business_id,'shop');assert.equal(owner.state.editing.property_id,null);
 assert.equal(linked().props.value,'business:shop');
 owner.r.fire(linked(),'onChange','property:flat');assert.equal(owner.state.editing.property_id,'flat');assert.equal(owner.state.editing.business_id,null);
 d.r.fire(d.labelled('Notes (optional)','textarea'),'onChange',{target:{value:'Lunch'}});assert.equal(d.state.editing.notes,'Lunch');
 assert.equal(text(d.r.find(node=>node.type==='Button'&&node.props.className==='primary')),'Save expense');
 d.r.fire(d.r.find(byType('form')),'onSubmit',event());
 assert.equal(d.saves.at(-1).notes,'Lunch');
 // Cancelling a changed expense asks first.
 d.r.fire(d.r.find(byType('FormFooter')),'onCancel');
 assert.equal(d.confirm().props.open,true);
});

test('a recurring expense shows its schedule, end date and plan summary through the shared formatters',t=>{
 const d=dialog(t,expense({frequency:'Monthly',amount:1234.5}),{editingCashFlow:true});
 assert.equal(d.labelled('Start date','DatePicker').props.max,undefined);
 const summary=d.r.all(node=>node.type==='p'&&node.props.className==='muted').map(text).find(line=>line.includes('This is a recurring plan'));
 assert.equal(summary,`${formatMoney(1234.5,'USD','en')} Every month from 15 September 2026. This is a recurring plan; it does not automatically create transactions or change account balances.`);
 const end=d.labelled('End date (optional)','DatePicker');
 assert.equal(end.props.min,'2026-09-15');
 d.r.fire(end,'onChange','2026-12-31');assert.equal(d.state.editing.end_date,'2026-12-31');
 d.r.fire(d.labelled('End date (optional)','DatePicker'),'onChange','');assert.equal(d.state.editing.end_date,null);
 const schedule=d.r.find(byType('ScheduleFields'));
 d.r.fire(schedule,'onChange','Custom',10);
 assert.equal(d.state.editing.frequency,'Custom');assert.equal(d.state.editing.recurrence_days,10);
 // A bill opened as a schedule cannot turn into one payment, and takes no cash account.
 assert.ok(!d.r.find(byType('ScheduleFields')).props.once);
 assert.equal(d.r.all(byType('CashAccountField')).length,0);
 assert.equal(d.r.all(node=>node.props?.['aria-label']==='Expense type').length,0,'no Debt tab on a schedule');
 d.r.fire(d.r.find(byType('ScheduleFields')),'onChange','Weekly',null);
 d.r.fire(d.labelled('End date (optional)','DatePicker'),'onChange','2027-02-01');
 d.r.fire(d.r.find(byType('ScheduleFields')),'onChange','Monthly',null);
 assert.equal(d.state.editing.end_date,'2027-02-01','changing between schedules keeps the end date');
});

test('a failed record read disables the category choice and explains why',t=>{
 const planningFailed=dialog(t,expense(),{editingCashFlow:true,planning:planning({},{error:'Records are unavailable.'})});
 assert.equal(planningFailed.r.find(node=>node.type==='GroupedPicker'&&node.props.label==='Category').props.disabled,true);
 assert.ok(planningFailed.r.all(node=>node.props.role==='alert').map(text).every(message=>message==='Records are unavailable.'));
});

test('the debt tab lists outstanding debts and records a payment in the shared Record payment form',async t=>{
 const debts=[record('loan','Loan',{amount:2500}),record('home','Mortgage',{amount:150000}),record('paid','Debt',{amount:0}),record('cash','Cash')];
 const payments={mortgage:async()=>{},tracker:async()=>{},planning:async()=>{}};
 const props={editingCashFlow:true,planning:planning({records:debts}),payments};
 const d=dialog(t,expense(),props);
 assert.deepEqual(d.r.all(byType('TabsTrigger')).map(text),['Expense','Debt / mortgage']);
 d.r.fire(d.r.find(byType('Tabs')),'onValueChange','debt');
 const choice=()=>d.labelled('Loans & debts','NativeSelect');
 assert.deepEqual(choice().children.map(text),['Choose a debt',`loan · Loan · ${formatMoney(2500,'USD','en')}`,`home · Mortgage · ${formatMoney(150000,'USD','en')}`],'paid-off debts and other records are not offered');
 assert.equal(d.r.all(byType('PaymentForm')).length,0,'no payment form before a debt is chosen');
 assert.equal(d.r.all(node=>node.type==='Button'&&node.props.className==='primary').length,0,'the debt tab has no expense save');
 assert.ok(d.r.find(byType('FormFooter')),'the footer stays so the dialog can be closed');
 const submit=event();d.r.fire(d.r.find(byType('form')),'onSubmit',submit);
 assert.equal(submit.defaultPrevented,true);assert.equal(d.saves.length,0,'submitting on the debt tab saves no expense');
 d.r.fire(choice(),'onChange',{target:{value:'loan'}});
 const loan=d.r.find(byType('PaymentForm'));
 // A loan chosen here is paid as from its own row; the form saves through what the workspace handed in.
 assert.deepEqual([loan.props.inline,loan.props.plan.kind,loan.props.plan.target.id,loan.props.plan.tracked,loan.props.saves],[true,'debt','loan',true,payments]);
 assert.deepEqual(loan.props.currencies,['USD','EUR']);
 assert.equal(d.r.all(byType('FormFooter')).length,0,'the payment form brings its own actions');
 d.r.fire(loan,'onSaved');
 assert.equal(d.state.editing,null,'a saved payment closes the dialog');
 // A mortgage opens the same form, split into principal and interest.
 const m=dialog(t,expense(),props);
 m.r.fire(m.r.find(byType('Tabs')),'onValueChange','debt');
 m.r.fire(m.labelled('Loans & debts','NativeSelect'),'onChange',{target:{value:'home'}});
 const form=()=>m.r.find(byType('PaymentForm'));
 assert.deepEqual([form().props.plan.kind,form().props.plan.target.id,form().props.plan.tracked],['mortgage','home',undefined]);
 // A payment draft in progress makes the dialog ask before switching debts, tabs or closing.
 m.r.fire(form(),'onDraftState',true,false);
 m.r.fire(form(),'onDraftState',true,false);
 m.r.fire(m.labelled('Loans & debts','NativeSelect'),'onChange',{target:{value:'loan'}});
 assert.equal(m.confirm().props.open,true);
 m.r.fire(m.confirm(),'onClose');
 assert.equal(form().props.plan.target.id,'home','keeping the draft keeps the mortgage');
 m.r.fire(m.r.find(byType('Tabs')),'onValueChange','expense');
 m.r.fire(m.confirm(),'onConfirm');
 assert.equal(m.r.find(byType('Tabs')).props.value,'expense','discarding the draft switches tabs');
 m.r.fire(m.r.find(byType('Tabs')),'onValueChange','debt');
 m.r.fire(m.labelled('Loans & debts','NativeSelect'),'onChange',{target:{value:'home'}});
 m.r.fire(form(),'onClose');
 assert.equal(m.state.editing,null);
 // A busy payment keeps the dialog busy.
 const busy=dialog(t,expense(),props);
 busy.r.fire(busy.r.find(byType('Tabs')),'onValueChange','debt');
 busy.r.fire(busy.labelled('Loans & debts','NativeSelect'),'onChange',{target:{value:'loan'}});
 busy.r.fire(busy.r.find(byType('PaymentForm')),'onDraftState',false,true);
 assert.equal(busy.labelled('Loans & debts','NativeSelect').props.disabled,true);
 assert.equal(busy.r.find(byType('DialogClose')).props.disabled,false,'the close button follows the page busy state');
 busy.r.fire(busy.r.find(byType('Dialog')),'onOpenChange',false);
 assert.ok(busy.state.editing,'a payment being saved keeps the dialog open');
});

test('the sample workspace records only mortgage payments; a loan repayment says it needs a signed-in workspace',t=>{
 const debts=[record('loan','Loan',{amount:2500}),record('home','Mortgage',{amount:150000})];
 const payments={mortgage:async()=>{},tracker:async()=>{},planning:async()=>{}};
 const d=dialog(t,expense(),{editingCashFlow:true,demo:true,planning:planning({records:debts}),payments});
 d.r.fire(d.r.find(byType('Tabs')),'onValueChange','debt');
 d.r.fire(d.labelled('Loans & debts','NativeSelect'),'onChange',{target:{value:'loan'}});
 assert.ok(d.r.find(node=>node.type==='p'&&text(node)==='Debt repayments are available in your signed-in workspace.'));
 assert.equal(d.r.all(byType('PaymentForm')).length,0);
 assert.ok(d.r.find(byType('FormFooter')),'the footer stays so the dialog can be closed');
 d.r.fire(d.labelled('Loans & debts','NativeSelect'),'onChange',{target:{value:'home'}});
 assert.equal(d.r.find(byType('PaymentForm')).props.plan.kind,'mortgage');
 assert.equal(d.r.all(byType('FormFooter')).length,0);
 const nothing=dialog(t,expense(),{editingCashFlow:true,payments});
 nothing.r.fire(nothing.r.find(byType('Tabs')),'onValueChange','debt');
 assert.ok(nothing.r.find(node=>node.type==='p'&&text(node)==='No outstanding debts. Add one in Loans & debts first.'));
 const loading=dialog(t,expense(),{editingCashFlow:true,payments,planning:planning({},{loading:true})});
 assert.equal(loading.r.find(byType('LoadingPlaceholder')).props.label,'Loading records…');
 const failed=dialog(t,expense(),{editingCashFlow:true,payments,planning:planning({},{error:'Records are unavailable.'})});
 assert.ok(failed.r.all(node=>node.props.role==='alert').length>=1);
 // Where payments cannot be saved, the tab is not offered at all.
 assert.equal(dialog(t,expense(),{editingCashFlow:true}).r.all(byType('TabsTrigger')).length,0);
});

test('Add expense records one payment: no Repeats, a cash account, and the Debt tab',t=>{
 const d=dialog(t,expense({frequency:'Once'}),{editingCashFlow:true});
 assert.equal(d.r.all(byType('ScheduleFields')).length,0);
 assert.equal(d.r.all(byType('CashAccountField')).length,1);
 const names=d.r.all(byType('RecordNameInput'));
 assert.equal(names.length,1);
 assert.deepEqual([names[0].props.optional,names[0].props.label],[undefined,'Name'],'every expense needs a name');
});

test('Investments’ Add asset opens a dialog of the same name, whatever kind it starts on (I18N-013)',t=>{
 const d=dialog(t,record('new','Cash'),{recordKinds:finance.assetRecordKinds});
 assert.equal(d.title(),'Add asset');
 assert.equal(d.hint(),'Record an existing account balance. This adds to your assets; it does not record income or transfer money.');
});

test('a due bill of another category moves the expense into it, and a later category change lets the bill go',t=>{
 const rent=record('rent','Rent expense',{frequency:'Monthly',date:'2026-09-01',amount:900});
 const d=dialog(t,expense(),{editingCashFlow:true,planning:planning({records:[record('acct','Cash'),rent],occurrences:[]})});
 const bills=d.select('','rent');
 d.r.fire(bills,'onChange',{target:{value:'rent'}});
 assert.equal(d.state.editing.kind,'Rent expense','the bill\'s own category');
 assert.equal(d.state.editing.occurrence_record_id,'rent');
 assert.equal(d.state.editing.amount,45.5,'an amount already typed is kept');
 const category=d.r.find(node=>node.type==='GroupedPicker'&&node.props.label==='Category');
 d.r.fire(category,'onChange','Living expense');
 assert.equal(d.state.editing.occurrence_record_id,null,'a Living expense does not pay the rent');
 d.r.fire(d.select('','rent'),'onChange',{target:{value:''}});
 assert.equal(d.state.editing.occurrence_record_id,null);
});

test('new vested shares have one date: the vesting date, which the opening date follows, never later than today',t=>{
 const d=dialog(t,record('new-vest','Equity compensation',{name:'AAPL',opened_on:'2026-09-30'}));
 const dates=d.r.all(node=>node.type==='DatePicker');
 assert.equal(dates.length,1,'no opening or purchase date beside it');
 assert.equal(d.labelled('Vesting date').children[0],'Vesting date');
 d.r.fire(d.labelled('Vesting date','DatePicker'),'onChange','2026-08-15');
 assert.deepEqual([d.state.editing.date,d.state.editing.opened_on],['2026-08-15','2026-08-15']);
 d.r.fire(d.labelled('Vesting date','DatePicker'),'onChange','2027-01-10');
 assert.deepEqual([d.state.editing.date,d.state.editing.opened_on],['2027-01-10','2026-09-30'],'shares that vest later open today');
});
