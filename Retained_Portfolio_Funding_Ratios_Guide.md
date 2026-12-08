# Retained Portfolio Funding Ratios: Methodology and Data Integration Guide

**Audience:** Treasury, Treasury Analytics, Liquidity Risk, Portfolio Analytics, Data Engineering, Model Risk
**Purpose:** Explain how the two retained-portfolio liquidity ratios are calculated, which models they need, and how to replace the prototype's sample data with production data.
**Prototype status:** Every figure in `Retained_Portfolio_Funding_Ratios_Dashboard.html` and the shared dashboard is synthetic. The page reads seven flat datasets (Section 7). Producing those datasets from real data is the work this guide describes.

---

## 1. Scope

FHFA's liquidity framework for the Enterprises has four components. Two are enterprise-wide stress tests on cash flows (30-day and 365-day). Two are balance-sheet ratios that compare the **retained mortgage portfolio** with the Enterprise's **corporate unsecured debt**. This dashboard covers only the two ratios:

| | Test A: Stable funding ratio | Test B: Spread duration ratio |
|---|---|---|
| Question it answers | Are hard-to-sell assets funded with long-term debt? | Is the term of the funding matched to the term of the assets? |
| Numerator | Unsecured debt with more than one year to maturity (callables: to first call) | Spread-duration dollars of all unsecured debt |
| Denominator | Less-liquid retained assets | Spread-duration dollars of all retained assets |
| Prototype floor | 120% | 60% |
| Prototype early warning | 130% | 65% |
| Main model dependency | Light: classification rules and a roll-down projection | Heavy: OAS and spread-duration models, including prepayment |

**In scope:** the retained mortgage portfolio (agency MBS held, whole loans and other mortgage assets) and the Enterprise's own unsecured debt (discount notes, bullets, callables, floaters and other notes).

**Out of scope:**
- **The 30-day and 365-day cash-flow tests.** These are enterprise-wide and still apply to the Enterprise; this dashboard does not monitor them.
- **The liquidity portfolio** (cash, Treasuries, reverse repo). It feeds only the cash-flow tests.
- **Debt of consolidated MBS trusts.** It is paid from borrower cash flows, not corporate funding.
- **Guaranty-book cash flows,** with one exception: projected loan buyouts from MBS trusts, which become less-liquid retained assets and so feed the Test A roll-down (Section 3.6).

**Calibration warning:** The floors (120%, 60%) and definitions in the prototype come from FHFA's 2021 proposed rule (RIN 2590-AB09), withdrawn in October 2025. The binding values are in FHFA's nonpublic supervisory directive. Liquidity Risk must load the directive's definitions and floors into the configuration tables (Section 6.6) before go-live. Every place this guide says "prototype convention," the directive overrides it.

---

## 2. Notation

| Symbol | Meaning |
|---|---|
| *t* | Measurement date (end of day) |
| *j* | A debt instrument (CUSIP) |
| *i* | A retained asset (CUSIP, pool or loan) |
| *A_j*, *A_i* | Amount: par/UPB or market value (Section 4.4 discusses the choice) |
| *T_j(t)* | Remaining term of debt *j* at *t*, measured to maturity, or to first call for callables |
| *SD_j*, *SD_i* | Spread duration in years |
| *LL_i* | 1 if asset *i* is classified less-liquid, otherwise 0 |
| *N*, *D* | Numerator and denominator of a ratio |

---

## 3. Test A: Stable funding ratio

### 3.1 Purpose

In a crisis, less-liquid assets cannot be sold or financed quickly without large losses. If short-term debt funds them, the Enterprise must roll that debt in stressed markets or sell the assets at distressed prices. The test requires those assets to be funded by debt that won't come due for at least a year.

### 3.2 Formula

```
N(t) = Σ_j  A_j · 1[ T_j(t) > 1 year ]          over corporate unsecured debt
D(t) = Σ_i  A_i · LL_i                           over the retained portfolio
Stable funding ratio(t) = N(t) / D(t)
PASS if ratio ≥ floor (prototype 120%);  WATCH if below the early-warning limit (prototype 130%)
```

### 3.3 Numerator rules

