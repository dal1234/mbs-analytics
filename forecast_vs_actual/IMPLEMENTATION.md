# Forecast vs actual and period-over-period bridge: implementation guide

**For:** a team building or porting the Forecast vs actual tab into an MBS NII application.
**What it covers:** what the tab does, the data it reads, every calculation, the one engine hook, how to plug it into
your data and the rest of the application, and worked numbers to check a rebuild against.

The mockup in this folder (`index.html`) was produced by a Python reference implementation that is not included here.
Module names below (`nii/fva/...`, `run_nii.py`) refer to it; nothing depends on that code - every rule and formula is
written out, so the feature can be rebuilt in any stack.

---

## 1. What the tab answers

For any two period-end dates t0 < t1 with MBS positions at both:

1. **Forecast vs actual.** The forecast made at t0 said NII for the months to t1 would be F. Actual NII was A. The
   bridge splits A − F into: short rates (SOFR), the rate effect on prepayments, prepayment speeds (model error),
   purchases (against the purchase plan when the forecast had one), sales, and the assumed funding spread / cash yield.
2. **Actual period over period.** Why NII in one quarter differs from the last: rate / volume / mix per line.
3. **Forecast revision.** Why the forecast made at t1 differs from the one made at t0 over the same 12 future months:
   book and cash at t1, short-rate outlook, prepayment outlook, prepayment model change, funding spread.

It also compares the prepayment speeds the forecast assumed with the speeds implied by the actual change in UPB, by
cohort, incentive bucket and CUSIP.

Every actual number is tagged:

| Tag | Meaning | Examples |
|---|---|---|
| Observed | in the data | positions, SOFR, the filed forecast, recorded trades |
| Derived | computed from observed data by a stated rule | principal from the change in UPB, monthly balances, speeds |
| Assumed | a parameter not in the data | funding spread on actuals, cash yield, trade timing when trades are inferred |

## 2. How it fits together

```
period store (files)  ->  validate  ->  actuals (balances, principal, trades per CUSIP and month)
                                     ->  bridge (re-evaluates NII lines with one input changed at a time)
                                         [optional: re-forecast hook into your NII engine]
                                     ->  fva.json  ->  fva.html (the tab)
```

| Piece | Reference module | Depends on an engine? |
|---|---|---|
| Data contract, validation | `nii/fva/contract.py` | no |
| Month conventions, rates, factor check | `nii/fva/conventions.py` | no |
| Actual balances, trades, speeds | `nii/fva/actuals.py` | no |
| Line evaluator | `nii/fva/evaluate.py` | no |
| Bridges and page data | `nii/fva/bridge.py` | only through the hook |
| Re-forecast hook | `nii/fva/reforecast.py` (`ReferenceHook`) | yes: this is where your engine plugs in |
| Page | `nii/report/fva_template.html`, `fva_page.py` | no |
| Sample data | `nii/fva/sample.py` | yes (builds representative forecasts) |

Commands in the reference app:

```
run_nii.py fva-sample [--degrade B|C]   # representative period store (section 10)
run_nii.py fva-check  [--store DIR]     # validate a store; print the UPB roll, trade methods, flags
run_nii.py fva        [--store DIR] [--no-hook] [--out DIR] [--app-dir DIR]   # build fva.json + fva.html
```

`run_nii.py serve` serves `fva.html` from the app folder (a "not built yet" page until `fva` has run); every app page
links to it from the top navigation.

## 3. The data contract (the period store)

One folder. Each table is `<name>.csv` or `<name>.parquet`. Amounts in dollars, rates and coupons in percent, prices per
100 face. Validation lists every problem; the build refuses to run only on errors.

### 3.1 Required

**positions** - one row per (as_of, cusip)

| Column | Req. | Notes / where to get it |
|---|---|---|
| as_of | yes | period end, a month-end date |
| cusip | yes | |
| current_face | yes | UPB held at as_of (position system) |
| coupon | yes | net pass-through coupon |
| original_face | no, **recommended** | original face held. With it (or `factor`), paydowns are separated from trades exactly |
| factor | no | pool factor used for current_face |
| product | no | 30Y / 20Y / 15Y / 10Y; derived from remaining term if missing |
| wac, wam, wala, orig_term | no | for scheduled principal; fill rules apply (section 5.3) |
| issue_date, story_group, avg_loan_size | no | cohorts, the issue-month factor, the hook's prepayment model |
| book_price, market_price | no | informational (trade cash is at par by default) |

