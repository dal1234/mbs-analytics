// What the purchase-policy UI (policy_ui.js) needs from the app page, plus a stand-in for the app's local JSON API.
// Load order: sample_bundle.js, host.js, policy_ui.js, host_after.js.
const R = window.BUNDLE, TIPS = window.TIPS || {};
let CUR_VIEW = R.primary, FOCUS = null;
const CSVGEN = {};                       // policy_ui.js adds exporters for its cards
const $ = id => document.getElementById(id);
function toast(msg){ const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 3500); }
const short = n => String(n||'').replace(/^Parallel ([+\-−]?\d+) bp( ramp \d+m)?$/, (m,a,r) => a.replace('-','−') + ' bp' + (r ? ' ramp' : '')).replace('Flat (Static) Rates','Base (rates flat)')
  .replace('Zero-Vol Implied Forward','Implied forwards').replace(/ \(([+\-]?\d+)\/([+\-]?\d+)\)/, (m,a,b) => ` ${a.replace('-','−')}/${b.replace('-','−')}`)
  .replace(/ (Steepener|Flattener)/, x => x.toLowerCase());

// ---------------------------------------------------------------- demo API
// The app serves api/policy, api/validate, api/run, api/job and api/runs from a local Python server (run_nii.py serve).
// Here the same calls are answered in the browser: validation follows the server's rules (except checking that files
// exist), and Run shows the request a backend would receive instead of re-running the engine. To connect a real
// backend, set window.PP_API_LIVE = true before this file loads and serve those endpoints next to the page.
const PPV = {
  modes: ['target_balance','purchase_dollars','constant_size','runoff'], pacing: ['linear','front_loaded','back_loaded','custom'],
  rules: ['production','stack','calibrated_stack'],
  products: {'30Y':'30Y', UMBS30:'30Y', '20Y':'20Y', UMBS20:'20Y', '15Y':'15Y', UMBS15:'15Y'},
  na: {GNMA2_30:'Ginnie II needs its own prepayment model', GN30:'Ginnie II needs its own prepayment model',
       CMO:'CMOs need tranche cash flows', SPEC:'specified pools need story-level prepayment and pay-ups'},
  keys: ['purchase_mode','target_balance_path','pacing_profile','custom_weights','purchase_schedule','purchase_schedule_file',
         'purchase_schedule_unit','product_mix','coupon_selection_rule','tba_price_grid','limits','sales_schedule','capital_regime',
         'funding','opportunistic_pacing']};
