// Clean Hourly Solana Paper Bot — mean-reversion "buy the dip" on 1h bars.
//
// Idea (from the dev-window sweep, 136 hourly bars, Oct 2026): in a falling
// market every plain momentum rotation lost money (best -62 USDC; buy-and-hold
// SOL -870 USDC), while buying the deepest 24h dips and rotating every 12
// bars earned +614.87 USDC (+6.15%, max drawdown 2.12%, 14 trades, both
// halves of the window positive, still +558.87 USDC at 2x fees). The edge is
// hourly mean reversion in the SOL ecosystem: a symbol down >3% over 24h
// tends to bounce within the next 12-24h, while the trend filter keeps the
// bot in cash when nothing has dipped enough.
//
// Rules, all deterministic (no randomness, no wall clock, no network):
//   - Every 12 bars, rank all 7 symbols by trailing 24-bar return, worst first.
//   - Target = up to 3 symbols whose 24-bar return is below -3%.
//   - Sell every held symbol outside the target, and every position held
//     12 bars or more (forced rotation: dips are rented, not married).
//   - Buys are deferred one batch after a sell bar, because a sell's
//     proceeds only land at the next open and never fund a buy of the same
//     reply; otherwise buys go out on the rebalance bar itself.
//   - Buys split the cash evenly over the incoming symbols, each capped at
//     25% of equity (the harness cap), and never below the $1 minimum.
//   - Long only, no leverage, no shorts. Ties break by symbol code-unit
//     order; comparisons are exact BigInt cross-multiplications.

import { BPS, runBars, type BarsState, type BuyInput, type OrderInput } from './vendor/makefun-bars.ts';

const LOOKBACK_BARS = 24;
const REBALANCE_BARS = 12;
/** Enter only a symbol down more than 3% over the lookback: now*100 < then*97. */
const DIP_NUM = 97;
const DIP_DEN = 100;
/** The most symbols held at once. */
const DIP_TOP_N = 3;
/** A position is force-rotated once it has been held this many bars. */
const MIN_HOLD_BARS = 12;
const MAX_SLIPPAGE_BPS = 10_000;

/** Each universe symbol's latest close as of every batch so far (null before its first bar), by seq. */
const history = new Map<string, (bigint | null)[]>();
/** The fill bar of each currently held position (set when its buy fills). */
const entryBar = new Map<string, number>();
/** The next rebalance bar; set from hello: max(LOOKBACK_BARS, the warm-up's batches). */
let nextRebalance = LOOKBACK_BARS;
/** The symbols to buy on this batch, chosen on the rebalance bar before it (whose sells have now filled). */
let entering: string[] | null = null;

/** How many symbols it holds at most: n, DIP_TOP_N unless a cap is tighter. */
const slots = (state: BarsState) => Math.min(DIP_TOP_N, state.hello.caps.max_open_positions, state.hello.caps.max_orders_per_bar);

/** Trailing 24-bar return of `symbol` as of batch `seq`, as a fraction (now - then) / then, or null. */
function dipReturn(state: BarsState, symbol: string, seq: number): { now: bigint; then: bigint } | null {
  const closes = history.get(symbol);
  if (!closes) return null;
  const now = closes[seq];
  const then = closes[seq - LOOKBACK_BARS];
  if (now === null || now === undefined || then === null || then === undefined) return null;
  return { now, then };
}

/** True when the symbol is down more than 3% over the lookback (exact integer math). */
function isDip(state: BarsState, symbol: string, seq: number): boolean {
  const r = dipReturn(state, symbol, seq);
  if (r === null) return false;
  return r.now * BigInt(DIP_DEN) < r.then * BigInt(DIP_NUM);
}

/** The target: up to n symbols with the worst trailing 24-bar return, all of them dips. */
function target(state: BarsState, seq: number): string[] {
  const ranked: { symbol: string; now: bigint; then: bigint }[] = [];
  for (const { symbol } of state.hello.symbols) {
    const r = dipReturn(state, symbol, seq);
    if (r !== null && isDip(state, symbol, seq)) ranked.push({ symbol, now: r.now, then: r.then });
  }
  // Worst first: now_a / then_a < now_b / then_b, exactly; Array.prototype.sort
  // is stable, so ties keep universe order.
  ranked.sort((a, b) => {
    const l = a.now * b.then;
    const r = b.now * a.then;
    return l < r ? -1 : l > r ? 1 : 0;
  });
  return ranked.slice(0, slots(state)).map((x) => x.symbol);
}

/** Buy orders for the incoming symbols: cash split evenly, capped at 25% of equity. */
function buys(state: BarsState, symbols: readonly string[]): BuyInput[] {
  const { caps, fees } = state.hello;
  const room = slots(state) - state.positions.size;
  const coming = symbols.filter((s) => !state.positions.has(s) && state.close(s) !== null).slice(0, room > 0 ? room : 0);
  if (coming.length === 0) return [];
  const even = state.cash / BigInt(coming.length);
  const byWeight = (BigInt(caps.max_weight_bps) * state.equity) / BPS;
  const slice = even < byWeight ? even : byWeight;
  if (slice === 0n || slice < BigInt(fees.min_notional_quote_units)) return [];
  return coming.map((symbol) => ({ side: 'buy', symbol, notional_quote_units: slice, max_slippage_bps: MAX_SLIPPAGE_BPS }));
}

await runBars({
  onHello(state) {
    nextRebalance = Math.max(LOOKBACK_BARS, state.warmupBars);
  },
  onBatch(state, batch) {
    // Record fills first: a buy that filled this batch opens its holding clock.
    for (const fill of batch.fills) {
      if (fill.status === 'filled' && fill.side === 'buy') entryBar.set(fill.symbol, batch.seq);
      if (fill.status === 'filled' && fill.side === 'sell') entryBar.delete(fill.symbol);
    }
    for (const { symbol } of state.hello.symbols) {
      const closes = history.get(symbol) ?? [];
      closes.push(state.close(symbol));
      history.set(symbol, closes);
    }
    if (entering !== null) {
      const orders = buys(state, entering);
      entering = null;
      return orders;
    }
    if (batch.seq < nextRebalance) return [];
    nextRebalance = batch.seq + REBALANCE_BARS;
    const want = target(state, batch.seq);
    const sells: OrderInput[] = [...state.positions]
      .filter(([symbol]) => !want.includes(symbol) || batch.seq - (entryBar.get(symbol) ?? batch.seq) >= MIN_HOLD_BARS)
      .map(([symbol, p]) => ({ side: 'sell', symbol, qty: p.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }));
    if (sells.length === 0) return buys(state, want);
    entering = want;
    return sells;
  },
});