**forecasts** - one row per forecast: `forecast_id`, `forecast_as_of`, `policy` (`runoff` or `plan` - the
purchase-plan toggle), `funding_spread_bp`, optional `prepay_model` (a version string; a change shows in the revision
walk), `notes`. Several forecasts may share an as-of date.

**forecast_monthly** - one row per (forecast_id, month 1..N): `date`, `begin_upb`, `sched_prin`, `prepaid_prin`,
`purchases_face`, `purchases_cost`, `end_upb`, `coupon_interest`, `cash_balance`, `reinvest_income`, `funded_balance`,
`funding_cost`, `nii`, `sofr`, `mtg30`, `funding_spread_bp`. Month 1 is the first accrual month after the forecast date
(section 4). `sofr` in month j is the rate applied in month j; `mtg30` the month-end mortgage rate.

**forecast_cusip** - one row per (forecast_id, cusip, month): `begin_upb`, `sched_prin`, `prepaid_prin`, `end_upb`,
`smm`, `coupon`, `is_plan`, `purchase_face`, `purchase_price`. Lots bought by a purchase plan carry a lot id in
`cusip` (e.g. `PLAN-202604-30Y-5.5`), `is_plan = true`, their coupon, and `purchase_face` in their purchase month.
Sums over CUSIPs must equal forecast_monthly (checked).

**rates_actual** - `date`, `sofr`, `mtg30`, any frequency. The monthly value of each series is the last observation in
the calendar month. Use the same series definitions as the forecast (the reference uses 1M SOFR = the 30-day SOFR
average, and Freddie Mac PMMS 30-year; both on FRED).

### 3.2 Optional

| Table | Columns | Adds |
|---|---|---|
| trades | trade_date, **settle_date**, **cusip**, **side** (buy/sell), original_face and/or current_face, price, accrued | exact trades (method A) |
| factors | cusip, factor_period (YYYYMM), factor, wac, wam, wala | exact monthly paydowns, exact scheduled split, the factor-convention check. Public: agency monthly factor files |
| actual_booked | period, line, amount | booked GL actuals: an "unexplained" step (not built yet) |

**Strong recommendation:** join the public monthly pool-factor files (Fannie, Freddie, Ginnie) even if positions carry
only current face. Original face = current face / factor at the snapshot period, which lifts every CUSIP from method C
to method B or A (section 5.2).

### 3.3 fva.yaml

```yaml
store: <period store folder>
out_dir: <where fva.json / fva.html go>
conventions:
  factor_lag: 1          # see 4.1 - checked against factors when present
assumptions:
  funding_spread_bp: forecast   # 'forecast' (5.7) or a fixed number of bp
  cash_spread_bp: 0.0           # reinvested principal earns SOFR + this
  funding_basis: par            # funded balance = par MBS balance + cash
  reinvest: principal           # only principal is reinvested
  trade_cash: par               # par | price
trade_inference: {max_plausible_cpr: 60, max_cohort_multiple: 3, min_cpr_for_multiple: 30, zero_factor: 1.0e-6}
fill:
  wac_minus_coupon: {30Y: 0.95, 20Y: 0.90, 15Y: 0.77, 10Y: 0.75}
  orig_term: {30Y: 360, 20Y: 240, 15Y: 180, 10Y: 120}
```

## 4. Conventions to confirm

### 4.1 Factor periods and accrual months
A pool's factor for period p is its balance at the start of accrual month p. Accrual month a pays interest on that
balance; its principal is the change from factor p to p+1, received on the 25th of month a+1 (UMBS).

