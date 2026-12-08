// Purchase-policy UI, verbatim from nii/report/policy_ui.py (JS).
// ---------------------------------------------------------------- purchase policy: inputs card + result cards
const PP = {live: false, open: false, running: false, server: null, edit: null, runPol: null, errs: {}, poll: null, incH: 'y1', saved: []};
const ppEl = id => document.getElementById(id);
const ppN = (v,d=1) => (v==null||!isFinite(v)) ? '—' : Number(v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const ppBN = (v,d=1) => (v==null||!isFinite(v)) ? '—' : (v<0?'−':'') + '$' + ppN(Math.abs(v)/1e9,d) + 'bn';
const ppMN = v => (v==null||!isFinite(v)) ? '—' : (v<0?'−':'') + ppN(Math.abs(v)/1e6,0);
const ppEsc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
const PP_MODES = [['target_balance','Target balance','Buy whatever lands the securities balance on the target at each date, after that scenario\'s runoff. Re-solves under every rate scenario.'],
  ['purchase_dollars','Purchase dollars','Buy a fixed schedule; the balance floats with runoff.'],
  ['constant_size','Constant size','Replace the principal that paid down, a month later when the cash arrives.'],
  ['runoff','Runoff','Buy nothing; paydowns are held as cash at SOFR.']];
const PP_PACING = [['linear','Linear'],['front_loaded','Front-loaded'],['back_loaded','Back-loaded'],['custom','Custom']];
const PP_RULE = {production:'The coupon nearest each product\'s current-coupon yield in that month and scenario (prices near par).',
  stack:'Offsets around the production coupon, with weights that add to 100%.', calibrated_stack:'The production stack measured from new issues, shifted with each month\'s rates.'};
const PP_PRODUCTS = [['30Y','UMBS 30-year'],['20Y','UMBS 20-year'],['15Y','UMBS 15-year']];
const PP_NA = [['Ginnie II 30-year','needs a Ginnie prepayment model'],['CMO','needs tranche cash flows'],['Specified pools','needs story-level prepayment and pay-ups']];
const PP_FIELD = {target_balance_path:'targets', purchase_schedule:'sched', purchase_schedule_unit:'sched', purchase_schedule_file:'sched',
  pacing_profile:'custom', custom_weights:'custom', product_mix:'mix', coupon_selection_rule:'stack', tba_price_grid:'grid'};

// policy dict (dollars, shares) <-> form state ($bn, %)
function ppFromPolicy(p){ p = p || {};
  const rows = o => Object.entries(o || {}).map(([d,v]) => ({d:String(d).slice(0,10), v:+v/1e9})).sort((a,b) => a.d < b.d ? -1 : 1);
  const mix = {}; PP_PRODUCTS.forEach(([k]) => mix[k] = Math.round(1e4*((p.product_mix||{})[k] || 0))/100);
  const cr = p.coupon_selection_rule || {};
  return {mode: p.purchase_mode || 'target_balance', targets: rows(p.target_balance_path), sched: rows(p.purchase_schedule),
    unit: p.purchase_schedule_unit || 'face', pacing: p.pacing_profile || 'linear', custom: (p.custom_weights || []).join(', '),
    mix, rule: cr.rule || 'production', stack: (cr.stack || []).map(r => ({o:+r.offset, w:Math.round(1e4*(+r.weight))/100})),
    px: p.tba_price_grid ? 'grid' : 'model', grid: p.tba_price_grid || '', rest: p}; }
function ppToPolicy(s){ const p = JSON.parse(JSON.stringify(s.rest || {}));
  const dict = rows => Object.fromEntries(rows.filter(r => r.d).map(r => [r.d, Math.round(+r.v*1e9)]));
  p.purchase_mode = s.mode; p.target_balance_path = dict(s.targets); p.purchase_schedule = dict(s.sched); p.purchase_schedule_unit = s.unit;
  p.pacing_profile = s.pacing; p.custom_weights = String(s.custom).split(/[,\s]+/).filter(Boolean).map(Number);
  p.product_mix = Object.fromEntries(Object.entries(s.mix).filter(([,v]) => +v > 0).map(([k,v]) => [k, +v/100]));
  p.coupon_selection_rule = {rule: s.rule, stack: s.rule === 'stack' ? s.stack.map(r => ({offset:+r.o, weight:+r.w/100})) : []};
  p.tba_price_grid = s.px === 'grid' && s.grid ? s.grid : null;
  return p; }
const ppCanon = p => { const q = ppToPolicy(ppFromPolicy(p)); delete q.rest;
  return JSON.stringify(['purchase_mode','target_balance_path','purchase_schedule','purchase_schedule_unit','pacing_profile','custom_weights','product_mix','coupon_selection_rule','tba_price_grid'].map(k => q[k])); };

function ppSummary(s){ const parts = [];
  if (!s) return '<span>No purchase policy in this run: ' + ppEsc(((R.run.settings||{}).balance_sheet||'').replace(/_/g,' ')) + ', reinvest ' + ppEsc(((R.run.settings||{}).reinvest||'').replace(/_/g,' ')) + ' (nii.yaml)</span>';
  const m = PP_MODES.find(x => x[0] === s.mode);
  if (s.mode === 'target_balance') parts.push('Target ' + (s.targets.length ? s.targets.map(t => `${ppBN(t.v*1e9,0)} by ${t.d}`).join(', then ') : '(none)'), PP_PACING.find(x => x[0] === s.pacing)[1] + ' pacing');
  else if (s.mode === 'purchase_dollars') parts.push(`Purchase dollars: ${ppBN(s.sched.reduce((a,r) => a + (+r.v||0), 0)*1e9)} scheduled (${s.unit})`);
  else parts.push(m ? m[1] : s.mode);
  if (s.mode !== 'runoff') { parts.push('UMBS ' + PP_PRODUCTS.filter(([k]) => +s.mix[k] > 0).map(([k]) => `${k} ${ppN(+s.mix[k],0)}%`).join(' / '));
    parts.push({production:'production coupon', stack:'coupon stack', calibrated_stack:'calibrated stack'}[s.rule] + (s.px === 'grid' ? ' · TBA price grid' : '')); }
  return parts.map(x => `<span>${ppEsc(x)}</span>`).join('<span class="sepd">·</span>'); }

// ---------------------------------------------------------------- form
function ppSeg(id, items, cur, on){ const e = ppEl(id); e.innerHTML = items.map(([k,l]) => `<button type="button" class="sg${k===cur?' on':''}" role="radio" aria-checked="${k===cur}" data-k="${k}">${l}</button>`).join('');
  e.onclick = ev => { const b = ev.target.closest('.sg'); if (!b || b.disabled) return; on(b.dataset.k); }; }
function ppRows(key, tbody, cols){ const S = PP.edit;
  ppEl(tbody).innerHTML = S[key].map((r,i) => `<tr>${cols.map(c => `<td${c.w?` style="width:${c.w}"`:''}>${c(r,i)}</td>`).join('')}<td style="width:28px"><button type="button" class="x ppedit" aria-label="Remove row ${i+1}" onclick="ppDel('${key}',${i})">×</button></td></tr>`).join(''); }
const ppDate = (key, i, r, lab) => `<input type="date" id="pp-${key}-d-${i}" value="${r.d}" data-pk="${key}" data-i="${i}" data-f="d" aria-label="${lab} ${i+1}">`;
const ppNum = (key, i, v, step, lab) => `<input type="number" id="pp-${key}-v-${i}" value="${v}" step="${step}" data-pk="${key}" data-i="${i}" data-f="${key==='stack'?'w':'v'}" aria-label="${lab} ${i+1}">`;
function ppRenderRows(){
  const c1 = (k, lab) => Object.assign((r,i) => ppDate(k, i, r, lab), {w:'55%'});
  ppRows('targets','ppTargets',[c1('targets','Target date'), (r,i) => ppNum('targets', i, r.v, 0.5, 'Target balance $bn')]);
  ppRows('sched','ppSched',[c1('sched','Schedule month'), (r,i) => ppNum('sched', i, r.v, 0.5, 'Purchase amount $bn')]);
  ppRows('stack','ppStack',[Object.assign((r,i) => `<select id="pp-stack-o-${i}" data-pk="stack" data-i="${i}" data-f="o" aria-label="Coupon offset ${i+1}">${[-1,-0.5,0,0.5,1].map(o => `<option value="${o}"${+r.o===o?' selected':''}>${o>0?'+':o<0?'−':''}${ppN(Math.abs(o),1)}</option>`).join('')}</select>`, {w:'50%'}),
    (r,i) => ppNum('stack', i, r.w, 5, 'Coupon weight %')]);
  ppLock(); }
function ppAdd(k){ const S = PP.edit, last = S[k][S[k].length-1];
  const next = d => { const t = new Date((d || R.run.as_of) + 'T00:00:00Z'); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 4, 0)).toISOString().slice(0,10); };
  S[k].push(k === 'stack' ? {o:1, w:0} : {d: next(last && last.d), v: last ? last.v : 100}); ppRenderRows(); ppChanged(); }
