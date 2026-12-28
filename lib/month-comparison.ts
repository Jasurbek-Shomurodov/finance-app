export type MonthComparison = {
 /** Last month up to this day, and all of it. */
 byThisDay: number; whole: number;
 /** This month so far less last month by this day: like with like while the month runs. */
 change: number;
 /** `change` as a share of last month by this day. Null when that was nothing or below zero: a percentage of it says
  * nothing (a loss that shrank would read as a fall). */
 percent: number | null;
};

/** A month's running figure against last month's, all in one currency. Pure: the dashboard's Spent and Saved tiles. */
export function compareMonths({ current, byThisDay, whole }: { current: number; byThisDay: number; whole: number }): MonthComparison {
 const change = current - byThisDay;
 return { byThisDay, whole, change, percent: Math.round(byThisDay) > 0 ? change / byThisDay * 100 : null };
}