A snapshot dated at the end of calendar month m carries the factor for period **m + factor_lag**:
- `factor_lag: 1` - the balance after month m's borrower payments (the reference app's convention).
- `factor_lag: 0` - the factor published in month m (after month m−1's payments), common in custody systems.

The window between snapshots t0 and t1 is the accrual months **[p(t0), p(t1) − 1]**, and forecast month j is accrual
month p(t0) + j − 1. **Check:** with factors present, validation compares current_face / original_face (or the factor
column) with the factor file at m and m+1 and reports which matches, and errors if fva.yaml says otherwise. Without
factor data, confirm with one CUSIP by hand.

### 4.2 Rates
- SOFR applied in accrual month a = the value at the end of month a−1 (set at the start of the month). This must match
  how your forecast applies SOFR; if your forecast uses the month's average, change `conventions.sofr_for` to match,
  or the "Short rates" step absorbs the difference.
- Borrower rate for prepayments in month a = average of the month-end mortgage rates of a−1 and a−2 (only the hook uses it).

### 4.3 NII arithmetic (must mirror your forecast)
Confirmed for the target forecast: accrual basis; funded balance = **par MBS balance + reinvested cash**; **only principal
is reinvested**; cash earns SOFR (+ cash spread). If any of these differ in your engine, change `evaluate` (5.1). The
replication step (6.1, step 1) is the test: it must be zero (to rounding) on every forecast.

## 5. Calculations

### 5.1 The line evaluator (one function used everywhere)
Input: rows per (position, month) with `begin_upb` (after the month's trades), `sched_prin`, `prepaid_prin`, `coupon`,
optional `purchase_face`, `sale_face` (and costs/proceeds); SOFR by month; funding spread (a number, or by month);
cash spread; starting cash (default 0).

For each month m, summing over positions:

```
coupon_interest(m) = Σ begin_upb × coupon / 1200
available(m)       = cash_end(m−1) + sale cash(m) − purchase cash(m)        trade cash = face (par) or cost/proceeds (price)
cash(m)            = max(0, available(m));   new_funding(m) = max(0, −available(m))
reinvest_income(m) = cash(m) × (SOFR(m) + cash spread) / 1200
funded_balance(m)  = Σ begin_upb + cash(m)
funding_cost(m)    = funded_balance(m) × (SOFR(m) + funding spread(m)) / 1200
NII(m)             = coupon_interest + reinvest_income − funding_cost
cash_end(m)        = cash(m) + Σ (sched_prin + prepaid_prin)
```

Purchases beyond available cash are new funding: they are already in `funded_balance` because the bonds are in the
par balance.

### 5.2 Actual balances, principal and trades (per window, per CUSIP)
Two things are settled per CUSIP, then the months are simulated.

**Factor path F(a)** for the periods p(t0)..p(t1), best source first:

| Source | When | Rule |
|---|---|---|
| exact | factors has every period the CUSIP is held | as given |
| interpolated | two or more anchors (factors, snapshot factors, factor 1 in the issue month) | constant SMM s on top of scheduled amortization between anchors: F(j)/F(i) = Π(1 − sf) × (1 − s)^(j−i), solved in closed form |
| cohort | one anchor | extended at the cohort's SMM (product × coupon, else product, else portfolio) |
| balance | method C | the CUSIP's own balances stand in for the factor |

`sf` = scheduled fraction of the balance = level payment at WAC over remaining term − WAC/1200 (5.3).

**Original face held H(a)**, changed by trades:

| Method | Data | Rule |
|---|---|---|
| A | trades | as recorded, in the settle month. Current face → original face with F(settle month). A purchase settling in month c is in the balance from accrual month c; a sale settling in c is out of it |
| B | original face (or factor, or factors joined to current face), no trades | ΔH between snapshots at the window's middle month, flagged. A CUSIP that disappears with factor ≤ zero_factor is paid off, not sold |
| C | balances only | rules below, at the middle month, flagged |

Method C, for a CUSIP between t0 and t1 (B0, B1 the snapshot balances; S the scheduled-only survival over the window;
own CPR from B1/B0 after scheduled amortization):
- in both, B1 > B0 × S → purchase of the excess, runoff at the cohort speed;
- in both, own CPR > `max_plausible_cpr`, or (> `max_cohort_multiple` × cohort CPR **and** > `min_cpr_for_multiple`) → partial sale, flagged;
- in both, otherwise → no trade; the CUSIP's own constant SMM;
- only at t0 → sale at the middle month (or paid off; cannot tell without factors), flagged;
- only at t1 → purchase at the middle month, flagged.

The floor matters: without it, single pools at 16–19 CPR in a 5 CPR cohort were read as sales.

**Simulation**, for each accrual month a: apply the month's trades to H; then

```
begin = H × F(a);  principal = H × (F(a) − F(a+1));  scheduled = min(begin × sf(a), principal);  prepaid = principal − scheduled
purchase_face = bought H × F(a);   sale_face = sold H × F(a)
```

**UPB roll check** per CUSIP and window: start + purchases − sales − scheduled − prepaid = end snapshot. Any residual is
reported, never absorbed (under method A a residual means the trade file disagrees with the positions).

**Holding parts** (`actuals.parts`): the actual rows split linearly into *held* (start holding H0, no trades),
*purchases* (cumulative bought H from its month) and *sales* (cumulative sold H, as a negative holding). They add back
to the actual rows line by line; the bridge uses them.

### 5.3 Scheduled principal, fills, speeds
- Scheduled fraction: `sf = r / (1 − (1 + r)^−n) − r`, r = WAC/1200, n = remaining months (1 when n ≤ 1).
- Fill rules (each use flagged): WAC = coupon + `wac_minus_coupon[product]`; remaining term from WALA and original
  term, else from issue date, else 75% of the original term.
- Speed over a window, by survival: monthly SMM = prepaid / (begin − scheduled); CPR = 1 − Π(1 − SMM)^(12/k).
  Aggregate by summing balances per month first, never by averaging CPRs. Speeds include buyouts of delinquent loans,
  so the forecast's speed must include them too.

### 5.4 Forecast vs actual bridge
For window (t0, t1) of k months and the forecast made at t0 with spread s_f. Sa = actual SOFR, Sf = the forecast's.
Each E is `evaluate` on the rows named, at spread s_f unless said otherwise; each step = E(n) − E(n−1).

| Step | Rows and rates |
|---|---|
| 0 forecast as filed | forecast_monthly, months 1..k |
| 1 replication | forecast_cusip months 1..k, Sf |
| 2 short rates | forecast_cusip, Sa |
| 3 rate effect on prepayments | hook: the t0 snapshot re-projected at the actual mortgage rates (same policy), Sa. **Without the hook: E3 = E2 and the step is shown as merged into step 4** |
| 4 prepayment speeds | held part + (plan policy: the plan lots from step 3, or from the forecast without the hook), Sa |
| 5a purchases | runoff: held + purchases parts. Plan: held + the plan lots scaled, per purchase month, by actual purchase face / planned face |
| 5b purchases vs plan: what was bought | held + purchases parts (zero against a runoff forecast; shown as not used) |
| 5c sales | held + purchases + sales parts |
| residual | actual rows − 5c (zero by construction; shown as a check) |
| 6 funding spread and cash yield | actual at the assumed actual spread path and cash spread − actual at s_f |
| = actual | |

The order is fixed: market inputs, model behaviour, portfolio actions, assumptions. Actual buys in a month where the
plan bought nothing fall into 5b.

**Cohort and CUSIP effects** of step 4 use the exact per-CUSIP split of `evaluate` for rows with no trades and no
starting cash: NII_i = Σ_m [begin × (coupon − SOFR − s)/1200 − cash_before_i × (s − cash spread)/1200], cash_before_i =
the CUSIP's principal received in earlier months. Cohort effects add up to step 4 exactly.

### 5.5 Forecast revision walk
Forecasts f0 (at t0) and f1 (at t1), same policy; W = the 12 accrual months from p(t1); s = months between.

With the hook:

| Step | Value |
|---|---|
| R0 | f0's filed NII over W (its months s+1..s+12) |
| book and cash at the new date | hook: the t1 snapshot projected on f0's rate path from month s, at f0's SOFR and spread, cash from 0 − R0 |
| short-rate outlook | same rows at f1's SOFR |
| prepayment outlook | f1's CUSIP rows at f1's SOFR and f0's spread |
| prepayment model change | needs the old model in the hook; shown as merged when `prepay_model` differs, zero when it is the same |
| funding spread | f1's rows at f1's spread − at f0's |
| replication | f1 filed − the last step (zero) |

Without the hook: replication of the older forecast (f0's rows over W, starting cash = f0's cash at the end of month s),
short-rate outlook (f0's rows at f1's SOFR), then "book, cash and prepayment outlook" together, then spread.

### 5.6 Actual period over period
Actual rows of the consecutive windows evaluated as one continuous series (cash starts at 0 at the first snapshot),
summed by window. For quarters q1 → q2, with ΣB, ΣC, ΣFd the summed monthly par balance, cash and funded balance, and
y = 1200 × line / balance-sum the line's rate:

```
coupon:    (ΣB2 − ΣB1) × y1/1200   [volume]      + ΣB2 × (y2 − y1)/1200   [coupon mix]
reinvest:  (ΣC2 − ΣC1) × r1/1200   [volume]      + ΣC2 × (r2 − r1)/1200   [cash yield]
funding:  −(ΣFd2 − ΣFd1) × f1/1200 [volume]      − ΣFd2 × (f2 − f1)/1200  [SOFR and spread]
```
The parts add up exactly to the change in NII.

### 5.7 The assumed actual funding spread
`funding_spread_bp: forecast` means: for each accrual month, the spread of the latest forecast made at or before the
start of the month (the view held when the month began). It is the same whichever forecast the actuals are compared
with, so actual NII for a month never depends on the window: in the sample, Jan–Sep = $950.8m = the sum of the three
quarters. A fixed number applies to every month. The page's two inputs override the path live (funding cost moves by
funded_sum × Δbp / 120,000, reinvestment income by cash_sum × bp / 120,000, in $m with sums in $m-months).

## 6. The re-forecast hook

```python
class Hook:
    name: str
    describe: str                 # model/version text shown on the page
    def project(self, snapshot, as_of, sofr_rows, mtg_rows, observed, months, policy) -> DataFrame: ...
```

- `snapshot`: contract positions at `as_of`.
- `sofr_rows[m]`, `mtg_rows[m]`: month-end values for as_of + m (row 0 = as_of). SOFR row m is the rate for month m+1.
- `observed`: mortgage rate at months −2, −1, 0 (for the prepayment lag).
- `policy`: `runoff` or `plan` (the same toggle as your forecast).
- Returns one row per (cusip, month 1..months): `is_plan`, `begin_upb`, `sched_prin`, `prepaid_prin`, `end_upb`, `smm`,
  `coupon`, `purchase_face` (plan lots in their purchase month).

Wire it to your NII engine's projection with the rate paths overridden. It is called once per window and policy
(steps 3 and the revision walk's book step), with actual rates or a forecast's own path. If the engine cannot be called
from here, run `fva --no-hook`: everything still adds up; two steps are merged and labelled.

## 7. Output (fva.json) and the page

Key fields (see `bridge.build`):
- `windows[]`: id, label, t0, t1, kind (consecutive | cumulative), months.
- `fva["<window>|<policy>"]`: steps[] (id, label, kind, value $m, tag, na, na_reason), forecast{} and actual{} line
  totals ($m; actual at the forecast's spread plus `dfund_default`, `funded_sum`, `cash_sum`), cpr{forecast, model,
  actual}, cpr_monthly[], cohorts[] (with top CUSIPs), incentive[], spread, spread_actual_path[].
- `walks["<consecutive window>|<policy>"]`: steps[].
- `roll[]`, `trades{}`, `coverage{}`, `flags{}`, `rates_actual[]`, `vintages{}`, `actual_monthly[]`, `quarters[]`, `pop[]`,
  `checks[]`, `meta{}`.

The page (`fva_template.html`, the app's CSS and tooltips) has two views:
- **Forecast vs actual:** KPI row, a one-line verdict naming the largest drivers, the bridge (waterfall + table with tags
  and explanations), lines (forecast / actual / variance, memo rows), NII by month for every forecast vs actual,
  prepayment speeds (forecast as filed / model at actual rates / actual; by month, incentive and cohort with top
  CUSIPs), balances and trades (UPB roll with its $0 check, method coverage, largest trades, flags), rates (forecast
  paths vs actual).
- **Period over period:** actual NII by quarter, rate / volume / mix, the revision walk for each pair of dates.

Controls: window (consecutive buttons, longer windows in a list), forecast compared (runoff / purchase plan), and the two
assumed spreads (live). The URL hash keeps the state (`fva.html#pop,plan,2026-06`). Every card has a CSV.

## 8. Plugging it into your environment

1. **Land the store.** Write the five required tables from: the position system (positions), the forecast run store
   (forecasts, forecast_monthly, forecast_cusip - one export per forecast run, keep the policy toggle and spread),
   the rate feed (rates_actual). Add the factor files and, when available, trades.
2. **Run `fva-check`.** Fix errors; read the factor-convention line and set `factor_lag`.
3. **Check replication.** Build without the hook. Step 1 must be ~0 on every forecast; if not, align `evaluate` (4.3).
4. **Connect the hook** to your engine (section 6); rebuild; step 3 and the revision walk's book step appear.
5. **Schedule it** after each period-end close, after the new forecast run (the revision walk needs both forecasts).
6. **Serve it** next to the other pages (static `fva.html`, or the JSON behind your own front end).

Connections to the rest of the application:

| Part | How it connects |
|---|---|
| Purchase policy | A `plan` forecast's lots are its purchase plan; steps 5a/5b compare plan with actual purchases |
| Prepayment model monitoring | Cohort and incentive A/E (actual vs model at actual rates) is the model's out-of-time test each period; feed it to the calibration-layer triggers |
| Funding | When funding actuals exist, replace the assumed spread path (fva.yaml or a by-month table) and the tag becomes Observed |
| GL actuals | `actual_booked` adds "booked vs derived" after step 6 (not built) |
| Ask chat | Add fva.json to the chat's context so it can answer "why was Q3 above forecast?" |

## 9. Worked numbers (sample store, for checking a rebuild)

Sample store from `run_nii.py fva-sample` (snapshots 2025-12-31 … 2026-09-30, factor_lag 1, funding spreads 10/10/15/15 bp,
reference hook on). All $m.

**UPB roll** (method A, every CUSIP closes to $0):

| Window | Start | Bought | Sold | Scheduled | Prepaid | End |
|---|---|---|---|---|---|---|
| Jan–Mar 2026 | 63,853.5 | 31,909.9 | 0.0 | 389.6 | 4,615.0 | 90,758.8 |
| Apr–Jun 2026 | 90,758.8 | 7,727.0 | 1,095.9 | 438.8 | 2,963.6 | 93,987.5 |
| Jul–Sep 2026 | 93,987.5 | 7,626.3 | 406.4 | 461.0 | 2,146.4 | 98,600.0 |

**Bridge, Jul–Sep 2026, runoff forecast of 2026-06-30:** forecast 270.139; replication 0.000; short rates +41.545;
rate effect on prepayments +0.130; prepayment speeds +0.767; purchases +17.796; sales −1.158; residual 0.000;
assumptions 0.000; actual 329.219. Lines: coupon 1,190.870 → 1,254.927; reinvestment 10.271 → 0.000; funding
931.003 → 925.708. CPR: forecast 10.97, model at actual rates 10.06, actual 8.45. Largest cohort 30Y 5.5: actual 8.29 vs
model 10.22 CPR, effect +0.259.

**Bridge, Apr–Jun 2026, purchase-plan forecast of 2026-03-31:** forecast 323.387; short rates +0.275; rate effect
−0.007; speeds +0.624; purchases vs plan: volume +5.522, what was bought +4.552; sales −4.119; actual 330.234.

**Revision walk, runoff forecasts of 2026-03-31 → 2026-06-30 (Jul-26 to Jun-27):** 1,101.164; book and cash +81.989;
short-rate outlook −239.577; prepayment outlook +9.815; model change 0; funding spread 10 → 15 bp −46.994;
replication 0.000; 906.396.

**Actual by quarter** (coupon / reinvestment / funding / NII): Jan–Mar 1,089.8 / 0.0 / 798.4 / 291.4;
Apr–Jun 1,206.4 / 0.0 / 876.2 / 330.2; Jul–Sep 1,254.9 / 0.0 / 925.7 / 329.2.

Reading them: Q3 NII beat the Jun forecast by $59m mostly because the forecast's SOFR path (rising to ~4.1%) did not
happen; prepayments ran slower than modelled (8.5 vs 10.1 CPR) but in this funding design a prepayment only swaps
coupon for SOFR on the cash, so speeds move NII little within a quarter. Reinvested cash is zero because purchases used
all principal.

Degraded stores (`--degrade B`, `--degrade C`) give the same roll to the dollar; method C infers exactly the true
trades in the sample (all 247 purchases, the full sale and the 40% partial sale).

## 10. Tests to port
`tests/nii/test_fva.py` (24): scheduled fraction vs the engine; constant-SMM interpolation recovers a known speed; the
roll closes under A/B/C; method A exact; method B inference and payoff; method C detection; factor-convention check;
loading and validation errors; the evaluator by hand; reference forecasts tie out; every bridge adds up with and without
the hook; the no-hook merge equals rate effect + speeds; actuals independent of the window; cohort effects add to the
speeds step; the per-CUSIP split equals `evaluate`; revision walks add up; period-over-period parts add up; the page renders.

## 11. Limits and next steps
- Coupon-basis NII only: no GAAP premium/discount amortization, market value or total return.
- Funding and cash returns are assumed (tagged); hedges are out of scope.
- Longer windows use their end snapshots: with methods B and C, trades are inferred across the whole span.
- Trade-date precision is monthly (a trade enters at the start of its settle month); accrued interest is informational.
- The prepayment-model-change step needs the old model in the hook.
- Not built: booked GL actuals step, the Ask-chat link, splitting period-over-period volume into runoff / purchases / sales.
