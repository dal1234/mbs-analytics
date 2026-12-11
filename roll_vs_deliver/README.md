# Roll or take delivery

A standalone decision tool for agency MBS TBA positions: roll the position another month (a dollar roll) or take delivery of the pools and fund them. It compares the two on carry, shows every step of the calculation, and runs the comparison over a horizon of up to 36 months.

## Use it

Open `index.html` in a browser. There is nothing to install and no server. Inputs are kept in the browser between visits, and can be exported to or imported from a JSON file.

- **Inputs:** SOFR, your debt spread to SOFR, a roll threshold, the specialness path, and one row per position: product, coupon, face, front-month price (decimals or 32nds such as `100-16+`), quoted drop in 32nds (`3+` = 3½), market prepayment speed, speed of the pools you would receive, and scheduled principal. Positions can be imported from a CSV (the page has a template).
- **Data feeds:** SOFR, a forward SOFR path, the roll quotes and the settlement calendar can each be pointed at a URL, using a JSON path for JSON responses or a CSV in the template's layout. The SOFR URL is pre-filled with the New York Fed's public endpoint as an example; check it before relying on it.

## What it shows

- **Decision table:** for each position, the roll period, the decide-by (48-hour notification) date, the implied financing rate, specialness, break-even drops, the roll advantage in 32nds, bp a year and dollars, the break-even specialness, and a roll or take-delivery signal.
- **Worked calculation:** every line for the selected position, with its value per 100 face, its dollars, the formula filled in with that position's numbers, and an explanation.
- **Over the horizon:** month by month carry for both strategies, a strategy comparison (carry, reported income, cash), the advantage split into specialness, funding spread and delivered-pool quality, break-even specialness for the horizon, balance sheet and cash flows.
- **Sensitivity:** advantage and implied financing across drop and prepayment speed, and advantage across specialness and delivered-pool speed.

## Conventions

- **Actual settlement dates (default):** invoice prices include accrued interest (30/360 from the 1st), financing runs actual/360 between the two settlement dates, and coupon and principal arrive on the product's pay day (UMBS: the 25th, or the next business day). This is the market's convention.
- **Whole months:** one month is a twelfth of a year, with no accrued interest and a payment delay in months. This mode reproduces `roll_vs_delivery_illustration.xlsx` exactly. It can misread specialness by 15 to 30 bp a year, because the days between settlements vary from 28 to 35.

## Settlement calendar

Dates for January 2026 to December 2027 are SIFMA's published *MBS Notification and Settlement Dates* (published January 29, 2026), embedded in the page. Later months are estimated: the same day of the month as the latest published year, moved to the next business day after US bond-market holidays. Import SIFMA's next calendar when it is published.

SIFMA's calendar does not say which securities settle in each class. The page assumes the usual convention, 30-year UMBS in Class A and 15- and 20-year UMBS in Class B; change it on the calendar card if your desk says otherwise.

## Files

| File | What it is |
|---|---|
| `index.html` | The app. Its calculations are in the script block with id `engine`, as pure functions. |
| `test_engine.js` | Checks the engine against the workbook and the date conventions: `node roll_vs_deliver/test_engine.js` (Node 18 or later). |
| `roll_vs_delivery_illustration.xlsx` | A simple worked example of the calculation with live formulas: one month, a sensitivity table, and twelve months. |

## Simplifications

- Price changes are left out of the carry comparison, because a rolled TBA and a delivered pool of the same coupon move together. The reported-income view shows the price change on the rolled position only.
- Delivered positions are funded entirely with debt at SOFR plus your spread. Equity and capital charges are not included.
- Specialness beyond the quoted month is an assumption (the fade path), the same in every scenario; it is not forecast.
- No fails, partial deliveries or coupon swaps, and one quote per position.
- Example values are illustrative, not market quotes.
