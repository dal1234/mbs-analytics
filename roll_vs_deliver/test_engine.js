// Run: node roll_vs_deliver/test_engine.js  (checks the app's engine against the worksheet; Node 18+ only)
// Engine vs the worksheet (roll_vs_delivery_illustration.xlsx in this folder), using the worksheet's example inputs
const fs = require('fs');
const html = fs.readFileSync(process.argv[2] || require('path').join(__dirname, 'index.html'), 'utf8');
const src = html.match(/<script id="engine">([\s\S]*?)<\/script>/)[1];
const E = (new Function(src + '\nreturn ENGINE;'))();
let bad = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) bad++; };
const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const p = {coupon: 5.5, price: 100.5, drop: 3.25, cprMkt: 8, cprDel: 8, sched: 0.10, face: 100};
const m = {sofr: 4.30, spread: -5, delay: 1, threshold: 0, lr: 0, fade: 6, horizon: 12, pxMove: 0, sofrPathArr: []};
const M = E.month(p, m);
// sheet 1 (values from the workbook's formulas)
near(M.back, 100.3984375, 1e-9, 'B17 back price'); near(M.S.lm, 0.007917458245671121, 1e-12, 'B20 lambda market');
near(M.S.v, 0.9964294610977332, 1e-12, 'B22 v'); near(M.coupon, 0.4583333333333333, 1e-12, 'B25 coupon');
near(M.fin, -0.35593749999999996, 1e-12, 'B26 financing'); near(M.loss, -0.0039587291228355605, 1e-12, 'B27 loss');
near(M.wait, -0.004463456264196429, 1e-12, 'B28 waiting'); near(M.carry, 0.09397364794630136, 1e-12, 'B29 carry');
near(M.roll, 0.10075838314692402, 1e-12, 'B32 roll'); near(M.adv, 0.0067847352006226574, 1e-12, 'B37 advantage');
near(M.adv32, 0.21711152641992504, 1e-10, 'B38 32nds'); near(M.advBp, 8.101176358952427, 1e-8, 'B39 bp');
near(M.beSofr32, 2.896086377249372, 1e-9, 'B43 BE drop SOFR'); near(M.beOwn32, 3.031155783634696, 1e-9, 'B44 BE drop own');
near(M.fImp, 0.04168988236410698, 1e-12, 'B45 implied'); near(M.spec, 13.101176358930184, 1e-7, 'B46 specialness');
near(M.vsOwn, 8.101176358930179, 1e-7, 'B47 vs own'); near(M.beSpec, 4.9999999999777565, 1e-7, 'B48 BE specialness');
near(M.usd(M.adv), 6784.735200622643, 1e-5, 'C37 dollars');
near(M.parts.spec + M.parts.fund + M.parts.pool, M.adv, 1e-12, 'bridge parts add to the advantage');
// sheet 3 totals
const S = E.schedule(p, m), tot = k => S.rows.reduce((a, r) => a + r[k], 0);
const want = {coupon: 5266707, prin: 9097948, fin: -4090076, loss: -45490, wait: -51290, carry: 1079851, rollInc: 1069632};
for (const k in want) near(Math.round(tot(k)), want[k], 1, `12m total ${k}`);
near(Math.round(S.cum), -10218, 1, '12m cumulative advantage'); near(S.rows[0].d32, 3.25, 1e-9, 'month 1 drop rebuilt = quote');
near(S.rows[1].spec, 10.917646965775153, 1e-6, 'month 2 specialness on the fade'); near(S.rows[6].spec, 0, 1e-12, 'month 7 long run');
near(S.rows.reduce((a, r) => a + r.parts.spec + r.parts.fund + r.parts.pool, 0), S.cum, 1e-6, 'horizon parts add to the cumulative advantage');
// sheet 2 row drop 3.0
const G = E.sensDropCpr(p, m, [3.0], [4, 6, 8, 12, 20, 30])[0];
[-0.117, -0.074, -0.031, 0.059, 0.25, 0.515].forEach((v, j) => near(+G[j].adv32.toFixed(3), v, 0.0006, `sens adv drop 3.0 cpr col ${j}`));
[4.294, 4.278, 4.262, 4.228, 4.157, 4.058].forEach((v, j) => near(+(G[j].fImp * 100).toFixed(3), v, 0.0006, `sens implied drop 3.0 cpr col ${j}`));
// mockup grid: at the quote's own specialness and same pools, the advantage equals the month's advantage
const sb = E.sensSpecSpeed(p, m, [M.spec], [1])[0][0]; near(sb, M.advBp, 1e-6, 'spec x speed grid reproduces the advantage at the implied specialness');
// a SOFR path changes months 2+ only
const S2 = E.schedule(p, Object.assign({}, m, {sofrPathArr: [4.0]}));
near(S2.rows[0].adv, S.rows[0].adv, 1e-9, 'SOFR path leaves month 1 alone'); ok(Math.abs(S2.rows[1].sofr - 0.04) < 1e-12, 'SOFR path applies from month 2');