| Item | Prototype convention | Notes |
|---|---|---|
| Discount notes | Never count | Original maturity is one year or less |
| Bullets and MTNs | Count while remaining maturity > 1 year | A bond leaves the numerator the day it crosses one year |
| Callables | Remaining term = time to **first call date** | Conservative: assumes the Enterprise could be forced to fund the redemption. Directive may allow modeled exercise. |
| Called (announced) bonds | Remaining term = time to redemption date | Usually under a year, so excluded |
| Floaters | Count by remaining maturity | Rate resets do not affect the term |
| Step-ups, other structures | Follow the callable rule if callable; otherwise maturity | |
| Repurchased or retired debt | Excluded from the trade date of the repurchase | Reconcile to the transfer agent |
| Pending issuance | Include from settlement date | Some teams use trade date; choose one, document it, and apply it to both ratios |
| Subordinated or other non-senior debt | Per directive | |
| Amount *A_j* | Par outstanding | Keep the same basis as the denominator (Section 4.4) |

### 3.4 Denominator rules: liquidity classification

| Retained asset type | Prototype class | Rationale |
|---|---|---|
| UMBS and agency MBS pools (TBA-deliverable or repo-eligible) | Liquid | Deep market; can be sold or financed in repo |
| Ginnie Mae MBS | Liquid | Same |
| Agency CMOs, IOs, POs | Per directive (often less-liquid) | Thinner markets |
| Re-performing and modified loans | Less-liquid | No deep market; sold only in structured deals |
| Non-performing loans | Less-liquid | Same |
| Multifamily whole loans | Less-liquid | Same |
| Single-family performing whole loans awaiting securitization | Per directive | Can often be securitized quickly |
| Reverse mortgage loans and securities | Less-liquid | Specialized market |
| Private-label securities | Less-liquid | Thin market |

Store the classification as a rule table keyed by asset type, status and program (Section 6.6), never as a hard-coded list. Run classification daily, because loans move between statuses (performing → delinquent → modified → re-performing).

### 3.5 Worked example (prototype sample data)

| Numerator component | Amount ($B) |
|---|---|
| Bullets, > 1 year remaining | 96.00 |
| Callables, first call > 1 year | 34.50 |
| Floaters, > 1 year remaining | 12.00 |
| **Stable funding (N)** | **142.50** |

| Denominator component | Amount ($B) |
|---|---|
| Re-performing and modified loans | 38.00 |
| Non-performing loans | 14.50 |
| Multifamily and other whole loans | 30.20 |
| Reverse mortgage and other securities | 22.00 |
| **Less-liquid assets (D)** | **104.70** |

Ratio = 142.50 ÷ 104.70 = **136.1%**: passes the 120% floor and sits above the 130% early-warning limit. Of $302.85B total debt, $160.35B (discount notes and debt within a year of maturity or call) does not count.

### 3.6 Forward roll-down projection

The compliance ratio is a point-in-time measurement. The projection is a planning tool: it shows when, with no new term issuance, the ratio would cross the early-warning limit and the floor.

**Algorithm (monthly steps, 12 to 24 months):**

```
for each month m = 1..M:
    date_m = t + m months
    # Numerator: debt still more than one year from maturity or first call at date_m
    N(m) = Σ_j A_j · 1[ T_j(date_m) > 1 year ]           # no new issuance in the base case
         + Σ planned_issuance_k · 1[settled by date_m and T_k(date_m) > 1 year]   # optional issuance plan
    # Denominator: today's less-liquid assets, rolled forward
    D(m) = D(m−1)
         − scheduled principal and prepayments on less-liquid assets      (prepayment / amortization model)
         − sales, securitizations and REO dispositions                     (business plan)
         + loans bought out of MBS trusts                                  (buyout projection, Section 5)
         ± reclassifications                                                (e.g. re-performing loans securitized)
    ratio(m) = N(m) / D(m)
months_to_floor = first m with ratio(m) < floor
months_to_ew    = first m with ratio(m) < early-warning limit
```

**Sample result:** debt crossing below one year removes about $3–4B a month from the numerator. Buyouts add about $0.3–0.5B a month to the denominator, and runoff removes about $0.6B. The ratio falls below 130% in month 2 and below 120% in month 5 (May 2027). Without issuance it reaches 100.2% after 12 months.

