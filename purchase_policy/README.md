# Purchase policy UI (standalone)

This folder is the balance-sheet purchase-policy UI from the MBS income app (NII engine with new purchases), copied so it renders exactly as it does in the app. It uses the app's own styles and code. Open `index.html` in a browser; no server or build step is needed.

It is the UI described in section 12 of the implementation guide for adding new MBS purchases to a runoff NII model.

## What you see

- **Balance sheet — purchase policy card.** Press **Show inputs** to open it.
  - *How much to hold:* purchase mode, target balances by date or a purchase schedule, and pacing.
  - *What to buy:* UMBS 30/20/15 mix, coupon rule, and purchase price (model or TBA price grid).
  - *Not run yet:* the placeholders.
  - A run bar, and *Start from a saved run*.
- **Result cards** from a saved run of 24 rate scenarios:
  - securities balance vs target;
  - policy checks;
  - income with purchases (funding below NII);
  - gross purchases by month.
- **Header controls:** GAAP / market view toggle and the *Following* scenario picker, as in the app. Each result card has a CSV download and collapse buttons.

## What is real and what is a stand-in

| Piece | In the app | Here |
|---|---|---|
| Layout, styles, form behaviour, result cards | `nii/report/page.py` + `nii/report/policy_ui.py` | Same code: `css/app.css`, `css/policy_ui.css`, `js/policy_ui.js` |
| Input checks (`api/validate`) | Python server | Ported to the browser (`js/host.js`) with the same rules and messages. It doesn't check that a schedule or grid file exists. |
| Run (`api/run`) | Re-runs the engine for every scenario and reloads the page | Shows the JSON request the server would receive. The result cards stay on the sample run. |
| Saved runs (`api/runs`) | Every app run, with its results | The sample run's results, plus the inputs of other app runs (*Load inputs* works) |

## Files

| File | Contents |
|---|---|
| `index.html` | Page shell: header, sticky bar, run line, the policy card, the result cards |
| `css/app.css` | The app's page styles (cards, tables, buttons, header), plus a few rules for this shorter page |
| `css/policy_ui.css` | Purchase-policy styles, verbatim |
| `js/policy_ui.js` | Purchase-policy UI code, verbatim: form ↔ policy mapping, validation display, run and job polling, saved runs, result-card rendering (`polRender`) |
| `js/host.js` | What the UI needs from the app page (`R`, `CUR_VIEW`, `FOCUS`, `CSVGEN`, `toast`, `short`), and the in-browser stand-in for the API |
| `js/host_after.js` | Render on view or scenario change, the follow list, card CSV and collapse buttons, tooltips |
| `js/sample_bundle.js` | The saved run's results, trimmed to the fields the UI reads (36 months, 3 years, both income views) |

The scripts must load in this order: `sample_bundle.js`, `host.js`, `policy_ui.js`, `host_after.js`. If the CSS was the problem when you pasted the code from the guide, note that the UI only looks right with `css/app.css`, because the card, table, button and tag styles come from the app page, not from `policy_ui.css`.

## Connecting a real backend

1. Serve this folder and these endpoints from the same origin (paths are relative to the page):

   | Call | Request | Response |
   |---|---|---|
   | `GET api/policy` | — | `{policy, source, as_of, horizon_months, scenarios, job}` |
   | `POST api/validate` | `{policy}` | `{ok, problems: [{field, message}]}` |
   | `POST api/run` | `{policy, scenarios: "deterministic"\|"three"\|"base", attribution, pacing, mc}` | `202 {job}`, `400 {problems}`, `409 {error}` |
   | `GET api/job` | — | `{id, state: running\|queued\|done\|error\|idle, step, expected, elapsed, run_id, error, problems}` |
   | `GET api/runs` | — | `{runs: [{run_id, when, describe, policy, policy_file, has_results, n_scenarios, mc, attribution, pacing, current, url}]}` |

   `field` in a problem routes the message to its input. The values are `target_balance_path`, `purchase_schedule`, `purchase_schedule_unit`, `purchase_schedule_file`, `pacing_profile`, `custom_weights`, `product_mix`, `coupon_selection_rule` and `tba_price_grid`; anything else shows under the card.
2. Add `<script>window.PP_API_LIVE = true</script>` before `js/host.js`. This turns off the stand-in, so the page calls your server.
3. Replace `js/sample_bundle.js` with your run's results in the same shape:

   ```
   window.BUNDLE = {
     run: {run_id, as_of, horizon_months, purchase_policy: {inputs, describe, file} | null, settings},
     primary: "gaap", view_labels: {gaap: "...", market: "..."},
     views: {<view>: {
       kpi: {upb, base_id}, worst_id, run: {view_label, settings}, mc: null,
       policy: {mode, targets: [{month, date, upb}], summary: {<scenario>: {purchases_y1, purchases_cost_y1, peak_month,
                peak_purchases, funding_y1, end_upb_y1}}, checks: [{check, scenario_id, scenario, month, date, value, unit, status}]},
       scenarios: {<id>: {name, type, monthly: [{month, end_upb, target_path, purchases_face, purchases_cost, purchase_coupon,
                  purchase_yield, shortfall, cash_income, funding_sofr}], by_year: [{year, coupon_income, reinvest_coupon,
                  cash_income, premium_amort, nii, funding_sofr, nii_after_funding}]}}}}}
   ```

   When a run finishes, the UI reloads the page, so the page must be served with the new run's results.
4. The highlighted scenarios are `PAR_UP200` and `PAR_DN200` (in `js/policy_ui.js`, `polRender`). Change them to your scenario ids.

## Rebuilding

These files are generated from the app's code. Don't edit them here. In the app's repository:

```bash
python tools/build_policy_ui_standalone.py output_nii/app/runs/<run id> <this folder>
```

The sample run is `app-20261120T124350Z`: target $150bn by 2026-12-31, linear pacing, 30Y 85% / 20Y 5% / 15Y 10%, calibrated production stack, 24 deterministic scenarios, as of 2026-09-30. The book is a modelled stand-in built from public Fannie Mae pool data, not actual holdings.
