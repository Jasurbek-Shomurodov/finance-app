// One day for a unit test that reads "today". A test that does month arithmetic on the real clock passes on the 13th
// and fails on the 31st, on 1 January or on 29 February: main went red three times on 30 and 31 December 2026 that way.
//
//   import { fixClock } from './helpers/fixed-clock.mjs';
//   const today = fixClock();                // before the first read of the clock: the browser tests' day
//   fixClock('2028-02-29T12:00:00+05:00');   // or a day the test is about
//
// The clock is moved, not stopped, as in the browser tests (e2e/fixed-clock.mjs, which cannot be imported: it moves
// the clock of whoever loads it): it starts at that moment and ticks on, so timers and waits behave as usual, and a
// test may still stop it with `t.mock.timers`. Code loaded through `loadTS` and the component renderer shares this
// global, so `depositToday()`, `new Date()` and `Date.now()` all answer the same day.
//
// To prove that a test which does NOT pin its day holds on an awkward one, load this file first with TEST_NOW set:
//   TEST_NOW=2027-01-31T12:00:00+05:00 NODE_OPTIONS='--import=./tests/helpers/fixed-clock.mjs' npm run test:file -- tests/x.mjs
// A test's own `fixClock` call comes later and wins, so a pinned test stands on its own day whatever TEST_NOW says.
const RealDate = globalThis.Date;

/** Noon in Tashkent on a mid-month weekday, the browser tests' day. */
export const fixedNow = '2030-03-13T12:00:00+05:00';

/** Moves this process's clock so that now is `at` (an ISO moment); returns the Tashkent day that is, `YYYY-MM-DD`. */
export function fixClock(at = fixedNow) {
  const start = RealDate.parse(at);
  if (!Number.isFinite(start)) throw Error(`fixClock: not a moment: ${at}`);
  const offset = start - RealDate.now();
  class ShiftedDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [RealDate.now() + offset])); }
    static now() { return RealDate.now() + offset; }
  }
  // Called without `new`, Date returns a string of the current time.
  globalThis.Date = new Proxy(ShiftedDate, { apply: () => new ShiftedDate().toString() });
  return new RealDate(start + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** The real clock back, for a test that moved it for part of a file. */
export function realClock() { globalThis.Date = RealDate; }

if (process.env.TEST_NOW) fixClock(process.env.TEST_NOW);
