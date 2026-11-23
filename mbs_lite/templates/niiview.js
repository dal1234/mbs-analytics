// Net interest income view: the income statement of the base (or the scenario you follow), its monthly income and
// funding cost, the risk of the three lines side by side, sensitivity to the funding spread and every scenario's split.
// Everything here is recomputed in the browser from spread-free parts (nii.js), so the spread input is instant.

// totals of a scenario's monthly series over months [a, b)
function niiPart(m, a, b, sp = FSP){
  let cp = 0, re = 0, c0 = 0, fb = 0;
  for (let i = a; i < b; i++) { cp += m.interest[i]; re += m.reinv[i]; c0 += m.fund_cost0[i]; fb += m.fund_bal[i]; }
  const spr = fb * sp / 120000, by = fb / 12;
  return {cp, re, gross: cp + re, c0, spr, fund: c0 + spr, nii: cp + re - c0 - spr, avg: fb / Math.max(1, b - a), by, idx: fb ? 1200 * c0 / fb : 0}; }

function renderNII(){
  if (!FON || !RSD || !FANN) { $('view-nii').innerHTML = '<div class="card">No funding in this run\'s data: set <code>asset_funding</code> in config/model.yaml and rerun run_model.py.</div>'; return; }
  const id = followId(), isB = id === RBASE, M = RSD.monthly[id], B = RSD.monthly[RBASE], Yn = RSD.years, n = RSD.months, w = mwin();
  const pct = (x, by, d = 2) => by ? (x < 0 ? MINUS : '') + fp(Math.abs(100 * x / by), d) : '—';

  // ---- follow line
  $('niiLine').innerHTML = `<b>Net interest income</b> = gross interest income on the MBS and reinvested cash − the cost of funding all of it at <b>${fsLabel()}</b>, reset monthly. Change the spread in the bar above: every figure on every view updates at once, without a rerun. `
    + (isB ? 'Showing the <b>base</b> (the baseline rate path): pick a scenario in the table below or in the bar above to follow it.'
      : `Following <b>${esc(sname(id))}</b>. <button type="button" class="dl" onclick="setFocus(null)">Back to base</button>`);

  // ---- income statement by year
  const cols = [...Array(Yn).keys()].map(y => { const a = 12 * y, b = Math.min(n, a + 12); return {lab: 'Y' + (y + 1), hz: yrs().includes(y), p: niiPart(M, a, b), b: niiPart(B, a, b)}; });
  cols.push({lab: hshort(), tot: true, p: niiPart(M, w[0], w[1]), b: niiPart(B, w[0], w[1])});
  const L = [['Average funded assets', p => fv(p.avg, 0), 'MBS UPB + reinvested cash, average of the start-of-month balances'],
    ['Coupon income', p => fv(p.cp, 1)], ['Reinvestment income', p => fv(p.re, 1)],
    ['Gross interest income', p => fv(p.gross, 1), '', 'tot'], ['Yield', p => pct(p.gross, p.by), '', 'sub1'],
    [`Funding at ${SERIES_NAME[AF.index]}`, p => fv(p.c0, 1)], [`${SERIES_NAME[AF.index]} (average)`, p => fp(p.idx, 2), '', 'sub1'],
    [`Funding spread (${num(FSP, FSP % 1 ? 1 : 0)} bp)`, p => fv(p.spr, 1)],
    ['Funding cost', p => fv(p.fund, 1), '', 'tot'], ['Cost of funds', p => pct(p.fund, p.by), '', 'sub1'],
    ['Net interest income', p => fv(p.nii, 1), '', 'tot nii'], ['NIM', p => pct(p.nii, p.by), 'NII / average funded assets, annualised', 'sub1'],
    ...(isB ? [] : [['Δ NII vs base', (p, b) => dheat(p.nii - b.nii, Math.max(...cols.map(c => Math.abs(c.p.nii - c.b.nii)))), '', 'tot'],
                    ['Δ gross income · Δ funding cost', (p, b) => `${fd(p.gross - b.gross, 0)} · ${fd(p.fund - b.fund, 0)}`, '', 'sub1']])];
  $('isTitle').firstChild.textContent = `Income statement — ${isB ? 'base' : sname(id)}`;
  $('isSub').textContent = `$m · funded at ${fsLabel()} · yield, cost and NIM annualised on the average funded assets · the ${hlab()} horizon is shaded and totalled in the last column · no overlays`;
  $('isHead').innerHTML = `<tr><th></th>${cols.map(c => `<th${c.hz || c.tot ? ' class="hz"' : ''}>${c.lab}</th>`).join('')}</tr>`;
  $('isBody').innerHTML = L.map(([l, f, t, cls = '']) => `<tr class="${cls}"><td${t ? ` title="${esc(t)}"` : ''}>${l}</td>${cols.map(c => `<td${c.hz || c.tot ? ' class="hz"' : ''}>${f(c.p, c.b)}</td>`).join('')}</tr>`).join('');
  { const y1 = cols[0].b, rest = niiPart(B, 12, n), cp = K.coupon;
    $('isNote').innerHTML = `On the base (the ${esc(RM.record.baseline.type)} baseline), ${SERIES_NAME[AF.index]} averages ${fp(y1.idx, 2)} in year 1 and ${fp(rest.idx, 2)} in years 2–${Yn}, against a ${fp(cp, 2)} book coupon: `
      + (rest.idx > y1.idx + 0.25 ? `the forward curve prices higher short rates, so most of the carry is earned in year 1 (forward rates include a term premium: whitepaper A1).` : `the carry is roughly stable over the horizon.`)
      + ` The NII of the scenario you follow is in <code>outputs/scenario_monthly.csv</code> at the configured ${num(AF.spread_bp, 0)} bp.`; }

  // ---- monthly P&L chart
  $('pnlTitle').firstChild.textContent = `Monthly income, funding cost and NII — ${isB ? 'base' : sname(id)}`;
  $('pnlSub').textContent = `$m per month · funded at ${fsLabel()} · ${hlab()} window shaded · ${isB ? 'follow a scenario to compare it with the base' : 'base NII dashed'} · hover a month for the numbers`;
  $('pnlChart').innerHTML = pnlSvg(id); $('pnlLegend').innerHTML = pnlLegend(isB);

  // ---- risk of the three lines
  const bp = baseParts(), S = {gross: stats('gross'), fund: stats('fund'), nii: stats('nii')};
  $('nrTitle').firstChild.textContent = `Risk — gross income, funding cost and NII, ${hlab()}`;
  $('nrSub').textContent = `$m · ${K.mc_paths.toLocaleString('en-US')} official paths · adverse = P5 of income and NII, P95 of funding cost · funded at ${fsLabel()}`;
  $('nrBody').innerHTML = [['gross', 'Gross interest income'], ['fund', 'Funding cost'], ['nii', 'Net interest income']].map(([m, l]) => {
    const x = S[m], c = x.conf['95'], sg = v => m === 'fund' ? fd(v, 0) : fd(-v, 0);
    return `<tr class="click${m === 'nii' ? ' base' : ''}${m === MET ? ' on' : ''}" onclick="setMet('${m}');setView('ear')" title="Open the ${esc(MEAS[m][1])} distribution on the Earnings at risk view"><td>${l}</td><td>${fv(x.baseline, 0)}</td><td>${fv(x.mean, 0)}</td><td>${fv(c.income, 0)} <span class="muted">P${m === 'fund' ? 95 : 5}</span></td>`
      + `<td><b>${sg(c.shortfall)}</b></td><td>${bpa(c.shortfall, bp)}</td><td>${sg(x.conf['99'].shortfall)}</td><td>${sg(x.es['95'].shortfall)}</td></tr>`; }).join('');
  { const gD = hdel('PAR_DN100', true, 'gross'), gU = hdel('PAR_UP100', true, 'gross'), nD = hdel('PAR_DN100', true, 'nii'), nU = hdel('PAR_UP100', true, 'nii');
    const sum = S.gross.conf['95'].shortfall + S.fund.conf['95'].shortfall, nr = S.nii.conf['95'].shortfall;
    $('nrNote').innerHTML = `Gross income is hurt by <b>falling</b> rates (faster prepayments, a lower reinvestment rate: −100 bp ${fd(gD, 0)}m, +100 bp ${fd(gU, 0)}m); `
      + `floating-rate funding is hurt by <b>rising</b> rates. Net, NII ${nU < nD ? `loses when rates rise (+100 bp ${fd(nU, 0)}m, −100 bp ${fd(nD, 0)}m): the fixed-rate MBS are funded at a floating rate` : `loses when rates fall (−100 bp ${fd(nD, 0)}m, +100 bp ${fd(nU, 0)}m)`}. `
      + `The two risks sit in opposite tails, so NII at risk (${fv(nr, 0)}m) is ${nr < sum ? 'less than' : 'about'} the sum of the two separately (${fv(sum, 0)}m). Click a row to see its distribution.`; }

  // ---- funding spread sensitivity
  const [lo, hi] = AF.input_range_bp, sps = [...new Set([0, 10, 25, 50, 75, 100, AF.spread_bp, FSP].filter(v => v >= lo && v <= hi))].sort((a, b) => a - b);
  const be = bp.balYears ? Math.round(1e4 * (bp.gross - bp.fund0) / bp.balYears) : null;
  $('spSub').textContent = `$m · ${hlab()} · baseline and the Monte Carlo at each spread · click a row to use it`;
  $('spBody').innerHTML = sps.map(sp => { const b = baseParts(MS, HZ, sp), x = stats('nii', MS, HZ, sp).conf['95'];
    return `<tr class="click${sp === FSP ? ' on' : ''}${sp === AF.spread_bp ? ' base' : ''}" onclick="setSpread(${sp})" title="${sp === AF.spread_bp ? 'The configured default (asset_funding.spread_bp)' : 'Use this spread everywhere'}"><td>${esc(fsLabel(sp))}</td><td>${fv(b.fund, 0)}</td><td><b>${fv(b.nii, 0)}</b></td><td>${pct(b.nii, b.balYears)}</td><td>${fv(x.income, 0)}</td><td>${fd(-x.shortfall, 0)}</td></tr>`; }).join('');
  { const xs = sps.map(sp => stats('nii', MS, HZ, sp).conf['95'].shortfall);
    $('spNote').innerHTML = `Each 10 bp of spread lowers baseline NII by ${fv(bp.balYears * 10 / 1e4, 0)}m over this horizon (average funded assets × 0.10% a year); break-even: <b>${be == null ? '—' : esc(fsLabel(be))}</b>. `
      + `NII at risk ${Math.round(Math.max(...xs) / 1e6) === Math.round(Math.min(...xs) / 1e6) ? `does not move with the spread (${fv(xs[0], 0)}m at every spread, to the nearest $1m)` : `hardly moves with the spread (${fv(Math.min(...xs), 0)}–${fv(Math.max(...xs), 0)}m here)`}: the spread shifts every path by almost the same amount, because funded assets vary little between paths.`; }

  // ---- by scenario
  const secs = gridSections(), base = {g: hinc(RBASE, true, 'gross'), f: hinc(RBASE, true, 'fund')};
  const mx = Math.max(1, ...RSD.catalog.map(c => Math.abs(hdel(c.id, true, 'nii'))));
  $('nsTitle').firstChild.textContent = `By scenario — gross income, funding cost and NII, ${hlab()}`;
  $('nsSub').textContent = `$m · funded at ${fsLabel()} · no overlays · Δ against the base · NII in MC: the share of Monte Carlo paths with lower NII over the same horizon · click a row to follow it`;
  $('nsBody').innerHTML = secs.map(sc => `<tr class="sec"><td colspan="9">${sc.label}</td></tr>` + sc.rows.map(s => {
    const g = hinc(s, true, 'gross'), f = hinc(s, true, 'fund'), b = s === RBASE, by = hsum(FANN[s].by);
    return `<tr class="click${b ? ' base' : ''}${s === FOCUS ? ' on' : ''}" onclick="setFocus('${s}')" title="${esc(RSC[s].desc)}"><td>${esc(sname(s))}</td><td>${fv(g, 0)}</td><td>${fv(f, 0)}</td><td><b>${fv(g - f, 0)}</b></td><td>${pct(g - f, by)}</td>`
      + `<td>${b ? '—' : dheat(g - base.g, mx)}</td><td>${b ? '—' : dheat(f - base.f, mx, base.f - f)}</td><td>${b ? '—' : dheat(g - f - base.g + base.f, mx)}</td><td>${pctl(mcp(s, 'nii'))}</td></tr>`; }).join('')).join(''); }