function ppDel(k, i){ PP.edit[k].splice(i,1); ppRenderRows(); ppChanged(); }
function ppRenderMix(){ const S = PP.edit;
  ppEl('ppMix').innerHTML = PP_PRODUCTS.map(([p,l]) => `<div class="mixrow"><label for="pp-mix-${p}">${l}</label><input type="number" id="pp-mix-${p}" value="${S.mix[p]}" step="5" min="0" max="100"><div class="mixbar"><i id="pp-mixbar-${p}" style="width:${Math.min(100,+S.mix[p]||0)}%"></i></div></div>`).join('')
    + PP_NA.map(([l,why]) => `<div class="mixrow na" title="${ppEsc(why)}"><span>${l}</span><input type="number" value="0" disabled aria-label="${l} share, not modelled"><span class="natag">not modelled</span></div>`).join('');
  PP_PRODUCTS.forEach(([p]) => ppEl('pp-mix-'+p).addEventListener('input', ev => { S.mix[p] = ev.target.value === '' ? 0 : +ev.target.value; ppEl('pp-mixbar-'+p).style.width = Math.min(100, S.mix[p]) + '%'; ppChanged(); }));
  ppLock(); }
function ppRenderControls(){ const S = PP.edit;
  ppSeg('ppMode', PP_MODES, S.mode, k => { S.mode = k; ppRenderControls(); ppChanged(); });
  ppEl('ppModeHint').textContent = PP_MODES.find(m => m[0] === S.mode)[2];
  ppEl('ppTargetBox').hidden = S.mode !== 'target_balance'; ppEl('ppPacingBox').hidden = S.mode !== 'target_balance'; ppEl('ppSchedBox').hidden = S.mode !== 'purchase_dollars';
  ppSeg('ppPacing', PP_PACING, S.pacing, k => { S.pacing = k; ppRenderControls(); ppChanged(); });
  ppEl('ppCustomBox').hidden = S.pacing !== 'custom'; ppEl('ppCustom').value = S.custom;
  ppSeg('ppUnit', [['face','Face (UPB)'],['cash','Cash spent']], S.unit, k => { S.unit = k; ppRenderControls(); ppChanged(); });
  ppSeg('ppPx', [['model','Model price (current-coupon yield)'],['grid','TBA price grid file']], S.px, k => { S.px = k; ppRenderControls(); ppChanged(); });
  ppEl('ppGridBox').hidden = S.px !== 'grid'; ppEl('ppGrid').value = S.grid;
  ppEl('ppRule').value = S.rule; ppEl('ppRuleHint').textContent = PP_RULE[S.rule]; ppEl('ppStackBox').hidden = S.rule !== 'stack';
  const b0 = R.views[R.primary].kpi.upb; ppEl('ppTargetHint').textContent = `Held flat after the last date. Securities balance at the as-of (${R.run.as_of}): ${ppBN(b0)}.`;
  ppLock(); }