**Uses:** issuance planning (how much term debt, and when), early warning ahead of a breach, a "survival horizon" under a no-issuance stress, and what-if comparisons (a 13-month bond and a 5-year bond add the same to today's ratio, but protect it for very different lengths of time).

### 3.7 Day-over-day attribution

Use an exact two-step decomposition so that the drivers always sum to the reported change:

```
Δratio = [ N1/D0 − N0/D0 ]   (numerator effect, at yesterday's denominator)
       + [ N1/D1 − N1/D0 ]   (denominator effect, at today's numerator)
```

Split each effect across its drivers in proportion to their dollar contributions:
- **Numerator drivers:** new term issuance; debt crossing below one year; calls announced; repurchases.
- **Denominator drivers:** buyouts; runoff (principal and prepayments); sales and securitizations; reclassifications; valuation changes, if the denominator uses market value.

**Sample:** −1.70 pp from debt crossing below one year, +0.96 pp from new issuance, −0.65 pp from buyouts and +0.39 pp from runoff, a total of −1.00 pp (137.1% → 136.1%).

### 3.8 Pitfalls

- Using maturity instead of first call date for callables, which overstates the numerator.
- Mixing par for debt with carrying value for assets without documenting it.
- Stale classification: a loan modified last month still tagged as non-performing, or securitized loans still counted.
- Pending trades counted on trade date for one side and settlement date for the other.
- Silent breaks when a debt CUSIP is missing from the security master. Reconcile total debt to the general ledger every day.

---

## 4. Test B: Spread duration ratio

### 4.1 Purpose

If mortgage spreads widen sharply, long-duration assets lose value. If their funding is short, the Enterprise must refinance at the same time the assets are worth less, which can force sales at a loss. The test requires the funding's spread-risk exposure to cover a minimum share of the assets' exposure, so the funding term tracks the asset term in risk terms, not just maturity terms.

### 4.2 Spread duration: definition

Spread duration is the percentage change in price for a one-unit change in spread, with the risk-free curve held fixed:

```
SD = − (1/P) · ∂P/∂s
```

Calculated in practice by bumping the spread (OAS, or the discount spread for simple instruments) and repricing:

```
SD = [ P(s − Δs) − P(s + Δs) ] / ( 2 · P(s) · Δs ),   Δs typically 10–25 bp; use the same Δs for debt and assets
```

**Spread-duration dollars** for a position = *A* × *SD* (units: $ × years). Summing these across positions gives the exposure.

### 4.3 Formula

```
N(t) = Σ_j  A_j · SD_j      over ALL corporate unsecured debt (discount notes included, at their small SD)
D(t) = Σ_i  A_i · SD_i      over ALL retained assets (liquid and less-liquid)
Spread duration ratio(t) = N(t) / D(t)
PASS if ratio ≥ floor (prototype 60%);  WATCH if below the early-warning limit (prototype 65%)
```

Confirm with the directive whether the numerator covers all unsecured debt or only long-term debt, and whether the denominator covers the whole retained portfolio. The prototype uses "all" on both sides.

### 4.4 Amount basis

| Choice | Pros | Cons |
|---|---|---|
| Market value (recommended for Test B) | Spread duration is defined per dollar of price, so MV × SD gives the true dollar sensitivity | Moves with prices daily |
| Par / UPB (prototype) | Stable; reconciles easily to balances | Misstates sensitivity for premium or discount positions |

Use the same basis for numerator and denominator, and record it in the configuration.

### 4.5 How spread duration is calculated for each instrument type

| Instrument | Method | Model required | Typical SD |
|---|---|---|---|
| Discount notes | Analytic: SD ≈ time to maturity ÷ (1 + y·τ) | None | 0.0–1.0 |
| Bullets, MTNs | Analytic: SD ≈ modified duration = Macaulay duration ÷ (1 + y/k) | Yield-curve discounting | ≈ 0.9 × remaining years for medium terms |
| Floaters | SD ≈ discount-weighted average life of remaining cash flows, because the quoted margin is fixed while the index resets. Rate duration is near zero, but spread duration is close to remaining life. | Index projection plus discounting | ≈ remaining life |
| Callable debt | OAS model: lattice or Monte Carlo short-rate model calibrated to the swaption volatility surface; bump OAS and reprice with the call option re-optimized | OAS model and volatility calibration | Between time to call and maturity |
| Agency MBS pools | Monte Carlo OAS: simulate rate paths → mortgage rate model → prepayment model → pool cash flows → discount at path rates + OAS; bump OAS | OAS model, prepayment model, mortgage-rate model | 2–7 depending on coupon and term |
| CMOs, IOs, POs | Same as pools, through the deal's waterfall (deal library) | The above plus waterfall engine | IOs can have negative SD |
| Re-performing and modified loans | Loan-level or representative-line OAS with prepayment and re-default (credit) model | Prepayment, default and severity models | Usually longer than pools |
| Non-performing loans | Resolution-timeline cash flows (cure, modification, liquidation) discounted at OAS | Credit and resolution-timeline model | Driven by resolution timing |
| Multifamily loans | Contractual cash flows with prepayment protection (yield maintenance, defeasance) | Simple prepayment rules; credit optional | Near the term to balloon |
| Reverse mortgages | Specialized cash-flow model (mortality, move-out, draws, house-price paths) | Reverse mortgage model | Long |

**MBS convention to document:** when bumping OAS, hold the prepayment paths fixed. A spread move does not change mortgage rates in the model, which is why MBS spread duration usually differs from effective (rate) duration. Some systems also move mortgage rates with the spread. Pick one convention and apply it consistently.

### 4.6 Worked example (prototype sample data)

| Debt component | Amount ($B) | SD (yrs) | SD dollars |
|---|---|---|---|
| Discount notes | 110.70 | 0.20 | 22.14 |
| Bullets, ≤ 1 year | 27.95 | 0.50 | 13.98 |
| Callables, first call ≤ 1 year | 16.00 | 0.80 | 12.80 |
| Floaters, ≤ 1 year | 5.70 | 0.50 | 2.85 |
| Bullets, > 1 year | 96.00 | 3.30 | 316.80 |
| Callables, first call > 1 year | 34.50 | 2.10 | 72.45 |
| Floaters, > 1 year | 12.00 | 2.50 | 30.00 |
| **Total (N)** | **302.85** | | **471.02** |

| Asset component | Amount ($B) | SD (yrs) | SD dollars |
|---|---|---|---|
| UMBS 30-year pools | 44.00 | 4.90 | 215.60 |
| UMBS 15-year pools | 8.00 | 3.00 | 24.00 |
| Ginnie Mae and other agency MBS | 10.00 | 4.20 | 42.00 |
| Re-performing and modified loans | 38.00 | 4.60 | 174.80 |
| Non-performing loans | 14.50 | 3.20 | 46.40 |
| Multifamily and other whole loans | 30.20 | 4.00 | 120.80 |
| Reverse mortgage and other securities | 22.00 | 5.10 | 112.20 |
| **Total (D)** | **166.70** | | **735.80** |

Ratio = 471.02 ÷ 735.80 = **64.0%**: passes the 60% floor but sits on early-warning watch below 65%. Note that $110.70B of discount notes contributes only 22 spread-duration dollars, while $96B of long bullets contributes 317. Term issuance is the main lever.

### 4.7 Rate sensitivity

Asset spread durations depend on interest rates through prepayments. Re-run the spread-duration calculation with the curve shifted in parallel (±50, ±100 bp; add twists if useful):

| Shock | Debt SD$ | Asset SD$ | Ratio |
|---|---|---|---|
| −100 bp | 455.02 | 689.80 | 66.0% |
| −50 bp | 463.02 | 712.30 | 65.0% |
| 0 | 471.02 | 735.80 | 64.0% |
| +50 bp | 478.52 | 761.80 | 62.8% |
| +100 bp | 485.52 | 789.80 | 61.5% |

When rates rise, prepayments slow and MBS and loan spread durations extend, so the denominator grows faster than the numerator. Callable debt also extends as calls become less likely, which partly offsets this. The ratio therefore falls in a sell-off, which is exactly when funding markets are likely to be stressed.

### 4.8 Day-over-day attribution

Use the same two-step decomposition as Section 3.7.
- **Numerator drivers:** new issuance; debt aging (remaining term shortens, so SD falls every day); calls; model or market changes to callable SD.
- **Denominator drivers:** purchases and sales; runoff; SD changes from market moves (rates, volatility, prepayment speeds); model changes.

Report model-version changes as a separate driver so they never hide inside "market."

### 4.9 Pitfalls

- Debt and assets valued on different curve dates, bump sizes or model versions.
- Sign errors: IO strips and some CMO tranches have negative spread duration and must net against the rest.
- Inconsistent amount basis (par on one side, market value on the other).
- Ignoring discount notes. Their SD is small, but leaving them out silently changes the ratio's definition.
- Prepayment model recalibrations shifting asset SD without being flagged in attribution.

---

## 5. Models required

| # | Model | Feeds | Required for compliance? | Simplification options | Build or buy |
|---|---|---|---|---|---|
| 1 | **Debt terms and analytics engine**: remaining term, first-call logic, analytic durations for bullets and discount notes | A, B | Yes | None needed; deterministic | Build (or treasury system) |
| 2 | **Callable debt OAS model**: short-rate lattice or Monte Carlo calibrated to swaption volatilities | B (and A if exercise is modeled) | Yes for B | For A, use the first-call convention, so no exercise model is needed | Buy (vendor analytics) or reuse the valuation model |
| 3 | **MBS OAS and spread-duration model**: rate paths, mortgage-rate model, discounting | B | Yes | Use vendor or dealer spread durations for agency pools | Buy or reuse the valuation model |
| 4 | **Prepayment model**: pool- or loan-level speeds as a function of rates and borrower attributes | B; A roll-down (runoff) | Yes for B | For A's roll-down, use recent observed speeds held flat. Not substitutable for B, though a vendor model can be used. | Reuse the corporate model, or vendor |
| 5 | **Credit model** (default, cure, modification, severity, resolution timelines) | B for re-performing and non-performing loans; A roll-down | Yes for loan SD | Bucketed SD by loan status (e.g. a conservative high SD) instead of loan-level modeling | Reuse the corporate credit model |
| 6 | **Reverse mortgage cash-flow model** | B | If held | Bucketed conservative SD | Reuse existing |
| 7 | **Liquidity classification rules** | A | Yes | It's a rule table, not a model | Build (configuration) |
| 8 | **Buyout projection**: loans leaving MBS trusts into the retained portfolio | A roll-down only | No (planning) | Pipeline of seriously delinquent loans × eligibility timing, or a flat monthly rate | Build a rule; reuse credit roll rates |
| 9 | **Roll-down projection engine** | A planning | No (planning) | Deterministic monthly roll-forward (Section 3.6) | Build |
| 10 | **Rate scenario generator**: parallel and twist shocks | B sensitivity | No (planning) | Parallel shocks only | Build, or use vendor scenario tools |
| 11 | **Attribution engine** | A, B | No (explanatory) | Two-step decomposition (Sections 3.7, 4.8) | Build |

**Minimum viable model set for go-live:**
1. Debt terms and analytics engine (model 1).
2. Vendor or existing OAS spread durations for callables and agency MBS (models 2–4).
3. Bucketed conservative spread durations for whole loans and reverse mortgages, until loan-level OAS is ready (models 5–6 deferred).
4. Classification rules (model 7) and a flat-rate buyout and runoff assumption for the roll-down (models 8–9).
5. The attribution calculation (model 11).

Upgrade the loan spread durations first: in the sample, whole loans and reverse mortgages are 62% of asset spread-duration dollars.

**Governance:** Register every model and material rule in the model inventory, tier it, and validate it under FHFA Advisory Bulletin AB 2013-07 (Model Risk Management Guidance) and internal policy. Vendor analytics still need validation (benchmarking, sensitivity testing, documented limitations). Changes to the prepayment or OAS models should trigger a parallel run and an attribution line on the day of cut-over.

---

## 6. Data sources and required fields

### 6.1 Corporate unsecured debt (CUSIP level, daily)

| Field | Description | Used in |
|---|---|---|
| `cusip`, `instrument_type` | Discount note, benchmark bullet, non-benchmark bullet, callable, floater, MTN, other | A, B |
| `issue_date`, `settlement_date`, `maturity_date` | | A, B |
| `par_outstanding`, `carrying_value`, `market_price` | Net of repurchases | A, B |
| `coupon_type`, `coupon`, `index`, `spread`, `reset_frequency`, `day_count` | | B |
| `call_type`, `first_call_date`, `call_schedule`, `call_notice_days`, `call_price` | Bermudan, American or European | A, B |
| `call_announced_flag`, `redemption_date` | | A |
| `step_schedule` | For step-up notes | B |
| `seniority`, `program`, `currency` | | A |
| `oas`, `spread_duration`, `model_version` | Output of models 1–2 | B |
| **Pipeline:** `trade_date`, `settle_date`, `par`, `terms` | Priced but not settled; repurchases and calls announced | A, B |

**Sources:** debt issuance or treasury system, transfer agent or Fed book-entry holdings (reconciliation), general ledger.

### 6.2 Retained agency MBS (pool / CUSIP level, daily; factors monthly)

| Field | Description | Used in |
|---|---|---|
| `cusip`, `pool_number`, `agency`, `program`, `product` | UMBS 30/20/15, Ginnie I/II, specified pool type | A (class), B |
| `coupon`, `wac`, `wala`, `wam`, `orig_term` | | B |
| `original_face`, `factor`, `factor_date`, `current_face` | | A, B |
| `price`, `market_value`, `book_value`, `accrued` | | A, B |
| Pool-level collateral: `avg_loan_size`, `fico`, `ltv`, `state_mix`, `servicer_mix`, `pct_refi`, `pct_investor` | Prepayment model inputs (eMBS, agency disclosures) | B |
| `oas`, `spread_duration`, `effective_duration`, `model_version` | Output of models 3–4 | B |
| `liquidity_class` | Output of model 7 | A |
| CMO-specific: `deal`, `tranche`, deal library reference | For waterfall-driven SD | B |

### 6.3 Retained whole loans and other assets (loan level, daily or monthly with daily roll-forward)

| Field | Description | Used in |
|---|---|---|
| `loan_id`, `product`, `property_type` | Single-family, multifamily, reverse | A, B |
| `upb`, `note_rate`, `remaining_term`, `amortization_type`, `balloon_date` | | A, B |
| `status`, `delinquency_bucket`, `mod_flag`, `mod_date`, `months_since_reperforming` | Drives the class and the credit model | A, B |
| `current_ltv`, `fico`, `dti`, `state`, `msa` | Credit and prepayment model inputs | B |
| `prepay_protection` (multifamily: yield maintenance, defeasance, lockout) | | B |
| Reverse mortgages: `borrower_age`, `draws`, `line_of_credit`, `max_claim` | | B |
| `carrying_value`, `fair_value` | | A, B |
| `spread_duration`, `model_version` | Output of models 4–6, or bucketed value | B |
| `liquidity_class` | Output of model 7 | A |

### 6.4 Buyout pipeline (from the guaranty book; roll-down only)

| Field | Description |
|---|---|
| `loan_id`, `trust_id`, `upb`, `delinquency_months` | Seriously delinquent loans in MBS trusts |
| `buyout_eligible_date`, `expected_buyout_date` | Per trust documents and buyout policy |
| `buyout_reason` | Delinquency, modification, breach of representations |

### 6.5 Market data (one daily snap time for all positions)

| Data | Fields | Typical sources | Used for |
|---|---|---|---|
| Treasury curve | Par/zero yields by tenor | U.S. Treasury daily par yield curve; Bloomberg, ICE | Discounting, rate shocks |
| SOFR swap (OIS) curve | Par rates by tenor | Bloomberg, ICE, dealers | Discounting, floater index projection |
| Swaption volatility cube | Normal vols by expiry × tenor × strike | Bloomberg, ICE, dealers | Callable and MBS OAS calibration |
| Agency debt prices or spreads | By CUSIP or curve | Pricing vendor, dealer runs | Debt OAS |
| MBS prices | TBA prices by coupon, specified-pool pay-ups, evaluated pool prices | Tradeweb, Bloomberg, ICE | MBS OAS calibration |
| Primary mortgage rates and primary-secondary spread | 30y and 15y rates | Freddie Mac PMMS, MBA, internal pricing | Mortgage-rate model (prepayment driver) |
| Observed prepayment speeds | 1-, 3- and 6-month CPR by cohort | Agency factor files, eMBS | Prepayment model monitoring |
| House price indices | National and regional HPI (e.g. FHFA HPI) | FHFA, vendors | Current LTV, credit model |
| Loan and whole-loan prices | Evaluated prices or marks | Pricing vendor, internal | Market-value basis, loan OAS |

Each record needs `as_of_date`, `snap_time`, `source`, `identifier`, `tenor`, `value` and `quality_flag`.

### 6.6 Reference data and configuration

| Table | Contents | Owner |
|---|---|---|
| `ref_ratio_config` | Floors, early-warning limits, amount basis, bump size, pending-trade convention, effective date, version, approver | Liquidity Risk |
| `ref_liquidity_class_rules` | Asset type × status × program → Liquid or Less-liquid | Liquidity Risk |
| `ref_debt_term_rules` | Treatment of callables, announced calls, step-ups, seniority | Liquidity Risk |
| `ref_sd_buckets` | Fallback spread durations by asset bucket (for unmodeled assets) | Portfolio Analytics, approved by Liquidity Risk |
| Security master, calendars | Federal Reserve and SIFMA holiday calendars | Data Engineering |

---

## 7. Dashboard feed contracts

The dashboard reads these seven datasets. Produce them as warehouse views or API endpoints with exactly these columns. Every feed should also carry `as_of_date` and `run_id`; the prototype omits them. Amounts are in $ billions; spread-duration dollars are $ billions × years.

| Feed | Grain | Columns |
|---|---|---|
| `ratio_history` | One row per business day (≥ 60 days) | `date`, `stable_funding_bn`, `less_liquid_bn`, `debt_sd_dollars`, `asset_sd_dollars`, `stable_ratio_pct`, `sd_ratio_pct` |
| `debt_components` | One row per debt group (drill-down to CUSIP) | `component`, `term_to_call` ("≤ 1 year" or "> 1 year"), `counts_as_stable` ("Yes"/"No"), `amount_bn`, `spread_duration_yrs`, `sd_dollars` |
| `asset_components` | One row per asset group (drill-down to pool or loan) | `component`, `liquidity_class` ("Liquid"/"Less-liquid"), `amount_bn`, `spread_duration_yrs` (amount-weighted), `sd_dollars` |
| `stable_rolldown` | One row per future month (12 or more) | `month` (YYYY-MM), `debt_crossing_bn`, `buyouts_bn`, `runoff_bn`, `stable_funding_bn`, `less_liquid_bn`, `stable_ratio_pct` |
| `sd_rate_sensitivity` | One row per shock | `shock_bp`, `debt_sd_dollars`, `asset_sd_dollars`, `sd_ratio_pct` |
| `ratio_attribution` | One row per ratio × driver | `ratio` ("Stable funding"/"Spread duration"), `driver`, `side` ("Numerator"/"Denominator"), `impact_pp` (each ratio's drivers sum to its daily change) |
| `market_inputs` | One row per indicator | `indicator`, `category`, `level`, `chg_1d`, `unit` ("%", "bp", "bp/yr", "CPR") |

**Consistency rules** (automate them as checks):

- Σ `debt_components.amount_bn` where `counts_as_stable = "Yes"` = today's `ratio_history.stable_funding_bn`
- Σ `asset_components.amount_bn` where `liquidity_class = "Less-liquid"` = today's `less_liquid_bn`
- Σ `debt_components.sd_dollars` = today's `debt_sd_dollars`; Σ `asset_components.sd_dollars` = today's `asset_sd_dollars`
- The `sd_rate_sensitivity` row at `shock_bp = 0` equals today's values
- For each ratio, Σ `ratio_attribution.impact_pp` = today's ratio − the prior day's ratio (within rounding)
- Total debt reconciles to the general ledger; total retained assets reconcile to the retained portfolio balance

**Example warehouse view:**

```sql
CREATE OR REPLACE VIEW dash.debt_components AS
WITH d AS (
  SELECT  p.cusip, p.instrument_type, p.par_outstanding, a.spread_duration,
          LEAST(p.maturity_date, COALESCE(p.redemption_date, p.first_call_date, p.maturity_date)) AS term_date
  FROM    stg.debt_positions p
  JOIN    stg.debt_analytics a USING (cusip, as_of_date)
  WHERE   p.as_of_date = (SELECT max(as_of_date) FROM run.published)
)
SELECT  m.component_label                                      AS component,
        CASE WHEN term_date > p_asof + INTERVAL '1 year' THEN '> 1 year' ELSE '≤ 1 year' END AS term_to_call,
        CASE WHEN m.instrument_type <> 'DISCOUNT_NOTE'
              AND term_date > p_asof + INTERVAL '1 year' THEN 'Yes' ELSE 'No' END            AS counts_as_stable,
        SUM(par_outstanding) / 1e9                                                           AS amount_bn,
        SUM(par_outstanding * spread_duration) / NULLIF(SUM(par_outstanding), 0)             AS spread_duration_yrs,
        SUM(par_outstanding * spread_duration) / 1e9                                         AS sd_dollars
FROM    d
CROSS JOIN (SELECT max(as_of_date) AS p_asof FROM run.published) r
JOIN    ref.debt_component_map m ON m.instrument_type = d.instrument_type
GROUP BY 1, 2, 3, m.sort_order
ORDER BY m.sort_order;
```

---

## 8. Connecting the dashboard

### 8.1 Option A: the standalone HTML file

`Retained_Portfolio_Funding_Ratios_Dashboard.html` holds its data in one object, `window.LQ_DATA`, keyed by feed name, with each value an array of row objects.

1. **Nightly static build (recommended to start).** After the run is approved, a job queries the seven views, writes them as JSON, and regenerates the HTML with the new `LQ_DATA` block. Publish it with the run ID in the file name, so each day's page is a frozen, auditable record.
2. **Live API.** Serve `GET /api/retained-ratios/daily?as_of=YYYY-MM-DD` returning `{ "ratio_history": [...], "debt_components": [...], ... }`. Replace the inline `window.LQ_DATA = {...}` script with `<script src="/api/retained-ratios/daily.js"></script>`, an endpoint returning `window.LQ_DATA = {...};`. It must load before the runtime script. Keep the column names unchanged.

The page loads d3 v7 from cdnjs. If external CDNs are blocked, host `d3.min.js` internally and change the `<script src>`.

### 8.2 Option B: the shared (Claude) dashboard

Each source in the shared dashboard can be switched from an attached file to a live query on a connected warehouse. Point each source at the matching `dash.*` view. Queries run with each reader's own warehouse access, so grant read access to the views to everyone who should see the page.

### 8.3 What-if analysis (optional extension)

A what-if service takes the base run and a list of proposed trades (debt issuance, calls, repurchases, MBS purchases and sales, loan sales or securitizations) and returns re-computed ratios, roll-down and sensitivity:

```json
POST /api/retained-ratios/whatif
{
  "base_run_id": "2026-12-07-EOD-01",
  "trades": [
    {"type": "issue_debt", "instrument": "bullet", "par_bn": 5.0, "tenor_yrs": 2, "settle": "2026-12-10"},
    {"type": "issue_debt", "instrument": "callable", "par_bn": 3.0, "tenor_yrs": 5, "lockout_yrs": 2, "settle": "2026-12-10"},
    {"type": "buy_mbs", "program": "UMBS30", "coupon": 5.5, "par_bn": 2.0, "settle": "2026-12-14"},
    {"type": "sell_loans", "class": "re-performing", "upb_bn": 1.5, "settle": "2027-01-15"}
  ]
}
```

Implement it by adding the trades to a copy of the base positions, computing the new positions' spread durations with the same models, and re-running the ratio, roll-down and sensitivity calculations.

---

## 9. Daily run, controls and sign-off

| Time (ET) | Step | Owner | Control |
|---|---|---|---|
| 3:00–4:00 pm | Market data snap | Market Data | Completeness and staleness checks; tolerance vs prior day |
| 6:00 pm | Debt and retained-portfolio positions loaded | Data Engineering | Row counts; reconcile debt to GL and transfer agent, retained assets to GL; pending trades captured |
| 7:00 pm | Classification and debt-term rules applied | Treasury Analytics | Exceptions listed: unmapped asset types, missing call data |
| 7:30 pm | Spread-duration models run | Portfolio Analytics | Model versions logged; SD outliers vs prior day flagged |
| 8:30 pm | Ratios, roll-down, sensitivity, attribution | Treasury Analytics | Consistency rules (Section 7) |
| 7:30 am T+1 | Review, sign-off, publish | Liquidity Risk / Treasurer | Signed attestation stored with `run_id` |
| Same day | Escalation if WATCH or BREACH, or if the roll-down shows a floor breach within the issuance-planning horizon | Treasurer → ALCO → FHFA as required | Link to the funding plan and contingency funding plan |

Also required:
- **Audit trail:** inputs, configuration version, model versions and outputs stored immutably for each `run_id`.
- **Lineage:** source system and transformation documented for every dashboard field.
- **Restatements:** a new `run_id` for any correction, flagged in `ratio_history`; never overwrite.
- **Model change control:** parallel run before cut-over; the cut-over day's attribution shows a "model change" driver.

---

## 10. Implementation plan

| Phase | Weeks | Deliverables |
|---|---|---|
| 0. Requirements | 1–2 | Directive definitions and floors in configuration; classification and debt-term rules signed off; amount-basis decision |
| 1. Data foundation | 3–6 | Debt and retained-portfolio staging tables; security master; reconciliations live |
| 2. Analytics | 4–10 | Debt analytics; vendor or existing OAS spread durations for callables and MBS; bucketed loan SDs; classification engine |
| 3. Dashboard on real data | 8–12 | Seven `dash.*` views; HTML or shared dashboard connected; parallel run against the current report |
| 4. Validation | 12–16 | 30+ business days of parallel results; model validation of SD sources and rules; control testing; user acceptance |
| 5. Enhancements | 16+ | Loan-level OAS for whole loans; roll-down with issuance plan; what-if service; rate-twist scenarios |

**Roles:** Treasury (business owner), Liquidity Risk (definitions, calibrations, independent review), Portfolio Analytics (spread-duration models), Treasury Analytics (ratio engine and dashboard), Data Engineering (pipelines), Model Risk Management (validation), Internal Audit (controls).

---

## 11. Open questions for Liquidity Risk

1. The directive's exact definitions: the long-term debt threshold, callable treatment, and which debt is in each numerator.
2. The less-liquid classification list, and whether Test B's denominator is the whole retained portfolio.
3. Amount basis (par, carrying value or market value) for each ratio.
4. Spread-duration conventions: bump size, whether prepayments stay fixed under a spread bump, and acceptable vendor sources.
5. Early-warning limits, and the roll-down horizon that should trigger escalation.
6. Reporting format and frequency owed to FHFA, and alignment with this dashboard.
