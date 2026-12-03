/** A holding's quantity, purchase price per unit and total purchase cost: the two entered last decide the third. */
export type HoldingCostField = 'quantity' | 'cost' | 'total';
export type HoldingCost = { quantity: number; cost: number; total: number; /** The fields the person entered last, newest first, at most two; a field emptied again leaves the list. */ recent: HoldingCostField[] };

const fields: readonly HoldingCostField[] = ['quantity', 'cost', 'total'];
// Where fewer than two were typed, a value already there makes up the pair: a price (often a quote) first.
const fillers: readonly HoldingCostField[] = ['cost', 'quantity', 'total'];
// Unit quotes, fractional units and the worked-out total keep up to eight decimals, as `formatMoney`'s unitPrice does,
// so a product such as 0.1 × 3 is stored as 0.3 rather than 0.30000000000000004.
const unit = (value: number) => Math.round(value * 1e8) / 1e8;
const usable = (value: number) => Number.isFinite(value) && value > 0;

/** A saved or new holding: the total follows its quantity and unit price. */
export function holdingCostStart(quantity: number, cost: number): HoldingCost {
 return { quantity, cost, total: unit(quantity * cost), recent: ['quantity', 'cost'] };
}

/** The field worked out from the other two, or null while fewer than two hold an amount. The two it is worked out from
 * are the ones entered last; where fewer than two were entered, a field that already holds an amount (a price a quote
 * filled in, a saved quantity) makes up the pair, the unit price first. */
export function derivedHoldingField(state: HoldingCost): HoldingCostField | null {
 const entered = state.recent.filter(field => usable(state[field]));
 const sources = [...entered, ...fillers.filter(field => !entered.includes(field) && usable(state[field]))].slice(0, 2);
 return sources.length < 2 ? null : fields.find(field => !sources.includes(field))!;
}

/** The derived field worked out again from the other two. `keep` is never overwritten: the field being typed in, or a
 * price a quote just filled in. A worked-out field stops counting as typed; a division by zero leaves it as it was. */
function settle(state: HoldingCost, keep: HoldingCostField): HoldingCost {
 const derived = derivedHoldingField(state);
 if (!derived || derived === keep) return state;
 const value = derived === 'total' ? unit(state.quantity * state.cost)
  : derived === 'cost' ? (state.quantity > 0 ? unit(state.total / state.quantity) : state.cost)
  : (state.cost > 0 ? unit(state.total / state.cost) : state.quantity);
 return { ...state, [derived]: value, recent: state.recent.filter(field => field !== derived) };
}

/** One entered value, with the third field worked out from the two entered last. An emptied field (zero) stops counting
 * as entered and empties the field worked out from it, so the values never fight: nothing is filled in again under the
 * cursor, and nothing stale is left behind. */
export function changeHoldingCost(state: HoldingCost, field: HoldingCostField, value: number): HoldingCost {
 const amount = usable(value) ? value : 0, before = derivedHoldingField(state);
 const others = state.recent.filter(item => item !== field);
 const next = { ...state, [field]: amount, recent: amount > 0 ? [field, ...others].slice(0, 2) : others };
 if (amount === 0 && before && before !== field) next[before] = 0;
 return settle(next, field);
}

/** A value filled in for the person, such as a quoted price: it does not count as entered, but the third field follows it. */
export function fillHoldingCost(state: HoldingCost, field: HoldingCostField, value: number): HoldingCost {
 return settle({ ...state, [field]: usable(value) ? value : 0 }, field);
}

/** The total as the field shows it: as typed, or a worked-out total in whole amounts. */
export const shownHoldingTotal = (state: HoldingCost) => state.recent.includes('total') ? state.total : Math.round(state.total);