function ppLock(){ document.querySelectorAll('#ppBody input, #ppBody select, #ppBody .sg').forEach(x => { x.disabled = !PP.live || PP.running || !!x.closest('.mixrow.na'); });
  document.querySelectorAll('#ppCard .ppedit').forEach(x => x.hidden = !PP.live); }
function ppMixTot(){ const t = Object.values(PP.edit.mix).reduce((a,b) => a + (+b||0), 0);
  ppEl('ppMixTot').innerHTML = `<b class="${Math.abs(t-100) < 0.01 || PP.edit.mode === 'runoff' ? 'ok' : 'fail'}">${ppN(t,0)}%</b>`; return t; }

function ppShowErrors(){ const by = {};
  (PP.errs.problems || []).forEach(p => { const k = PP_FIELD[p.field] || 'policy'; (by[k] = by[k] || []).push(p.message); });
  const t = ppMixTot(); if (PP.edit.mode !== 'runoff' && Math.abs(t - 100) > 0.01 && !by.mix) by.mix = [`Product mix adds to ${ppN(t,0)}%; it must add to 100%.`];
  ['targets','sched','custom','mix','stack','grid','policy'].forEach(k => { const e = ppEl('ppE-' + k); if (e) e.innerHTML = (by[k] || []).map(m => `<div>${ppEsc(m)}</div>`).join(''); });
  PP_PRODUCTS.forEach(([p]) => { const e = ppEl('pp-mix-' + p); if (e) e.classList.toggle('bad', !!by.mix); });
  return Object.values(by).reduce((a,b) => a + b.length, 0); }
function ppSetStatus(html){ ppEl('ppStatus').innerHTML = html; }
function ppChanged(){ PP.errs = {}; const n = ppShowErrors();
  ppEl('ppSummary').innerHTML = ppSummary(PP.edit);
  if (PP.running) return;
  const dirty = ppCanon(ppToPolicy(PP.edit)) !== ppCanon(PP.runPol || {});
  ppEl('ppRun').disabled = n > 0;
  if (!PP.live) { ppSetStatus(R.run.purchase_policy ? `<span class="dot"></span><span>Inputs used for run ${ppEsc(R.run.run_id)}</span>` : `<span class="dot n"></span><span>Run ${ppEsc(R.run.run_id)}</span>`); return; }
  if (n) ppSetStatus(`<span class="dot r"></span><span>Fix ${n} problem${n>1?'s':''} before running</span>`);
  else if (dirty || !R.run.purchase_policy) ppSetStatus(`<span class="dot a"></span><span>${R.run.purchase_policy ? 'Inputs changed since this run. Run to update the page.' : 'This run has no purchase policy. Run to apply these inputs.'}</span>`);
  else ppSetStatus(`<span class="dot"></span><span>The page matches these inputs · run ${ppEsc(R.run.run_id)}</span>`); }
function ppToggle(force){ PP.open = force == null ? !PP.open : force; ppEl('ppBody').hidden = !PP.open;
  ppEl('ppEdit').textContent = PP.open ? 'Hide inputs' : (PP.live ? 'Edit policy' : 'Show inputs'); ppEl('ppEdit').setAttribute('aria-expanded', String(PP.open)); }
