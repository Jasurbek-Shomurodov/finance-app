import { income, expenses, type Entry } from './finance';
import type { Category } from './planning';

/** The labels a transaction's category reads as: the added category alone when it has one (the general kind it is saved
 * under is bookkeeping, not a second category), else its kind. Bonus is a payment type, so it stays beside an added one. */
export function categoryLabels(record:Pick<Entry,'kind'|'custom_category_id'|'payment_type'>, customName:string|undefined, t:(key:string)=>string):{kind:string;label:string}[] {
 const bonus=record.payment_type==='bonus',general={kind:record.kind,label:t(bonus?'Bonus':record.kind)};
 if(!record.custom_category_id||!customName)return [general];
 const custom={kind:record.custom_category_id,label:customName};
 return bonus?[general,custom]:[custom];
}

/** Added categories use the corresponding general cash-flow kind for calculations. */
export function selectTransactionCategory(entry:Entry, selected:string, categories:Category[], direction:Category['direction']):Entry {
 const defaults=direction==='income'?income:expenses;
 if(defaults.includes(selected))return {...entry,kind:selected as Entry['kind'],custom_category_id:null};
 const category=categories.find(item=>item.id===selected&&item.direction===direction);
 if(!category)return entry;
 return {...entry,kind:direction==='income'?'Other income':'Other expense',custom_category_id:category.id};
}
