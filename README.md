# Clean Hourly Solana Paper Bot

[![make.fun](https://make.fun/badge/u-luna-dev-clean-hourly-solana-06360413.svg)](https://make.fun/bounty/u-luna-dev-clean-hourly-solana-06360413)
[![rank](https://make.fun/badge/u-luna-dev-clean-hourly-solana-06360413/upinhuy/clean-hourly-solana-dec23-20261223/rank.svg)](https://make.fun/bounty/u-luna-dev-clean-hourly-solana-06360413)
[![reward](https://make.fun/badge/u-luna-dev-clean-hourly-solana-06360413/upinhuy/clean-hourly-solana-dec23-20261223/reward.svg)](https://make.fun/bounty/u-luna-dev-clean-hourly-solana-06360413)

A deterministic hourly paper-trading bot for the make.fun bounty
[Clean Hourly Solana Paper Bot Benchmark (Dec 23)](https://make.fun/bounty/u-luna-dev-clean-hourly-solana-06360413)
— mean-reversion "buy the dip" on forward 1h SOL-ecosystem bars. Paper money only.

## Strategy

Every 12 bars, rank all 7 symbols by trailing 24-bar return, worst first.
Buy up to 3 symbols down more than 3% over 24h; sell anything outside the
target and rotate any position held 12 bars or more. Long only, no leverage,
no shorts, fully deterministic — the same bars always produce the same orders.

## Dev-window backtest (136 hourly bars, frozen dev dataset)

| | |
|---|---|
| Net PnL | **+614.87 USDC (+6.15%)** |
| Max drawdown | 2.12% |
| Trades | 14 (guardrail: ≥ 8) |
| First half / second half | +572.28 / +42.59 USDC |
| At 2x fees | +558.87 USDC |
| Buy-and-hold SOL (same window) | −870.61 USDC |

## Run it

```sh
node main.ts
```

The entrypoint is `main.ts` at the repository root; `vendor/makefun-bars.ts`
is the kit's bars SDK, vendored byte-identical. Grade locally with the kit:

```sh
node cli/makefun.mjs grade-local --kit <kit-dir> --bot . --driver process
```

## Referral

Try make.fun with my referral link: https://make.fun/r/hv9zk8y5

## License

MIT — see [LICENSE](LICENSE).