function ppWire(){
  ppEl('ppBody').addEventListener('input', ev => { const t = ev.target; if (!t.dataset || !t.dataset.pk) return;
    PP.edit[t.dataset.pk][+t.dataset.i][t.dataset.f] = t.type === 'number' || t.dataset.f === 'o' ? (t.value === '' ? '' : +t.value) : t.value; ppChanged(); });
  ppEl('ppRule').addEventListener('change', ev => { PP.edit.rule = ev.target.value; if (PP.edit.rule === 'stack' && !PP.edit.stack.length) PP.edit.stack = [{o:-0.5,w:25},{o:0,w:50},{o:0.5,w:25}];
    ppRenderRows(); ppRenderControls(); ppChanged(); });
  ppEl('ppCustom').addEventListener('input', ev => { PP.edit.custom = ev.target.value; ppChanged(); });
  ppEl('ppGrid').addEventListener('input', ev => { PP.edit.grid = ev.target.value; ppChanged(); }); }

// ---------------------------------------------------------------- server calls (run_nii.py serve)
async function ppApi(path, body){ const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), body ? 20000 : 2500);
  try { const r = await fetch('api/' + path, {method: body ? 'POST' : 'GET', headers: body ? {'Content-Type':'application/json'} : {}, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal, cache: 'no-store'});
    const j = await r.json().catch(() => null); return {ok: r.ok, status: r.status, j}; }
  catch (e) { return {ok: false, status: 0, j: null}; } finally { clearTimeout(t); } }
async function ppValidate(){ const r = await ppApi('validate', {policy: ppToPolicy(PP.edit)});
  if (!r.j) { toast('The local app did not answer.'); return false; }
  PP.errs = r.j; const n = ppShowErrors(); ppChanged();
  toast(n ? `${n} problem${n>1?'s':''} to fix` : 'Inputs look good'); return !n; }
async function ppRun(){ if (PP.running) return;
  const body = {policy: ppToPolicy(PP.edit), scenarios: ppEl('ppScen').value, attribution: ppEl('ppAttr').checked, pacing: ppEl('ppPace').checked,
    mc: ppEl('ppMc').checked};
  const r = await ppApi('run', body);
  if (!r.ok) { if (r.j && r.j.problems) { PP.errs = r.j; ppShowErrors(); ppSetStatus(`<span class="dot r"></span><span>Fix the problems shown before running</span>`); }
    else toast((r.j && r.j.error) || 'Could not start the run.'); return; }
  ppWatch(r.j.job); }
function ppWatch(job){ PP.running = true; ppLock(); ppEl('ppRun').disabled = true; ppEl('ppCheck').disabled = true;
  const show = j => { const pct = Math.min(95, Math.round(100 * (j.elapsed || 0) / Math.max(10, j.expected || 40)));
    ppSetStatus(`<span class="dot b"></span><span class="prog"><i style="width:${pct}%"></i></span><span>${ppEsc(j.step || 'Starting')} · ${Math.round(j.elapsed || 0)} s</span>`); };
  show(job);
  clearInterval(PP.poll);
  PP.poll = setInterval(async () => { const r = await ppApi('job'); if (!r.j) return; const j = r.j;
    if (j.state === 'running' || j.state === 'queued') { show(j); return; }
    clearInterval(PP.poll); PP.running = false;
    if (j.state === 'done') { ppSetStatus(`<span class="dot"></span><span>Run ${ppEsc(j.run_id || '')} finished in ${Math.round(j.elapsed)} s. Loading…</span>`);
      try { sessionStorage.setItem('pp_open', '1'); } catch (e) {} setTimeout(() => location.reload(), 400); }
    else { PP.errs = j.problems ? {problems: j.problems} : {problems: [{field:'policy', message: 'The run failed: ' + (j.error || 'unknown error') + '. Details are in the terminal running the app.'}]};
      ppLock(); ppEl('ppCheck').disabled = false; ppShowErrors(); ppSetStatus(`<span class="dot r"></span><span>The run failed</span>`); ppChanged(); } }, 1000); }

// ---------------------------------------------------------------- saved runs (inputs, and results kept under runs/<id>/)
const ppSetFromN = n => n === 1 ? 'base' : n === 3 ? 'three' : 'deterministic';
async function ppSavedRuns(){ const r = await ppApi('runs'); const runs = (r.j && r.j.runs) || []; PP.saved = runs;
  const sel = ppEl('ppSaved'), box = ppEl('ppSavedBox');
  box.hidden = !runs.length; if (!runs.length) return;
  sel.innerHTML = runs.map((x, i) => `<option value="${i}">${ppEsc(x.when)} · ${ppEsc(String(x.describe || 'No purchase policy (nii.yaml rules)').replace(/^Policy · /, ''))}`
    + (x.has_results ? ` · ${x.n_scenarios} scenario${x.n_scenarios === 1 ? '' : 's'}${x.mc ? ' · Monte Carlo' : ''}${x.attribution ? ' · attribution' : ''}` : ' · inputs only')
    + (x.current ? ' · on this page' : '') + '</option>').join('');
  sel.onchange = ppSavedPick; ppSavedPick(); }
function ppSavedPick(){ const x = (PP.saved || [])[+ppEl('ppSaved').value]; if (!x) return;
  const v = ppEl('ppView'); if (x.has_results) { v.href = x.url; v.removeAttribute('aria-disabled'); v.title = 'Open the saved results of run ' + x.run_id + ' in a new tab (read-only)'; }
  else { v.removeAttribute('href'); v.setAttribute('aria-disabled', 'true'); v.title = 'Results of this run were not kept'; }
  ppEl('ppLoad').disabled = !x.policy || PP.running;
  ppEl('ppSavedHint').textContent = (x.run_id ? `Run ${x.run_id}` : 'Results not kept') + (x.policy_file ? ` · ${x.policy_file}` : '')
    + (x.policy ? '' : ' · this run used the nii.yaml rules, so there are no policy inputs to load'); }
