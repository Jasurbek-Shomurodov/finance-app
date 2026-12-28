/** Dashboard cards and where they start: two columns. Any card can be dragged to either column or hidden. */
const dashboardCards = {
 // What the first screen should answer, top down. Wide column: net worth, then where this month's money is going and
 // what to improve, whether its pace and budget are on track, then income and the plan. Narrow column, under the key
 // figures (spent, saved and safe to spend): what needs doing now (overdue and due payments), then goals and recent activity, and
 // the allocation, which changes slowest, last.
 left: ['net_worth', 'where', 'spending', 'budget', 'income', 'commitments'],
 right: ['upcoming', 'goals', 'transactions', 'allocation'],
} as const;
export type DashboardCard = (typeof dashboardCards)[keyof typeof dashboardCards][number];
export type DashboardColumn = 'left' | 'right';
export const dashboardColumnIds: readonly DashboardColumn[] = ['left', 'right'];
export const dashboardCardIds: readonly DashboardCard[] = [...dashboardCards.left, ...dashboardCards.right];
/** Cards that were removed. Saved layouts may still name them; they load and are dropped. Lowest balance ahead
 * lives on in Cash flow's Forecast, and What to improve warns before cash goes below zero; Business tracking lives on in Reports. */
export const retiredDashboardCards = ['recap', 'forecast', 'business'] as const;
export const dashboardCardLabels: Record<DashboardCard, string> = {
 net_worth: 'Net worth', where: 'Where it is going', spending: 'Spending pace', budget: 'Budget', commitments: 'Monthly commitments', allocation: 'Asset allocation',
 goals: 'Goals', transactions: 'Transactions', upcoming: 'Upcoming payments', income: 'Income over time',
};
export type DashboardLayout = { columns: Record<DashboardColumn, DashboardCard[]>; hidden: DashboardCard[] };
// Every card starts shown; Customize hides any of them.
export const defaultDashboardLayout: DashboardLayout = { columns: { left: [...dashboardCards.left], right: [...dashboardCards.right] }, hidden: [] };

const defaultColumn = (card: DashboardCard): DashboardColumn => (dashboardCards.left as readonly string[]).includes(card) ? 'left' : 'right';
const isCard = (id: unknown): id is DashboardCard => (dashboardCardIds as readonly unknown[]).includes(id);

/** A saved layout made whole: unknown or repeated ids dropped, new cards put where the default layout has them in
 * their column (Where it is going under Net worth, not at the foot of a column its owner arranged before it existed).
 * Older saves kept one `order` list with fixed columns; they are read into the same columns. */
export function normalizeLayout(saved: unknown): DashboardLayout {
 const value = (saved ?? {}) as { columns?: Partial<Record<DashboardColumn, unknown[]>>; order?: unknown[]; hidden?: unknown[] };
 const seen = new Set<DashboardCard>();
 const take = (ids: unknown[] | undefined) => (ids ?? []).filter((id): id is DashboardCard => isCard(id) && !seen.has(id) && !!seen.add(id));
 const columns: Record<DashboardColumn, DashboardCard[]> = value.columns
  ? { left: take(value.columns.left), right: take(value.columns.right) }
  : (() => { const order = take(value.order); return { left: order.filter(card => defaultColumn(card) === 'left'), right: order.filter(card => defaultColumn(card) === 'right') }; })();
 for (const card of dashboardCardIds) if (!seen.has(card)) {
  const column = defaultColumn(card);
  columns[column].splice(Math.min(dashboardCards[column].findIndex(item => item === card), columns[column].length), 0, card);
 }
 // Nothing saved yet starts with the default hidden cards; a saved layout keeps exactly what its owner hid.
 return { columns, hidden: value.hidden ? [...new Set(value.hidden.filter(isCard))] : [...defaultDashboardLayout.hidden] };
}

/** The visible cards of each column, in the saved order. */
export function dashboardColumns(layout: DashboardLayout): Record<DashboardColumn, DashboardCard[]> {
 const shown = (column: DashboardColumn) => layout.columns[column].filter(card => !layout.hidden.includes(card));
 return { left: shown('left'), right: shown('right') };
}

export const columnOf = (layout: DashboardLayout, card: DashboardCard): DashboardColumn => layout.columns.left.includes(card) ? 'left' : 'right';

/** Takes a card out of its column and puts it at `index` of `column` (clamped), as a drag and drop does. */
export function placeCard(layout: DashboardLayout, card: DashboardCard, column: DashboardColumn, index: number): DashboardLayout {
 const columns = { left: layout.columns.left.filter(item => item !== card), right: layout.columns.right.filter(item => item !== card) };
 columns[column].splice(Math.max(0, Math.min(index, columns[column].length)), 0, card);
 return { ...layout, columns };
}

/** Where a dragged card lands when it is dropped on `over`: a card, or a column (its end). */
export function dropCard(layout: DashboardLayout, card: DashboardCard, over: DashboardCard | DashboardColumn): DashboardLayout {
 if (over === card) return layout;
 if (over === 'left' || over === 'right') return placeCard(layout, card, over, Infinity);
 const column = columnOf(layout, over);
 return placeCard(layout, card, column, layout.columns[column].indexOf(over));
}

export const toggleCard = (layout: DashboardLayout, card: DashboardCard): DashboardLayout =>
 ({ ...layout, hidden: layout.hidden.includes(card) ? layout.hidden.filter(item => item !== card) : [...layout.hidden, card] });

/** The dashboard's shown cards by column from the saved workspace preferences, the default layout when none is saved:
 * the drawer's shimmer draws the dashboard in this order before the screen itself has loaded. */
export function savedDashboardColumns(preferences: readonly { key: string; data: unknown }[]) {
 const saved = preferences.find(item => item.key === 'dashboard');
 return dashboardColumns(normalizeLayout(saved ? saved.data : defaultDashboardLayout));
}
