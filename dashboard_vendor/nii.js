// Net interest income: the MBS portfolio funded at an index + spread (config asset_funding, mbs_lite/nii.py).
// Funding cost is linear in the spread and the spread moves no asset cash flow, so every figure on the page is rebuilt
// here, instantly, from spread-free parts the run stores:
//     funding cost = fund_cost0 (cost at zero spread) + funded balance × spread        NII = gross income − funding cost
// Monte Carlo: per path and year (D.mc_paths); scenarios and the baseline: per month (rate_specific.monthly, baseline_monthly).
const AF = D.asset_funding || null;
const MP = D.mc_paths || null;
const FON = !!(AF && MP);
let FSP = AF ? AF.spread_bp : 0, MET = FON ? 'nii' : 'gross';
try { const v = localStorage.getItem('mbs_fsp'); if (FON && v !== null && v !== '' && isFinite(+v)) FSP = Math.min(AF.input_range_bp[1], Math.max(AF.input_range_bp[0], +v));
  const m = localStorage.getItem('mbs_met'); if (FON && ['nii', 'gross', 'fund'].includes(m)) MET = m; } catch (e) {}
const MEAS = {nii: ['Net interest income', 'NII'], gross: ['Gross interest income', 'gross income'], fund: ['Funding cost', 'funding cost']};
const MDIR = m => m === 'fund' ? -1 : 1;           // earnings direction: a higher cost is worse
const good = (d, m = MET) => MDIR(m) * d;
const fsLabel = (sp = FSP) => !AF ? '' : SERIES_NAME[AF.index] + (Math.abs(sp) < 0.05 ? ' flat' : ` ${sp > 0 ? '+' : MINUS} ${num(Math.abs(sp), sp % 1 ? 1 : 0)} bp`);
const fcost = (c0, bal, sp = FSP) => c0 + bal * sp / 120000;      // monthly funding cost from its spread-free parts
// at-risk wording: "NII at risk", "funding cost at risk"
const atRisk = m => m === 'gross' ? 'EaR' : m === 'nii' ? 'NII at risk' : 'Funding cost at risk';

// ---------------------------------------------------------------- Monte Carlo: per-path values of a measure
let _pv = {};
function pathVals(met, ms = MS, hz = HZ, sp = FSP){
  const key = [met, ms, hz, sp].join('|'); if (_pv[key]) return _pv[key];
  const P = MP.paths, Yn = MP.years, sc = MP.scale, out = new Float64Array(P), y0 = ms === 'cumulative' ? 0 : hz - 1;
  for (let p = 0; p < P; p++) { let v = 0;
    for (let y = y0; y < hz; y++) { const i = p * Yn + y, f = MP.fund_cost0[i] + MP.fund_bal_years[i] * sp / 1e4;
      v += met === 'gross' ? MP.income[i] : met === 'fund' ? f : MP.income[i] - f; }
    out[p] = v * sc; }
  return (_pv[key] = out); }

// ---------------------------------------------------------------- baseline path: monthly parts and horizon totals
const BMD = D.baseline_monthly;
const bwin = (ms = MS, hz = HZ) => ms === 'cumulative' ? [0, 12 * hz] : [12 * (hz - 1), 12 * hz];
function baseParts(ms = MS, hz = HZ, sp = FSP){
  const [a, b] = bwin(ms, hz); let cp = 0, re = 0, c0 = 0, fb = 0;
  for (let i = a; i < b; i++) { cp += BMD.interest[i]; re += BMD.reinv[i]; if (FON) { c0 += BMD.fund_cost0[i]; fb += BMD.fund_bal[i]; } }
  const sprd = fb * sp / 120000, fund = c0 + sprd, gross = cp + re;
  return {coupon: cp, reinv: re, gross, fund0: c0, spread: sprd, fund, nii: gross - fund, balYears: fb / 12, months: b - a}; }
const baseVal = (met, ms, hz, sp) => baseParts(ms, hz, sp)[met];

