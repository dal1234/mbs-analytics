# Serving NII with FastAPI: implementation guide

This guide is for the team porting MBS Income Risk (lite) to a FastAPI back end. It explains how to serve net
interest income (NII) for **any funding spread instantly**, without rerunning the income engine, and how to keep the
results identical to this package's.

Read README section 5d first. It defines the funding assumption. This guide assumes the code in `mbs_lite/` as shipped.

---

## 1. The idea in one paragraph

The MBS and the reinvested cash are funded at an index (1M SOFR) plus a spread, reset monthly. Funding cost is
**linear in the spread**, and the spread changes **no asset cash flow**: prepayments, balances and income are the same
at every spread. So the expensive work (CUSIPs × 5,000 paths × 60 months) runs once. Each run keeps three
spread-free arrays per path and month:

```
income(p, t)        gross interest income (coupon + reinvestment)
fund_cost0(p, t)    funded(p, t) × index(p, t) / 1200        funding cost at zero spread
fund_bal(p, t)      funded(p, t) = MBS balance + reinvested cash, start of month

funding cost(s) = fund_cost0 + fund_bal × s / 120,000        (s in bp)
NII(s)          = income − funding cost(s)
```

Any spread is then one vector operation followed by percentiles. A test on full-size arrays (5,000 × 60, every
horizon and both measures) measured **about 4 ms per spread** in numpy. The static dashboard already does this in
the browser: see `mbs_lite/templates/nii.js`. The API moves the same arithmetic to the server.

## 2. Two lanes

| Lane | Triggered by | What runs | Latency | How |
|---|---|---|---|---|
| **Engine** | Portfolio, rates or calibration, prepayment multiplier, mortgage-spread overlay, reinvestment rule, purchases, custom rate paths: anything that changes **asset** cash flows | `run_model.py run` (or `mbs_lite.run.run`) | 30 s to minutes | Background job; returns a `run_id` |
| **Instant** | Funding spread, horizon (1–5 y), measure (cumulative / annual), line (NII / gross / funding cost), confidence level, scenario followed | numpy on the stored arrays | milliseconds | Synchronous GET |

**The rule:** if an input changes prepayments, balances or gross income, it belongs in the engine lane. If it only
changes how funding cost is priced or how results are summarised, it belongs in the instant lane.

**Exception:** a funding model in which the spread **changes decisions** is not linear. An example is the debt book
in the Liabilities view, where a callable is called when its coupon exceeds the refinancing spread. That needs a
third lane, which reruns only the funding module (`mbs_lite/funding.py`) against the stored rate paths and balances.
The asset engine still does not rerun.

## 3. What the engine lane must persist

Hook this into `mbs_lite/run.py`. By the line `rs = scen.run(...)`, `niim.attach(...)` has already added
`fund_bal` and `fund_cost0` to every projection, so all the arrays are available.

```python
# mbs_lite/store.py  (new)
import json
from pathlib import Path

import numpy as np

PATH_KEYS = ("income", "interest", "reinv_income", "fund_cost0", "fund_bal", "prepaid", "prepay_base", "sched", "end_upb")


def save_run(run_dir: Path, off, base, rs: dict, rates, fs: dict, meta: dict) -> None:
    """Spread-free arrays for the instant lane. float64 to reproduce outputs/ exactly."""
    run_dir.mkdir(parents=True, exist_ok=True)
    np.savez(run_dir / "paths.npz", **{k: off.agg[k] for k in PATH_KEYS})            # (P, H) Monte Carlo
    np.savez(run_dir / "baseline.npz", **{k: base.agg[k] for k in PATH_KEYS})        # (1, H) baseline path
    sc = rs["_proj"].agg                                                              # (S, H) rate scenarios
    np.savez(run_dir / "scenarios.npz", ids=np.array([c["id"] for c in rs["catalog"]]),
             **{k: sc[k] for k in PATH_KEYS},
             fund_rate=rs["_cube"][:, :rs["months"], rates.col(fs["index"])])         # for the funding attribution
    (run_dir / "meta.json").write_text(json.dumps({**meta, "asset_funding": fs, "horizon_months": off.months,
                                                   "antithetic": bool(rates.sim.antithetic), "seed": rates.sim.seed,
                                                   "catalog": rs["catalog"], "attribution": rs["attribution"]},
                                                  default=float))
```

**Size:** each (5,000 × 60) float64 array is 2.4 MB, so about 22 MB a run uncompressed. Use `np.savez` (not
compressed) so loading is a memory copy. Keep runs on disk or in object storage, keyed by `run_id`.

**Do not persist** the per-CUSIP detail for the instant lane; it is only needed for downloads.

## 4. The instant lane: computation

Reuse the package's own functions so the numbers match `outputs/` to the dollar:

- `risk.window`, `risk.sums`: horizon windows (cumulative = months 1..12y, annual = year y alone)
- `risk._boot_idx`: bootstrap indices, with antithetic pairs resampled together
- `risk.band`: representative-outcome bands
- `numpy.quantile` (default "linear" method): the same percentile definition as the run