// ---------------------------------------------------------------- actual settlement dates (accrued interest, actual days, pay date)
const Dt = E.dates;
// quote fixture: 30Y 5.5 at 100.50, drop 3 1/4, settles Oct 13 -> Nov 12, paydown 0.00783, benchmark 4.30%
{ const S = E.setup(p, m); S.lm = S.ld = 0.00783;
  const per = {t1: '2026-10-13', t2: '2026-11-12', pay: '2026-11-25', n: 30, dd: 13};
  const K = E.conv(S, per), f = K.impl(3.25 / 32, S.lm);
  near(+(f * 100).toFixed(3), 3.996, 0.001, 'quote fixture: implied financing 3.996%');
  near(+((0.043 - f) * 1e4).toFixed(1), 30.4, 0.1, 'quote fixture: specialness 30.4 bp');
  near(+(K.D(0.043, S.lm) * 32).toFixed(2), 2.42, 0.005, 'quote fixture: break-even drop 2.42/32');
  near(K.a1, 0.18333333, 1e-6, 'accrued at the 13th: 5.5 x 12/360'); near(K.a2, 0.16805556, 1e-6, 'accrued at the 12th: 5.5 x 11/360');
  near(K.D(f, S.lm), 3.25 / 32, 1e-12, 'implied rate reproduces the quoted drop');
  // the same identity written the plan's way: (P1 + a1)(1 + f n/360) = (1 - l)(P2 + a2) + (c/12 x 100 + 100 l) / (1 + f d/360)
  const P2 = 100.5 - 3.25 / 32, lhs = (100.5 + K.a1) * (1 + f * 30 / 360), rhs = (1 - S.lm) * (P2 + K.a2) + (5.5 / 12 + 100 * S.lm) / (1 + f * 13 / 360);
  near(lhs, rhs, 1e-10, "the invoice-price equation holds at the implied rate"); }
// calendar: SIFMA rows, holidays, estimates, pay dates, decide-by
const CAL = {'2026-12': {src: 'SIFMA', A: {settle: '2026-12-10', notify: '2026-12-08'}}, '2027-01': {src: 'SIFMA', A: {settle: '2027-01-14', notify: '2027-01-12'}},
             '2027-02': {src: 'SIFMA', A: {settle: '2027-02-11', notify: '2027-02-09'}}};