function ppLoadSaved(){ const x = (PP.saved || [])[+ppEl('ppSaved').value]; if (!x || !x.policy || PP.running) return;
  PP.edit = ppFromPolicy(x.policy); ppRenderControls(); ppRenderRows(); ppRenderMix();
  if (x.has_results) { ppEl('ppScen').value = ppSetFromN(x.n_scenarios); ppEl('ppAttr').checked = !!x.attribution; ppEl('ppPace').checked = !!x.pacing; ppEl('ppMc').checked = !!x.mc; }
  ppChanged(); toast(`Inputs of the ${x.when} run loaded. Run to see their results here${x.has_results ? ', or View results to open the saved ones' : ''}.`); }

async function ppInit(){
  const linked = location.hash === '#ppCard';          // read now: the page drops the hash after scrolling
  PP.runPol = R.run.purchase_policy ? R.run.purchase_policy.inputs : null;
  const r = await ppApi('policy');
  PP.live = !!(r.ok && r.j && r.j.policy);
  PP.server = PP.live ? r.j : null;
  PP.edit = ppFromPolicy(PP.live ? r.j.policy : PP.runPol);
  ppEl('ppRo').hidden = PP.live;
  const saved = /\/runs\/[^/]+\/[^/]*$/.test(location.pathname);
  ppEl('ppRo').innerHTML = saved ? 'This is a saved earlier run, shown read-only. To change the inputs or run again, open the <a href="../../index.html">app\'s main page</a>, where "Start from a saved run" can load these inputs.'
    : PP.runPol ? 'These are the inputs used for this run. This page cannot run the engine; to change them, start the app on your machine with <span class="mono">run_nii.py serve</span>.'
    : 'This run used the balance-sheet and reinvestment rules in nii.yaml. To try a purchase policy, start the app on your machine with <span class="mono">run_nii.py serve</span>, or run with <span class="mono">--policy</span>.';
  ppWire(); ppRenderControls(); ppRenderRows(); ppRenderMix(); ppToggle(linked || (PP.live && (() => { try { return sessionStorage.getItem('pp_open') === '1'; } catch (e) { return false; } })()));
  ppEl('ppPace').checked = !!(R.sensitivity && (R.sensitivity.rows || []).some(x => x.id === 'pacing'));
  ppEl('ppMc').checked = !!R.views[R.primary].mc;
  ppChanged();
  if (PP.live) ppSavedRuns();
  if (PP.live && r.j.job && (r.j.job.state === 'running' || r.j.job.state === 'queued')) ppWatch(r.j.job); }