const ppvNum = v => (v === null || v === '' || v === undefined || !isFinite(+v)) ? null : +v;
const ppvPct = x => Math.round(x * 100) + '%';
function ppDemoValidate(pol){ const P = [], add = (field, message) => P.push({field, message}); pol = pol || {};
  const unknown = Object.keys(pol).filter(k => !PPV.keys.includes(k)).sort();
  if (unknown.length) add('policy', `Unknown setting(s): ${unknown.join(', ')}.`);
  const mode = pol.purchase_mode ?? 'target_balance', pacing = pol.pacing_profile ?? 'linear';
  if (!PPV.modes.includes(mode)) add('purchase_mode', `Purchase mode '${mode}' is not one of ${PPV.modes.join(', ')}.`);
  if (!PPV.pacing.includes(pacing)) add('pacing_profile', `Pacing '${pacing}' is not one of ${PPV.pacing.join(', ')}.`);
  const custom = pol.custom_weights || [];
  if (pacing === 'custom' && (!custom.length || custom.some(x => ppvNum(x) === null || +x < 0))) add('custom_weights', 'Custom pacing needs weights: numbers of zero or more.');
  const asOf = R.run.as_of, a = new Date(asOf + 'T00:00:00Z');
  const dated = (key, src, positive) => { const out = {};
    Object.entries(src || {}).forEach(([d, v]) => { const t = new Date(String(d).slice(0, 10) + 'T00:00:00Z'), x = ppvNum(v);
      if (!/^\d{4}-\d{2}-\d{2}/.test(String(d)) || isNaN(t)) { add(key, `'${d}' is not a date (use YYYY-MM-DD).`); return; }
      const m = (t.getUTCFullYear() - a.getUTCFullYear()) * 12 + t.getUTCMonth() - a.getUTCMonth();
      if (m < 1) add(key, `${d}: the date must be after the as-of date (${asOf}).`);
      else if (x === null || x < 0 || (positive && x <= 0)) add(key, `${d}: the amount must be ${positive ? 'above' : 'at least'} zero.`);
      else if (m in out) add(key, `${d}: two entries fall in the same month; keep one.`);
      else out[m] = x; });
    return out; };
  const targets = dated('target_balance_path', pol.target_balance_path, true);
  if (mode === 'target_balance' && !Object.keys(targets).length && !P.some(p => p.field === 'target_balance_path')) add('target_balance_path', 'Target-balance mode needs at least one target date.');
  const unit = pol.purchase_schedule_unit ?? 'face';
  if (!['face','cash'].includes(unit)) add('purchase_schedule_unit', 'Schedule amounts are face (UPB) or cash.');
  const sched = dated('purchase_schedule', pol.purchase_schedule, false);
  if (mode === 'purchase_dollars' && !Object.keys(sched).length && !pol.purchase_schedule_file) add('purchase_schedule', 'Purchase-dollars mode needs a schedule with at least one month.');
  const mix = {};
  Object.entries(pol.product_mix || {}).forEach(([p, w]) => { const key = String(p).toUpperCase().replace(/[ -]/g, ''), x = ppvNum(w);
    if (key in PPV.na) { if (x) add('product_mix', `${p} is not modelled yet: ${PPV.na[key]}.`); return; }
    if (!(key in PPV.products)) add('product_mix', `Unknown product '${p}' (use 30Y, 20Y or 15Y UMBS).`);
    else if (x === null || x < 0) add('product_mix', `${p}: the share must be zero or more.`);
    else if (x > 0) mix[PPV.products[key]] = (mix[PPV.products[key]] || 0) + x; });
  const tot = Object.values(mix).reduce((s, x) => s + x, 0);
  if (mode !== 'runoff' && Math.abs(tot - 1) > 1e-6) add('product_mix', `Product mix adds to ${ppvPct(tot)}; it must add to 100%.`);
  const cr = pol.coupon_selection_rule || {}, rule = cr.rule || 'production';
  if (!PPV.rules.includes(rule)) add('coupon_selection_rule', `Coupon rule '${rule}' is not one of ${PPV.rules.join(', ')}.`);
  else if (rule === 'stack') { let sw = 0;
    (cr.stack || []).forEach(r => { const o = ppvNum(r.offset), w = ppvNum(r.weight);
      if (o === null || w === null || w < 0) add('coupon_selection_rule', 'Each stack row needs a numeric offset and a weight of zero or more.'); else sw += w; });
    if (Math.abs(sw - 1) > 1e-6) add('coupon_selection_rule', `Stack weights add to ${ppvPct(sw)}; they must add to 100%.`); }
  if (Object.values(pol.sales_schedule || {}).some(v => ppvNum(v))) add('sales_schedule', 'Discretionary sales are not modelled yet; leave the schedule empty.');
  if (pol.opportunistic_pacing) add('opportunistic_pacing', 'Opportunistic pacing needs an MBS OAS series the rate scenarios do not have; leave it off.');
  return P; }

function ppDemoShowRequest(body){ const c = $('ppDemoReq'); if (!c) return;
  $('ppDemoJson').textContent = JSON.stringify(body, null, 2); c.hidden = false;
  c.scrollIntoView({block: 'nearest', behavior: 'smooth'}); }
function ppDemoCopy(){ const t = $('ppDemoJson').textContent;
  (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Request copied'), () => toast('Select the text to copy it')); }

if (!window.PP_API_LIVE && window.fetch) {
  const realFetch = window.fetch.bind(window);
  const reply = (status, obj) => Promise.resolve(new Response(JSON.stringify(obj), {status, headers: {'Content-Type': 'application/json'}}));
  window.fetch = (url, opt = {}) => { const m = String(url).match(/(?:^|\/)api\/(\w+)$/); if (!m) return realFetch(url, opt);
    let body = null; try { body = opt.body ? JSON.parse(opt.body) : null; } catch (e) { return reply(400, {error: 'The request body is not JSON.'}); }
    switch (m[1]) {
      case 'policy': return reply(200, {policy: R.run.purchase_policy ? R.run.purchase_policy.inputs : null, source: 'sample run ' + R.run.run_id,
        as_of: R.run.as_of, horizon_months: R.run.horizon_months, scenarios: Object.keys(R.views[R.primary].scenarios).length, job: null});
      case 'validate': { const p = ppDemoValidate(body && body.policy); return reply(200, {ok: !p.length, problems: p}); }
      case 'run': { const p = ppDemoValidate(body && body.policy); if (p.length) return reply(400, {problems: p});
        ppDemoShowRequest(body); return reply(501, {error: 'Demo: no engine is connected. The request is shown below the card.'}); }
      case 'job': return reply(200, {state: 'idle'});
      case 'runs': return reply(200, {runs: window.SAMPLE_RUNS || []});
    }
    return reply(404, {error: 'No such endpoint: ' + m[1]}); };
}