```python
# app/nii_core.py
import numpy as np

from mbs_lite.risk import _boot_idx, band, sums


def line(arrs: dict, which: str, s_bp: float) -> np.ndarray:
    """(P, H) monthly values of one line at spread s_bp."""
    cost = arrs["fund_cost0"] + arrs["fund_bal"] * (s_bp / 120_000.0)
    return {"gross": arrs["income"], "fund": cost, "nii": arrs["income"] - cost}[which]


def summary(paths: dict, base: dict, which: str, s_bp: float, measure: str, years: int, H: int,
            conf=(0.95, 0.99), ci="order", boot_idx=None) -> dict:
    """At-risk figures for one line, horizon and spread. Risk direction: income and NII fall; funding cost rises."""
    v = sums(line(paths, which, s_bp), measure, years, H)            # (P,)
    b = float(sums(line(base, which, s_bp), measure, years, H)[0])
    d = -1.0 if which == "fund" else 1.0
    bal_years = float(sums(base["fund_bal"], measure, years, H)[0]) / 12.0
    out = {"baseline": b, "mean": float(v.mean()), "conf": {}, "es": {}}
    srt = np.sort(v)
    P = len(v)
    for c in conf:
        p = 1 - c if d > 0 else c                                     # P5 of income, P95 of cost
        x = float(np.quantile(v, p))
        if ci == "bootstrap":                                         # matches the run; ~120 ms a horizon
            lo, hi = np.quantile(np.quantile(v[boot_idx], p, axis=1), [0.025, 0.975])
        else:                                                         # order statistics; microseconds
            z = 1.96 * np.sqrt(P * p * (1 - p))
            lo, hi = srt[max(0, int(np.floor(P * p - z)))], srt[min(P - 1, int(np.ceil(P * p + z)))]
        short = d * (b - x)
        out["conf"][f"{round(c * 100)}"] = {
            "value": x, "at_risk": short, "ci": [float(lo), float(hi)],
            "pct_of_baseline": short / abs(b) if abs(b) > 1e-9 else None,
            "bp_per_year_of_assets": 1e4 * short / bal_years if bal_years else None}
        k = max(1, int(np.ceil((1 - c) * P)))
        tail = srt[:k] if d > 0 else srt[-k:]
        out["es"][f"{round(c * 100)}"] = {"value": float(tail.mean()), "at_risk": d * (b - float(tail.mean()))}
    return out


def outcomes_by(paths: dict, base: dict, rank_line: str, s_bp: float, measure: str, years: int, H: int,
                quantiles=(5, 10, 25, 50, 75, 90, 95), band_pct=5.0) -> dict:
    """Representative outcomes ranked by any line (the static page can only rank by gross income)."""
    v = sums(line(paths, rank_line, s_bp), measure, years, H)
    sl = slice(0 if measure == "cumulative" else 12 * (years - 1), min(12 * years, H))
    rows = {}
    for q in quantiles:
        idx = band(v, q, band_pct)
        rows[str(q)] = {k: paths[k][idx, sl].mean(axis=0).tolist() for k in ("interest", "reinv_income", "fund_cost0", "fund_bal")}
    return {"rank_by": rank_line, "spread_bp": s_bp, "rows": rows}
```

The scenario and income-statement endpoints use the same `line()` on `scenarios.npz` (one row per scenario). The
funding attribution is exact and needs nothing new. With `fb, fs` the base and scenario funded balances, and
`rb, rs` the base and scenario index + spread, all monthly:

```
funding rate     = fb × (rs − rb) / 1200
funded balance   = (fs − fb) × rb / 1200
interaction      = Δ funding cost − the two above
```

The browser version is `attParts()` in `mbs_lite/templates/scenarios.js`. Income parts come from
`meta["attribution"]` unchanged.

## 5. API surface

```python
# app/main.py
from functools import lru_cache
from pathlib import Path
import json

import numpy as np
from fastapi import BackgroundTasks, FastAPI, HTTPException, Query

from mbs_lite.risk import _boot_idx

app = FastAPI()
RUNS = Path("runs")


@lru_cache(maxsize=8)                                   # ~22 MB a run; size the cache to memory
def load(run_id: str):
    d = RUNS / run_id
    if not d.exists():
        raise HTTPException(404, f"run {run_id} not found")
    p, b, s = (dict(np.load(d / f)) for f in ("paths.npz", "baseline.npz", "scenarios.npz"))
    meta = json.loads((d / "meta.json").read_text())
    return p, b, s, meta


@lru_cache(maxsize=8)
def boot_idx(run_id: str):                              # fixed per run: same draws as the run (seed 7)
    p, _, _, meta = load(run_id)
    return _boot_idx(p["income"].shape[0], meta["antithetic"], 2000, 7)


def spread_ok(meta, s):
    lo, hi = meta["asset_funding"]["input_range_bp"]
    if not lo <= s <= hi:
        raise HTTPException(422, f"spread_bp must be within [{lo}, {hi}]")
```