ok(Dt.settle(CAL, 'A', '2027-01').settle === '2027-01-14' && Dt.settle(CAL, 'A', '2027-01').src === 'SIFMA', 'calendar lookup: Jan 2027 class A settles Jan 14');
ok(Dt.easter(2027) === '2027-03-28' && Dt.easter(2026) === '2026-04-05', 'Easter 2026 and 2027');
ok(!Dt.isBiz('2028-01-17') && Dt.nextBiz('2028-01-15') === '2028-01-18', 'MLK day 2028 skipped: Saturday Jan 15 -> Tuesday Jan 18');
ok(!Dt.isBiz('2027-12-24') && Dt.nextBiz('2027-12-25') === '2027-12-27', 'Christmas 2027 observed Friday Dec 24; Saturday 25th -> Monday 27th');
ok(!Dt.isBiz('2027-12-31'), 'New Year 2028 (a Saturday) observed Friday Dec 31, 2027');
const est = Dt.settle(CAL, 'A', '2028-01');
ok(est.src === 'estimate' && est.settle === '2028-01-14' && est.from === '2027-01', `estimate for Jan 2028 from Jan 2027's day: ${est.settle}`);
ok(Dt.settle(CAL, 'A', '2028-02').settle === '2028-02-11', 'estimate for Feb 2028: Friday Feb 11');
ok(Dt.settle({}, 'B', '2030-06').settle === '2030-06-17' , 'no history at all: class B fallback day 16 -> next business day (Jun 16, 2030 is a Sunday)');
ok(Dt.payDate('2027-04') === '2027-04-26', 'pay date: Sunday Apr 25, 2027 -> Monday Apr 26');
const ma = Object.assign({}, m, {dates: 'actual', asOf: '2026-12-10', cal: CAL, classOf: {'30Y': 'A'}, payDay: 25});
const pa = Object.assign({}, p, {product: '30Y', t1: null, t2: null});
const per0 = E.periods(pa, ma, 2);
ok(per0[0].t1 === '2027-01-14' && per0[0].t2 === '2027-02-11' && per0[0].notify === '2027-01-12', 'as of Dec 10 (past the Dec 8 notification) the front roll is Jan 14 -> Feb 11');
ok(per0[0].n === 28 && per0[0].pay === '2027-02-25' && per0[0].dd === 14, 'Jan 14 -> Feb 11 is 28 days; paid Feb 25, 14 days later');
ok(per0[1].t1 === '2027-02-11' && per0[1].src === 'estimate', 'second period starts at the first one\'s back settlement; March not in this test calendar, so estimated');
ok(E.periods(pa, Object.assign({}, ma, {asOf: '2026-12-08'}), 1)[0].t1 === '2026-12-10', 'on the notification day itself the December roll is still open');
const po = Object.assign({}, pa, {t1: '2027-01-13', t2: '2027-02-12'}), pe = E.periods(po, ma, 1)[0];
ok(pe.t1 === '2027-01-13' && pe.t2 === '2027-02-12' && pe.src === 'entered' && pe.n === 30, 'entered dates override the calendar');
// whole-month results are untouched by the calendar; actual-date month 1 still rebuilds the quoted drop
const Ma = E.month(pa, ma), Sa = E.schedule(pa, ma);
near(Sa.rows[0].d32, 3.25, 1e-9, 'actual dates: month 1 drop rebuilt = quote');
near(Ma.parts.spec + Ma.parts.fund + Ma.parts.pool, Ma.adv, 1e-12, 'actual dates: bridge parts add to the advantage');
near(Sa.rows.reduce((a, r) => a + r.parts.spec + r.parts.fund + r.parts.pool, 0), Sa.cum, 1e-6, 'actual dates: horizon parts add up');
near(E.sensSpecSpeed(pa, ma, [Ma.spec], [1])[0][0], Ma.advBp, 1e-6, 'actual dates: spec x speed grid reproduces the advantage');
near(E.sensDropCpr(pa, ma, [3.25], [8])[0][0].fImp, Ma.fImp, 1e-12, 'actual dates: drop x CPR grid reproduces the implied rate');
ok(Math.abs(Ma.spec - M.spec) > 5, `actual dates change the reading: ${Ma.spec.toFixed(1)} bp against ${M.spec.toFixed(1)} bp in whole months`);

// pay day per product (replaces the payment-delay input with actual dates)
{ const mg = Object.assign({}, ma, {payDays: {'30Y': 20}}), q = E.periods(pa, mg, 1)[0];
  ok(q.pay === '2027-02-22' && q.dd === 11 && q.payDay === 20, 'pay day 20: Saturday Feb 20 -> Monday Feb 22, 11 days after the back settlement');
  ok(Dt.payDate('2027-02', 31) === '2027-03-01', 'pay day 31 in February clamps to Feb 28 (a Sunday) -> Monday Mar 1');
  const Md = E.month(pa, Object.assign({}, ma, {delay: 3})), M0 = E.month(pa, ma);
  near(Md.adv, M0.adv, 1e-15, 'with actual dates the payment-delay input has no effect');
  ok(E.month(pa, mg).wait > M0.wait, 'an earlier pay day lowers the cost of waiting'); }
console.log(bad ? `${bad} FAILED` : 'all engine checks pass');
process.exit(bad ? 1 : 0);
