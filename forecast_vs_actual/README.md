# Forecast vs actual and period over period: UI mockup

A standalone copy of the **Forecast vs actual** tab of an MBS net interest income (NII) application, on representative
data. Open `index.html` in a browser: one file, no install, no server.

It answers three questions for a book of agency MBS positions held at a series of period ends:

1. **Forecast vs actual.** The forecast made at the start of a period said NII would be F; it was A. What explains A − F?
2. **Actual period over period.** Why was NII this quarter different from last quarter?
3. **Forecast revision.** Why does the newer forecast differ from the older one over the same future months?

Full formulas, the data contract, the engine hook and worked numbers are in [IMPLEMENTATION.md](IMPLEMENTATION.md).

> **Data.** The book is illustrative: agency pools built from public pool-factor disclosures (so paydowns are real) with
> representative trades, and forecasts from a reference forecaster. Not affiliated with, or based on internal data of,
> any agency or company.

---

## How to use the page

The bar at the top sets everything on the page:

| Control | What it does |
|---|---|
| **View** | *Forecast vs actual* or *Period over period* |
| **Months** | A quarter (Jan–Mar, Apr–Jun, Jul–Sep 2026), or a longer window from the list (Jan–Jun, Jan–Sep, Apr–Sep) |
| **Compared with** | The *runoff* forecast or the *purchase-plan* forecast made at the start of the window (the forecasting engine's policy toggle) |
| **Assumed in actuals** | Funding spread over SOFR and cash yield over SOFR. Neither is observed in the data; changing them re-prices the actuals live |

The state is kept in the address: `index.html#pop,plan,2026-06` opens the period-over-period view, purchase-plan
forecasts, the window ending June 2026. Every card has a CSV button; every **(i)** explains its item.

Each actual number carries a tag:

| Tag | Meaning |
|---|---|
| **Observed** | In the data: positions, SOFR, the filed forecast, recorded trades |
| **Derived** | Computed from observed data by a stated rule: principal from the change in UPB, monthly balances, speeds |
| **Assumed** | A parameter not in the data: funding spread on actuals, cash yield, trade timing when trades are inferred |

## View 1: Forecast vs actual

**Headline row.** Forecast NII, actual NII, variance ($ and %), prepayment speed (actual vs forecast CPR), purchases,
average balance; then a one-line verdict naming the largest drivers, e.g. *"Jul–Sep 2026: actual NII $329.2m against
$270.1m in the runoff forecast of 2026-06-30 (+$59.1m). Largest drivers: SOFR +$41.5m, purchases +$17.8m, sales
−$1.2m."*

**Bridge (waterfall + table).** From the forecast to the actual, one input at a time; the steps add up exactly:

| Step | What changes |
|---|---|
| Forecast as filed | The forecast's NII for these months |
| Replication | The forecast recomputed from its own per-CUSIP balances with the page's arithmetic. Zero when the arithmetic matches the forecasting engine: the check that the bridge is valid |
| Short rates (SOFR) | Actual SOFR replaces the forecast's (reinvestment income and funding cost) |
| Rate effect on prepayments | The start holding re-projected by the prepayment model at the actual mortgage rates: how much of the speed difference the rate path explains |
| Prepayment speeds (model error) | Actual paydowns replace the model's speeds at actual rates |
| Purchases | Runoff forecast: bonds bought, from their purchase month. Plan forecast: *volume* (the plan's lots scaled to what was bought), then *what was bought* (actual coupons and timing) |
| Sales | Positions sold: coupon given up from the sale month |
| Residual | Actual minus the steps; zero by construction (a check) |
| Funding spread and cash yield | The assumed actual spreads vs the forecast's |
| Actual (derived) | NII from derived balances, principal and trades, actual SOFR and the assumed spreads |

**Lines.** Coupon interest, reinvestment income, funding cost and NII, forecast vs actual, with memo rows (scheduled and
prepaid principal, purchases, sales, average balance, cash and funded balance).

**NII by month.** Every forecast as made (dashed) against the actual (solid); the selected window is shaded.

**Prepayment speeds.** For the positions held at the start of the window: the forecast as filed, the model re-run at
actual rates, and the actual speed from the change in UPB. The gap *forecast → model at actual rates* is what the rate
path explains; *model → actual* is the model's own error (A/E). By month, by incentive bucket (WAC − actual mortgage
rate) and by cohort, with the NII effect of each cohort's speed error and its largest CUSIPs.

**Balances and trades.** The UPB roll *start + bought − sold − scheduled − prepaid = end*, checked against the end
snapshot to the dollar; where the trades come from (trade file, inferred from original face, or inferred from balances);
the largest trades; flagged CUSIPs.

**Rates.** Each forecast's SOFR and 30-year mortgage-rate path against the actual.

## View 2: Period over period

**Actual NII by quarter.** Coupon interest, reinvestment income, funding cost and NII per quarter, with average balance,
cash, coupon yield and SOFR.

**What changed from one quarter to the next.** Rate / volume / mix per line: the change in balance at the earlier rate,
plus the later balance times the change in rate (coupon mix, cash yield, SOFR and spread). The parts add up to the change
in NII.

**Forecast revision.** Both forecasts on the same 12 months after the newer date, bridged: book and cash at the new
date, short-rate outlook, prepayment outlook, prepayment model change, funding spread, replication. Pick the pair of
dates with the buttons.

**Assumptions and data** (both views). Every assumption, its setting and the data that would replace it; the data
checks (trade method, factor-date convention, balance roll, fill rules).

## How it fits into the application

The tab sits in the application's top navigation beside the scenario view, the model catalogue and the supporting
analyses (here those links are shown but inactive). It does not change how forecasts are made; it reads what the
application and the position system already produce.

```
position snapshots ─┐
forecast runs ──────┼─> period store ─> validate ─> actuals ─> bridges ─> fva.json ─> this page
actual rates ───────┘        (optional: trades, pool factors)      ↑
                                                  re-forecast hook (the NII engine, called with actual rates)
```

| Piece | What it is |
|---|---|
| **Period store** | One folder: `positions` (CUSIP, current face, coupon; optional original face, factor, WAC/WAM), `forecasts` (one row per forecast: date, runoff/plan, funding spread), `forecast_monthly` and `forecast_cusip` (the forecast's monthly totals and per-CUSIP balances), `rates_actual` (SOFR, 30-year mortgage rate). Optional `trades` and `factors` |
| **Validation** | Required columns, dates, the forecast's NII identity and balance roll, per-CUSIP sums, rate coverage, and which factor-date convention the snapshots use |
| **Actuals** | Monthly balance, scheduled and prepaid principal, purchases and sales per CUSIP between snapshots, from (best first) the trade file, original face with pool factors, or balances alone (trades inferred and flagged) |
| **Bridges** | Each step re-runs one small function, the line evaluator (coupon on par balance + reinvested principal at SOFR − funding at SOFR + spread on par balance plus cash), with one input changed |
| **Re-forecast hook** | Calls the NII engine with actual rates for two steps (rate effect on prepayments; the revision walk's book step). Optional: without it those steps merge into their neighbours and the page says so |
| **Output** | `fva.json` (everything the page shows) and this page; rebuilt after each period-end close and new forecast run |

Connections to the rest of the application:

- **Purchase policy:** a purchase-plan forecast's lots are its plan; the purchase steps compare plan with actual.
- **Prepayment model monitoring:** the A/E by cohort and incentive is the model's out-of-time test each period.
- **Funding:** when funding actuals exist they replace the assumed spread, and the tag becomes Observed.
- **Market value:** with price and duration by CUSIP at each date, a market-value bridge can sit beside the NII bridge.

## Files

| File | |
|---|---|
| `index.html` | The mockup (data inlined) |
| `README.md` | This page |
| `IMPLEMENTATION.md` | Data contract, conventions, every formula, the engine hook, plug-in steps, worked numbers, tests |
