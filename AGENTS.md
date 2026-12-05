<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep virtual portfolio selection in `virtual-portfolios.server.ts` as a read-only consumer of frozen Engine outputs; this preserves Engine 1.0/1.1 decisions.
- Price new B3 virtual entries from a fresh received closed 15m candle, keep frozen stops/targets, and mark the quote as indicative; the delayed provider cannot prove an executable fill.
- Settle B3 virtual day trades from post-entry closed 15m candles using stop/target, a +1R-activated trailing stop derived only from prior closes, or regular-session close; keep this separate from the frozen Outcome Engine so historical evaluations remain unchanged.
- Keep US_ETF_RESEARCH on inactive US assets and market-scoped backtest runs; protect CSV imports with a server-validated CPF/password session while leaving research reads public, because the B3 live cycle and frozen Engine 1.0 decisions must remain untouched.
- Keep first-run US status and own-ETF comparisons read-only in the historical-test view, with paged outcome/candle reads; this avoids the API's 1,000-row ceiling without changing frozen decisions or historical data.
- Keep US forward simulation in `us-research/live.server.ts` and `/agora-us`, scoped by its own portfolio key and analysis mode; use US close-timestamp candles and frozen configuration so B3 decisions, collection, outcomes and totals remain unchanged.
- Centralize execution assumptions in `simulation-policy.ts`; reprice historical UI projections from recorded gross results without overwriting original trades, so cost comparisons remain auditable.
- Keep alternative exits in read-only `simulation-shadow.ts` research using frozen decision snapshots and separate historical/forward data windows; never feed exploratory results back into the Engine or live exits.
- Store sampled Alpaca IEX bid/ask quotes in `us_execution_quotes`, separate from Engine candles; only new quote-backed US trades use sampled execution exits, and never submit broker orders. This preserves historical data while making provider coverage and remaining signal latency auditable.
- Gate US Alpaca collection with Alpaca's official `/v2/calendar` (`market-calendar.ts`), falling back to 09:30–16:00 with a warning if unavailable; holidays and early closes must not create false System Health errors.
- Keep time-of-day shadow scenarios in read-only `us-research/hour-shadow.ts` over recorded trades; official entries stay unchanged.
- Keep the B3 swing test (`b3-swing.ts`, `/swing-b3`) as a read-only replay with its own 0.06% cost: live 1h APROVADO signals on 15m bars, and for assets added later the recorded Engine 1.0 replay run on 1h bars until live history exists; it never writes trades or changes the Agora/Engine.
- ELET3 is priced from Yahoo `AXIA3.SA` (Eletrobras ticker change); keep the app symbol so history stays linked.
- Keep Engine 2.0 (Shadow) in read-only `engine2-shadow.ts` (+ `engine2-b3-research.ts`, `us-research/engine2-us.ts`): it filters frozen Engine 1.0 APROVADO decisions from 30/11/2026 (no trend continuation, US from 10:00 NY) and uses touch-activated +1R trailing; it never writes trades, so Engine 1.0, history and official portfolios stay intact.
- Keep `/painel-simples` read-only (`simple-panel.ts`, rules in `simple-panel-rules.ts`) and free of jargon (no ATR, ADX, Profit Factor, Drawdown or Shadow on screen); it only reads existing portfolios and Engine 2.0 loaders.

- Keep maturity labels in `maturity/stage.ts` and shared badges in `components/maturity-badge.tsx`; use paged SELECT-only reads with isolated failures so research labels never gate signals or portfolios.
