"""Net interest income: the MBS portfolio funded at an index rate plus a spread (config ``asset_funding``).

Every dollar of asset is funded: the funded balance is the MBS balance still held plus the reinvested principal,
both at the start of the month. Principal that leaves the book (scheduled paydown, unless it is reinvested) repays
funding. The funding rate resets monthly, like the reinvestment rate: the index at the start of the month + spread.

    funded(t)        = balance(t-1) + reinvested(t-1)                                 (start of month t)
    funding cost(t)  = funded(t) x (index at the start of month t + spread) / 1200
    NII(t)           = income(t) - funding cost(t)

Funding cost is linear in the spread and the spread does not change any asset cash flow, so each projection keeps
two spread-free parts per path and month and any spread is applied afterwards:

    fund_cost0(t) = funded(t) x index(t) / 1200                                       (the cost at zero spread)
    fund_bal(t)   = funded(t)
    funding cost(t; s bp) = fund_cost0(t) + fund_bal(t) x s / 120,000

That is what lets the dashboard (or an API) take any spread and recompute NII, its Monte Carlo distribution and every
scenario instantly, without rerunning the engine.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .risk import MEASURES, ear, sums

KEYS = ("fund_bal", "fund_cost0")


def settings(cfg: dict) -> dict:
    """The ``asset_funding`` block with defaults; ``enabled`` false (or no block) turns NII off."""
    a = dict(cfg.get("asset_funding") or {})
    if not a or a.get("enabled", True) is False:
        return {"enabled": False}
    rng = a.get("input_range_bp", [-50, 300])
    return {"enabled": True, "index": a.get("index", "SOFR_1M"), "spread_bp": float(a.get("spread_bp", 0.0)),
            "input_range_bp": [float(rng[0]), float(rng[1])], "basis": "par",
            "source": (a.get("source") or "").strip()}


def attach(proj, cube: np.ndarray, rates, fs: dict) -> None:
    """Add ``fund_bal`` and ``fund_cost0`` (P, H) to a projection's portfolio totals, in place."""
    a, H = proj.agg, proj.months
    F = a["begin_upb"] + a["reinv_bal"]
    r = cube[:, :H, rates.col(fs["index"])]              # index set at the start of month m = cube[:, m - 1]
    a["fund_bal"] = F
    a["fund_cost0"] = F * r / 1200.0


def cost(agg: dict, spread_bp: float) -> np.ndarray:
    return agg["fund_cost0"] + agg["fund_bal"] * spread_bp / 120_000.0


def nii(agg: dict, spread_bp: float) -> np.ndarray:
    return agg["income"] - cost(agg, spread_bp)


class _View:
    """A projection whose "income" is NII at one spread, so risk.ear measures NII at risk unchanged."""

    def __init__(self, proj, spread_bp: float):
        self.months, self.n_years = proj.months, proj.n_years
        self.agg = {**proj.agg, "income": nii(proj.agg, spread_bp)}


def ear_nii(off, base, spread_bp: float, antithetic: bool, bins: int) -> dict:
    """NII at risk at one spread (95% and 99%, expected shortfall), the same method as income EaR."""
    return ear(_View(off, spread_bp), _View(base, spread_bp), confs=(0.95, 0.99), es_confs=(0.95, 0.99),
               antithetic=antithetic, bins=bins)


def annual(monthly: np.ndarray, H: int) -> np.ndarray:
    Y = int(np.ceil(H / 12))
    return np.stack([monthly[..., 12 * y:min(12 * (y + 1), H)].sum(axis=-1) for y in range(Y)], axis=-1)


def path_payload(off, scale: float = 1e3) -> dict:
    """Per path and year: gross income, funding cost at zero spread and funded balance-years, in $ thousands (ints).
    Enough to rebuild the NII and funding-cost distributions at any spread, for both measures and every horizon:

        funding cost(y; s) = fund_cost0(y) + fund_bal_years(y) x s / 10,000       (fund_bal_years = sum of funded / 12)
    """
    a, H = off.agg, off.months
    P, Y = a["income"].shape[0], off.n_years
    q = lambda x: np.round(x / scale).astype(np.int64).ravel().tolist()   # noqa: E731
    return {"paths": int(P), "years": int(Y), "scale": scale, "layout": "path-major: value[p * years + y]",
            "income": q(annual(a["income"], H)), "fund_cost0": q(annual(a["fund_cost0"], H)),
            "fund_bal_years": q(annual(a["fund_bal"], H) / 12.0)}


def baseline_payload(base) -> dict:
    a = base.agg
    return {"fund_bal": np.round(a["fund_bal"][0], 2).tolist(), "fund_cost0": np.round(a["fund_cost0"][0], 2).tolist()}


def checks(off, inc: dict, fs: dict) -> list:
    """Funding follows the assets: funded balance falls only by principal that leaves the book."""
    a = off.agg
    out_flow = a["sched"] * (0.0 if inc.get("reinvest_scheduled_principal", False) else 1.0)
    err = float(np.abs(a["fund_bal"][:, 1:] - (a["fund_bal"][:, :-1] - out_flow[:, :-1])).max()) if a["fund_bal"].shape[1] > 1 else 0.0
    e2 = float(np.abs(a["fund_bal"][:, 0] - a["begin_upb"][:, 0]).max())
    return [{"check": "Funding follows the assets", "status": "PASS" if max(err, e2) < 1.0 else "FAIL",
             "detail": f"funded balance starts at the portfolio UPB and falls only by principal that leaves the book, on all "
                       f"{a['income'].shape[0]:,} paths (max difference ${max(err, e2):,.2f}); funded at {fs['index'].replace('_', ' ')} "
                       f"+ spread, NII = income − funding cost"}]


def ear_frame(e: dict, spread_bp: float) -> pd.DataFrame:
    rows = []
    for m in MEASURES:
        for r in e[m]:
            c, c99 = r["conf"]["95"], r["conf"]["99"]
            rows.append({"spread_bp": spread_bp, "measure": m, "years": r["years"], "baseline_nii": r["baseline"],
                         "mean_nii": r["mean"], **{f"p{k}": v for k, v in r["pct"].items()},
                         "nii_at_95": c["income"], "nii_at_risk95_usd": c["shortfall"], "nii_at_risk95_pct": c["shortfall_pct"],
                         "ci_low_95": c["ci_low"], "ci_high_95": c["ci_high"], "nii_at_risk99_usd": c99["shortfall"],
                         "es95_usd": r["es"]["95"]["shortfall"], "es99_usd": r["es"]["99"]["shortfall"]})
    return pd.DataFrame(rows)


def path_frame(off, spread_bp: float) -> pd.DataFrame:
    """Funding cost and NII per path at the configured spread, both measures and every horizon (mc_path_nii.csv)."""
    a, H, Y = off.agg, off.months, off.n_years
    c, n = cost(a, spread_bp), nii(a, spread_bp)
    t = pd.DataFrame({"path": np.arange(1, a["income"].shape[0] + 1)})
    for m in MEASURES:
        for y in range(1, Y + 1):
            t[f"funding_cost_{m}_y{y}"] = sums(c, m, y, H)
            t[f"nii_{m}_y{y}"] = sums(n, m, y, H)
    return t