// ---------------------------------------------------------------- result cards (called from render)
function ppChart(id, opts){ const el = ppEl(id); if (!el) return; const W = 560, Hh = opts.h || 230, L = 52, Rr = 16, T = 14, Bm = 24, n = opts.n;
  let lo = opts.lo, hi = opts.hi; if (hi - lo < 1e-9) hi = lo + 1;
  const span = hi - lo, step = [0.5,1,2,2.5,5,10,20,25,50,100,250].map(x => x*1e9).find(s => span / s <= 6) || 500e9;
  lo = Math.floor(lo/step)*step; hi = Math.ceil(hi/step)*step;
  const X = m => L + (W - L - Rr) * m / n, Y = v => T + (Hh - T - Bm) * (hi - v) / (hi - lo);
  let g = '';
  for (let v = lo; v <= hi + 1; v += step) g += `<line x1="${L}" x2="${W-Rr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${v===lo?'#C9D1DA':'#EEF1F4'}"/><text x="${L-6}" y="${(Y(v)+3).toFixed(1)}" text-anchor="end">$${ppN(v/1e9, step < 1e9 ? 1 : 0)}bn</text>`;
  for (let m = 0; m <= n; m += 6) g += `<text x="${X(m).toFixed(1)}" y="${Hh-6}" text-anchor="middle">${m===0?'Now':'+'+m+'m'}</text>`;
  g += opts.draw(X, Y);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" width="100%" role="img" aria-label="${ppEsc(opts.label)}">${g}</svg>`; }
const ppLine = (pts, X, Y, c, w, dash) => `<polyline points="${pts.map(([m,v]) => X(m).toFixed(1)+','+Y(v).toFixed(1)).join(' ')}" fill="none" stroke="${c}" stroke-width="${w}"${dash?` stroke-dasharray="${dash}"`:''} stroke-linejoin="round"/>`;

function polRender(B){ if (!ppEl('ppBalCard')) return;
  const k = B.kpi, base = B.scenarios[k.base_id], P = B.policy, has = !!(P && base.monthly[0] && 'purchases_face' in base.monthly[0]);
  const ids = Object.keys(B.scenarios).filter(s => B.scenarios[s].type !== 'monte_carlo');
  const nm = s => short(B.scenarios[s].name);
  const cmp = FOCUS && FOCUS !== k.base_id && B.scenarios[FOCUS] ? FOCUS : (B.scenarios.PAR_DN200 ? 'PAR_DN200' : B.worst_id);
  const pick = [[k.base_id, '#15202B', 2.2], ...['PAR_UP200','PAR_DN200'].filter(s => B.scenarios[s]).map(s => [s, s === 'PAR_UP200' ? '#D9772B' : '#1F4E8C', 1.6])];
  if (FOCUS && B.scenarios[FOCUS] && !pick.some(p => p[0] === FOCUS)) pick.push([FOCUS, '#7A5AA6', 2.4]);
  if (!has) { ['ppBalChart','ppBuyChart'].forEach(id => ppEl(id).innerHTML = '<div class="note">This run predates purchase-policy results. Run again to see them.</div>');
    ['ppTiles','ppBalLegend','ppBuyLegend','ppBuyTiles','ppInc'].forEach(id => ppEl(id).innerHTML = ''); ppEl('ppChecks').innerHTML = ''; return; }
  const n = Math.min(36, base.monthly.length), tg = (P.targets || []);
  // balance vs target
  const all = ids.flatMap(s => B.scenarios[s].monthly.slice(0,n).map(r => r.end_upb)).concat(tg.filter(t => t.month <= n).map(t => t.upb), [k.upb]);
  ppChart('ppBalChart', {n, lo: Math.min(...all), hi: Math.max(...all), label: 'Securities balance by month against the target path', draw: (X, Y) => {
    let g = ids.filter(s => !pick.some(p => p[0] === s)).map(s => ppLine([[0,k.upb], ...B.scenarios[s].monthly.slice(0,n).map(r => [r.month, r.end_upb])], X, Y, '#E3E7EC', 1)).join('');
    if (P.mode === 'target_balance') g += ppLine([[0,k.upb], ...base.monthly.slice(0,n).map(r => [r.month, r.target_path])], X, Y, '#5B6572', 1.2, '3 3');
    g += pick.slice().reverse().map(([s,c,w]) => ppLine([[0,k.upb], ...B.scenarios[s].monthly.slice(0,n).map(r => [r.month, r.end_upb])], X, Y, c, w)).join('');
    tg.filter(t => t.month <= n).forEach(t => { const x = X(t.month), y = Y(t.upb);
      g += `<path d="M${x},${y-6}L${x+6},${y}L${x},${y+6}L${x-6},${y}Z" fill="#FFFFFF" stroke="#15202B" stroke-width="1.5"/><text x="${x}" y="${y-10}" text-anchor="middle" style="fill:#15202B;font-weight:600">${ppBN(t.upb,0)}</text>`; });
    return g; }});
  ppEl('ppBalLegend').innerHTML = pick.map(([s,c]) => `<span><i class="lsw" style="border-color:${c}"></i>${nm(s)}</span>`).join('')
    + `<span><i class="lsw" style="border-color:#E3E7EC"></i>Other scenarios</span>` + (P.mode === 'target_balance' ? `<span><i class="lsw d" style="border-color:#5B6572"></i>Paced target path</span>` : '');
  const S = P.summary, chk = P.checks || [], y1 = ids.map(s => S[s].purchases_y1), pk = ids.reduce((a,s) => S[s].peak_purchases > S[a].peak_purchases ? s : a, ids[0]);
  const ok = c => chk.filter(r => r.check === c), tiles = [];
  tg.slice(0,2).forEach(t => { const rows = ok('Balance on target dates'), good = rows.filter(r => r.status === 'OK').length;
    const r = base.monthly[t.month - 1]; tiles.push([`Balance ${t.date}`, r ? ppBN(r.end_upb) : 'after horizon', `target ${ppBN(t.upb)} · ${good} of ${rows.length} scenarios land on it`]); });
  if (!tg.length) tiles.push(['Balance end of year 1', ppBN(S[k.base_id].end_upb_y1), `${ppBN(Math.min(...ids.map(s => S[s].end_upb_y1)))} to ${ppBN(Math.max(...ids.map(s => S[s].end_upb_y1)))} across scenarios`]);
  tiles.push(['Year 1 gross purchases', ppBN(S[k.base_id].purchases_y1), `${ppBN(Math.min(...y1))} to ${ppBN(Math.max(...y1))} across scenarios`]);
  tiles.push(['Peak monthly purchases', ppBN(S[pk].peak_purchases), `+${S[pk].peak_month}m, ${nm(pk)} · no limit set`]);
  tiles.push(['Year 1 funding at SOFR', ppBN(S[k.base_id].funding_y1, 2), 'base · placeholder, below NII']);
  ppEl('ppTiles').innerHTML = tiles.map(([l,v,s]) => `<div class="ptile"><span class="l">${l}</span><span class="v">${v}</span><span class="s">${s}</span></div>`).join('');
  ppEl('ppBalSub').textContent = `Month-end securities UPB, first ${n} months · ${ids.length} scenarios · ` + (R.run.purchase_policy ? R.run.purchase_policy.describe : 'balance-sheet rule ' + ((B.run.settings||{}).balance_sheet || ''));
  // checks, one row per check: how many scenarios pass and the worst one
  const groups = [...new Set(chk.map(r => r.check))], cls = {OK:'ok', WATCH:'watch', FAIL:'fail', INFO:'', 'NOT SET':'nr'};
  ppEl('ppChecks').innerHTML = groups.map(c => { const rows = chk.filter(r => r.check === c), w = rows[0], st = w.status;
    const cnt = st === 'NOT SET' ? '—' : st === 'INFO' ? `${rows.length}` : `${rows.filter(r => r.status === 'OK').length} of ${rows.length} OK`;
    const f = FOCUS && rows.find(r => r.scenario_id === FOCUS);
    const val = r => r.value == null ? '—' : r.check === 'Balance on target dates' ? (Math.abs(r.value) < 5e5 ? 'on target' : ppMN(r.value) + 'm gap') : r.check === 'Target below runoff-only balance' ? (r.value ? ppBN(r.value,2) + ' above' : 'none') : ppBN(r.value);
    return `<tr${st==='NOT SET'?' class="na"':''}><td>${c}</td><td>${cnt}</td><td style="text-align:left">${w.scenario_id ? short(w.scenario) : '—'}${w.date ? `<div style="font-size:10px;color:#5B6572">${w.date}</div>` : ''}${f && f !== w ? `<div style="font-size:10px;color:#7A5AA6">following: ${val(f)}</div>` : ''}</td><td>${val(w)}</td><td class="${cls[st]}">● ${st === 'INFO' ? 'info' : st.toLowerCase() === 'not set' ? 'not set' : st}</td></tr>`; }).join('');
  // income with purchases, base vs the followed scenario (default −200 bp)
  const yr = PP.incH, span = yr === 'y1' ? 1 : 3;
  ppSeg('ppIncSeg', [['y1','Year 1'],['c3','3-year total']], yr, h => { PP.incH = h; polRender(R.views[CUR_VIEW]); });
  const sum = (s, f) => B.scenarios[s].by_year.filter(r => r.year <= span).reduce((a,r) => a + (f(r) || 0), 0);
  const lines = [['Coupon on today\'s book', r => r.coupon_income], ['Coupon on new purchases', r => r.reinvest_coupon], ['Interest on cash held', r => r.cash_income],
    ['Amortization (−) / accretion (+)', r => -r.premium_amort], ['NII (headline)', r => r.nii, 1], ['Funding of purchases <span class="natag ph">SOFR placeholder</span>', r => r.funding_sofr], ['NII after funding', r => r.nii_after_funding, 1]];
  ppEl('ppIncB').textContent = nm(k.base_id); ppEl('ppIncS').textContent = nm(cmp);
  ppEl('ppInc').innerHTML = lines.map(([l,f,t]) => { const a = sum(k.base_id, f), b = sum(cmp, f);
    return `<tr${t?' class="base"':''}><td>${l}</td><td>${ppMN(a)}</td><td>${ppMN(b)}</td><td>${(b-a)>0?'+':''}${ppMN(b-a)}</td></tr>`; }).join('');
  ppEl('ppIncTitle').textContent = `Income with purchases — base vs ${nm(cmp)}`;
  ppEl('ppIncSub').textContent = `$m · ${B.run.view_label || ''} · ${yr === 'y1' ? 'first 12 months' : 'first 36 months'} · follows the scenario you pick`;
  // gross purchases by month
  const mx = Math.max(1, ...pick.flatMap(([s]) => B.scenarios[s].monthly.slice(0,n).map(r => r.purchases_face || 0)));
  ppChart('ppBuyChart', {n, lo: 0, hi: mx, h: 200, label: 'Gross purchases by month', draw: (X, Y) => {
    const bw = Math.max(2, (X(1) - X(0)) - 3);
    let g = base.monthly.slice(0,n).map(r => `<rect x="${(X(r.month) - bw/2).toFixed(1)}" y="${Y(r.purchases_face||0).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, Y(0) - Y(r.purchases_face||0)).toFixed(1)}" fill="#0B3A6E" fill-opacity=".85"><title>+${r.month}m base: ${ppBN(r.purchases_face,2)}</title></rect>`).join('');
    pick.filter(([s]) => s !== k.base_id).forEach(([s,c]) => B.scenarios[s].monthly.slice(0,n).forEach(r => { g += `<circle cx="${X(r.month).toFixed(1)}" cy="${Y(r.purchases_face||0).toFixed(1)}" r="2.6" fill="${c}"><title>+${r.month}m ${nm(s)}: ${ppBN(r.purchases_face,2)}</title></circle>`; }));
    return g; }});
  ppEl('ppBuyLegend').innerHTML = `<span><i style="width:10px;height:8px;background:#0B3A6E;display:inline-block"></i>${nm(k.base_id)}</span>` + pick.filter(([s]) => s !== k.base_id).map(([s,c]) => `<span><i style="width:7px;height:7px;border-radius:50%;background:${c};display:inline-block"></i>${nm(s)}</span>`).join('');
  const c12 = s => { const r = B.scenarios[s].monthly.slice(0,12).reverse().find(x => x.purchase_coupon != null); return r ? ppN(r.purchase_coupon,2) : '—'; };
  ppEl('ppBuyTiles').innerHTML = [['Y1 gross purchases', `${ppBN(S[k.base_id].purchases_y1)} / ${ppBN(S[cmp].purchases_y1)}`, `base / ${nm(cmp)}`],
    ['Avg coupon bought, month 12', `${c12(k.base_id)} / ${c12(cmp)}`, 'follows each scenario\'s mortgage rate'],
    ['Y1 cost of purchases', `${ppBN(S[k.base_id].purchases_cost_y1)} / ${ppBN(S[cmp].purchases_cost_y1)}`, 'dollars paid, base / ' + nm(cmp)]]
    .map(([l,v,s]) => `<div class="ptile"><span class="l">${l}</span><span class="v" style="font-size:14px">${v}</span><span class="s">${s}</span></div>`).join('');
  ppEl('ppBuyTitle').textContent = `Gross purchases by month — base vs ${nm(cmp)}`;
  ppEl('ppBuySub').textContent = `Face bought each month, first ${n} months · bars: base · dots: other highlighted scenarios`;
}
CSVGEN.ppBalCard = () => { const B = R.views[CUR_VIEW], out = [['scenario_id','scenario','month','end_upb','target_path','purchases_face','shortfall']];
  Object.entries(B.scenarios).forEach(([id,s]) => s.monthly.forEach(r => out.push([id, s.name, r.month, r.end_upb, r.target_path, r.purchases_face, r.shortfall]))); return out; };
CSVGEN.ppBuyCard = () => { const B = R.views[CUR_VIEW], out = [['scenario_id','scenario','month','purchases_face','purchases_cost','purchase_coupon','purchase_yield','cash_income','funding_sofr']];
  Object.entries(B.scenarios).forEach(([id,s]) => s.monthly.forEach(r => out.push([id, s.name, r.month, r.purchases_face, r.purchases_cost, r.purchase_coupon, r.purchase_yield, r.cash_income, r.funding_sofr]))); return out; };
const PP_READY = ppInit().catch(e => console.error('purchase policy card:', e));

// ---------------------------------------------------------------- saved runs in the run line: jump between kept results
// a short name for a policy: what it targets, then only the inputs that differ from the defaults
function rlPolicy(p){ if (!p) return 'No purchase policy (nii.yaml rules)';
  const S = ppFromPolicy(p), out = [];
  if (S.mode === 'target_balance') out.push('Target ' + (S.targets.map(t => `${ppBN(t.v*1e9, 0)} by ${t.d}`).join(', then ') || '(none)'));
  else if (S.mode === 'purchase_dollars') out.push(`Purchase schedule ${ppBN(S.sched.reduce((a, r) => a + (+r.v || 0), 0)*1e9)}`);
  else out.push((PP_MODES.find(m => m[0] === S.mode) || [0, S.mode])[1]);
  if (S.mode === 'target_balance' && S.pacing !== 'linear') out.push(((PP_PACING.find(x => x[0] === S.pacing) || [0, S.pacing])[1]).toLowerCase() + ' pacing');
  const mix = PP_PRODUCTS.filter(([k]) => +S.mix[k] > 0).map(([k]) => `${k} ${ppN(+S.mix[k], 0)}%`).join(' / ');
  if (S.mode !== 'runoff' && mix !== '30Y 85% / 20Y 5% / 15Y 10%') out.push(mix);
  if (S.mode !== 'runoff' && S.rule !== 'production') out.push({stack: 'coupon stack', calibrated_stack: 'calibrated stack'}[S.rule] || S.rule);
  if (S.px === 'grid') out.push('TBA price grid');
  return out.join(', '); }
async function rlInit(){ if (typeof document.addEventListener !== 'function' || typeof fetch !== 'function') return;   // static pages, the smoke test
  const m = location.pathname.match(/\/runs\/([^/]+)\/[^/]*$/), base = m ? '../../' : '';    // a kept run's pages sit two levels down
  let runs = [];
  try { const r = await fetch(base + 'api/runs', {cache: 'no-store'}); if (!r.ok) return; runs = ((await r.json()).runs || []).filter(x => x.has_results); }
  catch (e) { return; }
  if (!runs.length) return;
  const here = R.run.run_id, sel = ppEl('rlSaved');
  const label = x => [x.when, rlPolicy(x.policy),
    `${x.n_scenarios} scenario${x.n_scenarios === 1 ? '' : 's'}`, x.mc ? 'Monte Carlo' : null, x.attribution ? 'attribution' : null,
    x.current ? 'live page' : null].filter(Boolean).join(' · ');
  sel.innerHTML = (runs.some(x => x.run_id === here) ? '' : `<option value="" selected>This page: run ${ppEsc(here)}</option>`)
    + runs.map(x => `<option value="${ppEsc(x.run_id)}"${x.run_id === here ? ' selected' : ''}>${ppEsc(label(x))}</option>`).join('');
  sel.onchange = () => { const x = runs.find(r => r.run_id === sel.value); if (x) location.href = base + (x.current ? 'index.html' : x.url); };
  if (m) ppEl('rlTag').innerHTML = 'Saved run, read-only · <a href="../../index.html">back to the live page</a>';
  ppEl('rlPick').hidden = false; }
rlInit().catch(e => console.error('saved runs:', e));
