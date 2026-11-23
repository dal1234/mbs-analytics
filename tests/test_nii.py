"""Net interest income (mbs_lite/nii.py): funding follows the assets, funding cost is linear in the spread, and the
spread-free parts the dashboard uses rebuild NII at any spread. Run with `python -m pytest tests`."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from mbs_lite import nii                           # noqa: E402
from mbs_lite.engine import project               # noqa: E402
from mbs_lite.prepay import SCurvePrepay          # noqa: E402
from tests.test_engine import _book, _rates       # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
FS = {"enabled": True, "index": "SOFR_1M", "spread_bp": 10.0}


def _run(inc=None, paths=40, H=36):
    rates = _rates(H=H, paths=paths, noise=0.15, seed=3)
    prepay = SCurvePrepay.from_file(ROOT / "config" / "prepay_params.yaml")
    inc = inc or {"reinvest_rate_series": "SOFR_1M"}
    off = project(_book(), rates.mc, rates, prepay, inc, H)
    base = project(_book(), rates.baseline_cube(), rates, prepay, inc, H)
    nii.attach(off, rates.mc, rates, FS)
    nii.attach(base, rates.baseline_cube(), rates, FS)
    return rates, off, base


def test_funded_balance_is_the_assets_and_falls_only_by_scheduled_principal():
    _, off, _ = _run()
    a = off.agg
    assert np.allclose(a["fund_bal"], a["begin_upb"] + a["reinv_bal"])
    assert np.allclose(a["fund_bal"][:, 0], _book()["current_upb"].sum())
    assert nii.checks(off, {"reinvest_scheduled_principal": False}, FS)[0]["status"] == "PASS"


def test_reinvesting_scheduled_principal_keeps_funding_constant():
    _, off, _ = _run({"reinvest_rate_series": "SOFR_1M", "reinvest_scheduled_principal": True})
    assert np.allclose(off.agg["fund_bal"], _book()["current_upb"].sum())


def test_funding_cost_is_linear_in_the_spread_and_uses_the_index_at_the_start_of_the_month():
    rates, off, _ = _run()
    a, H = off.agg, off.months
    r = rates.mc[:, :H, rates.col("SOFR_1M")]
    for s in (-25.0, 0.0, 10.0, 150.0):
        assert np.allclose(nii.cost(a, s), a["fund_bal"] * (r + s / 100) / 1200)
        assert np.allclose(nii.nii(a, s), a["income"] - nii.cost(a, s))


def test_path_payload_rebuilds_annual_nii_at_any_spread():
    _, off, _ = _run()
    p, H = nii.path_payload(off, scale=1.0), off.months
    P, Y = p["paths"], p["years"]
    for s in (0.0, 37.0):
        rebuilt = (np.array(p["income"]) - np.array(p["fund_cost0"]) - np.array(p["fund_bal_years"]) * s / 1e4).reshape(P, Y)
        assert np.allclose(rebuilt, nii.annual(nii.nii(off.agg, s), H), atol=1.0)


def test_nii_at_risk_measures_nii():
    _, off, base = _run()
    e = nii.ear_nii(off, base, 10.0, antithetic=False, bins=10)
    y1 = e["cumulative"][0]
    assert np.isclose(y1["baseline"], nii.nii(base.agg, 10.0)[0, :12].sum())
    assert np.isclose(y1["conf"]["95"]["income"], np.quantile(nii.nii(off.agg, 10.0)[:, :12].sum(axis=1), 0.05))