| Method and path | Parameters | Returns |
|---|---|---|
| `POST /runs` | engine inputs (portfolio file id, config overrides) | `{job_id}`; the run executes in a worker |
| `GET /jobs/{job_id}` | | `{status, progress, run_id}` |
| `GET /runs/{run_id}/summary` | `spread_bp, measure, years, ci=order\|bootstrap` | the KPI rows: baseline income statement plus `summary()` for gross, funding and NII |
| `GET /runs/{run_id}/distribution` | `line, spread_bp, measure, years, bins=30` | histogram, percentiles 1–99, baseline, at-risk figures |
| `GET /runs/{run_id}/horizons` | `line, spread_bp, measure` | `summary()` for years 1..5 |
| `GET /runs/{run_id}/scenarios` | `spread_bp, measure, years` | per scenario: gross, funding, NII, Δ vs base, NII percentile in the Monte Carlo |
| `GET /runs/{run_id}/scenarios/{id}/statement` | `spread_bp` | income statement by year, monthly P&L, attribution incl. funding parts |
| `GET /runs/{run_id}/outcomes` | `rank_by=nii\|gross, spread_bp, measure, years` | `outcomes_by()` |
| `GET /runs/{run_id}/spread-sensitivity` | `measure, years, spreads=0,10,25,50,75,100` | baseline NII, NIM, P5 NII, NII at risk per spread; break-even spread |

**Response shape:** keep the field names of the dashboard's `data.js` where they exist (`baseline`, `mean`,
`pct`, `hist`, `edges`, `conf["95"]`, `es["95"]`). The front end can then switch from local computation to `fetch`
with minimal change.

## 6. Performance and caching

| Operation | Cost (5,000 paths × 60 months) |
|---|---|
| Spread applied, all horizons and both measures, percentiles | ~4 ms |
| Order-statistic intervals | negligible (one sort) |
| Bootstrap interval, 2,000 draws, one horizon | ~120 ms |
| Scenario table (24 scenarios) | < 1 ms |
| Loading a run from local disk (uncompressed npz) | tens of ms, once; then cached |

- **Default `ci=order` for interactive calls**, and `ci=bootstrap` for reports and month-end figures. Both cache by
  `(run_id, line, spread_bp, measure, years)`.
- **Debounce the spread input** in the front end (about 150 ms) and cancel in-flight requests.
- **Round the spread key** to 0.1 bp for caching. No precomputed grid of spreads is needed.
- One worker process holds a few runs in memory comfortably. For several workers, memory-map the npz files
  (`np.load(..., mmap_mode="r")` on `.npy` files) so they share pages.

## 7. Front end

- The current dashboard computes in the browser from `data.mc_paths` (annual, per path) and
  `rate_specific.monthly`. With the API:
  - replace `pathVals()`, `stats()` and `mcShare()` in `nii.js` with calls to `/distribution`, `/horizons` and
    `/scenarios`;
  - keep `setSpread()` and `setMet()` as they are.
- `data.mc_paths` can then be dropped from the page (−0.8 MB).
- **New with the API:** the "Cash flows by outcome" tab can rank outcomes by NII (`/outcomes?rank_by=nii`). The
  static page can only rank them by gross income.

## 8. Reconciliation tests (required before go-live)

1. **Same spread, same numbers.** At `spread_bp = asset_funding.spread_bp`, every row of
   `outputs/ear_by_horizon_nii.csv` must equal `/horizons?line=nii&ci=bootstrap` to within $1 (same
   `_boot_idx` seed).
2. **Linearity.** For any two spreads s1 and s2, NII(s1) − NII(s2) = −Σ fund_bal × (s1 − s2) / 120,000 on every
   path and month.
3. **Scenario base = baseline.** The BASE row of `/scenarios` equals the baseline in `/summary`, as in the run check
   "Rate-specific base = EaR baseline".
4. **Funding follows the assets.** `fund_bal[:, 0]` = portfolio UPB, and `fund_bal` falls only by principal that
   leaves the book. This is the same check as `nii.checks()`.
5. **Attribution adds up.** Income parts + funding parts = Δ NII per scenario and year.
6. **Browser = API.** For a few spreads, the static dashboard (`nii.js`) and the API agree on P5 NII and NII at risk
   to within $1m. The browser uses $1k rounding and annual buckets.

`tests/test_nii.py` already covers 2, 4 and the NII EaR definition at the package level. Extend it with API tests
using FastAPI's `TestClient`.

## 9. Limits to carry over

The funding is matched funding at the index + spread on par: no debt book, term structure, calls, premium funding or
hedges. Tail attribution, cohorts, run history and V8 stay on gross income unless the engine lane is extended
(cohort funding needs `fund_bal` and `fund_cost0` accumulated by cohort in `engine.project`). See README sections
5d and 8.