// ---------------------------------------------------------------- distribution statistics for any measure and spread
// Same measures as the EaR view (whitepaper 8). Gross income uses the run's own figures (bootstrap intervals, V8);
// NII and funding cost are computed here, with order-statistic 95% intervals for the percentiles.
const PCTS = [1, 5, 10, 25, 50, 75, 90, 95, 99];
const _st = {};
function stats(met, ms = MS, hz = HZ, sp = FSP){
  if (met === 'gross' || !FON) { const e = D.ear[ms][hz - 1], t = D.ear_tail[ms][hz - 1];
    return {...e, dir: 1, conf: {'95': e.conf['95'], '99': t.conf['99']}, es: t.es, ci: 'bootstrap'}; }
  const key = [met, ms, hz, sp].join('|'); if (_st[key]) return _st[key];
  const v = Float64Array.from(pathVals(met, ms, hz, sp)).sort(), P = v.length, base = baseVal(met, ms, hz, sp), dir = MDIR(met);
  const q = p => { const h = (P - 1) * p, lo = Math.floor(h), hi = Math.ceil(h); return v[lo] + (v[hi] - v[lo]) * (h - lo); };
  let s = 0; for (const x of v) s += x; const mean = s / P;
  let m2 = 0, m3 = 0; for (const x of v) { const d = x - mean; m2 += d * d; m3 += d * d * d; }
  const sd = Math.sqrt(m2 / (P - 1)), skew = sd > 0 ? (m3 / P) / Math.pow(sd, 3) : 0;
  const ci = p => { const z = 1.96 * Math.sqrt(P * p * (1 - p)); return [v[Math.max(0, Math.floor(P * p - z))], v[Math.min(P - 1, Math.ceil(P * p + z))]]; };
  const conf = c => { const p = dir > 0 ? 1 - c : c, x = q(p), [lo, hi] = ci(p), sh = dir * (base - x);
    return {income: x, shortfall: sh, shortfall_pct: base ? sh / Math.abs(base) : null, ci_low: lo, ci_high: hi,
            shortfall_ci: dir > 0 ? [base - hi, base - lo] : [lo - base, hi - base]}; };
  const es = c => { const k = Math.max(1, Math.ceil((1 - c) * P)); let t = 0; for (let i = 0; i < k; i++) t += dir > 0 ? v[i] : v[P - 1 - i];
    const x = t / k, sh = dir * (base - x); return {income: x, shortfall: sh, shortfall_pct: base ? sh / Math.abs(base) : null, paths: k}; };
  const bins = (D.ear[ms][hz - 1].hist || []).length || 30, lo = v[0], hi = v[P - 1], w = (hi - lo) / bins || 1, hist = new Array(bins).fill(0);
  for (const x of v) hist[Math.min(bins - 1, Math.floor((x - lo) / w))]++;
  return (_st[key] = {baseline: base, mean, mean_minus_baseline_pct: base ? mean / base - 1 : null, dir, ci: 'order statistics',
    pct: Object.fromEntries(PCTS.map(p => [String(p), q(p / 100)])), hist, edges: [...Array(bins + 1).keys()].map(i => lo + i * w),
    std: sd, skew, conf: {'95': conf(0.95), '99': conf(0.99)}, es: {'95': es(0.95), '99': es(0.99)}}); }
// share of paths at or below a value (a scenario's place in the distribution of the same measure and horizon)
function mcShare(val, met){ const v = pathVals(met); let n = 0; for (const x of v) if (x <= val) n++; return n / v.length; }

function setSpread(v){ if (!FON) return; const [lo, hi] = AF.input_range_bp; v = Math.min(hi, Math.max(lo, +v));
  if (!isFinite(v) || v === FSP) return; FSP = v; _pv = {}; for (const k in _st) delete _st[k];
  try { localStorage.setItem('mbs_fsp', v); } catch (e) {}
  document.querySelectorAll('.fspv').forEach(el => { el.textContent = fsLabel(); });
  render(); }
function setMet(m){ MET = m; try { localStorage.setItem('mbs_met', m); } catch (e) {} render(); }
