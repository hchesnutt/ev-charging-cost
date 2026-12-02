# EV Charging Cost — Encinitas

A small, dependency-free portal app that answers a practical question:

> If I plug an EV into a 120V or 240V household circuit, how fast does it charge,
> how many miles does that add, and what does it cost on SDG&E time-of-use rates?

The app compares four circuits (120V/15A, 120V/20A, 240V/15A, 240V/20A), three
charging periods (super off-peak, off-peak, peak), two SDG&E residential plans
(EV-TOU-5 and TOU-DR1), summer and winter rates, and a user-controlled daily
driving distance and plug-in window. It also compares the same daily miles with
an internal-combustion car at user-selected MPG and gasoline price.

![Desktop view](docs/desktop.png)

<p align="center">
  <img src="docs/mobile.png" alt="Mobile view" width="320">
</p>

## Run it

```bash
cd ev-charging-cost
npm test          # pure calculator + tariff tests
npm start         # http://localhost:8794
npm run build     # single-file offline preview at dist/ev-charging-cost.html
```

No build step and no runtime dependencies. Node 20+.

## Layout

```
ev-charging-cost/
  lib/
    calculator.js       pure charging math (no DOM, no tariff data)
    sdge-rates.js       SDG&E tariff data and lookup helpers
    calculator.test.js  node:test coverage for both modules
  public/
    index.html          app shell
    style.css           responsive dashboard styling
    app.js              DOM wiring, formatting, and state
  scripts/
    build-standalone.mjs  inlines the modules into one offline HTML file
  server.js             static file server + /healthz for OpenClaw Portals (default port 8794)
```

### Why the calculator is separate

`lib/calculator.js` takes only numbers and returns only numbers. It does not know
about SDG&E, the browser, formatting, or the DOM. That makes the formulas easy to
test and reuse:

- `circuitMetrics()` — continuous amps, wall kW, battery kW, miles/hour, cost/hour
- `chargeSession()` — energy and miles delivered in a session of known length
- `dailyRequirement()` — energy, time, monthly/yearly cost to replace a day's miles
- `iceCost()` — gallons and fuel cost for the same miles at a given MPG and gas price

`lib/sdge-rates.js` is the single place to update when SDG&E publishes a new
tariff. The UI asks it for a plan, season, period, and rate; it never hardcodes a
rate in a presentation file.

## Modeling assumptions

- **Continuous load:** EV charging is treated as a continuous load at 80% of the
  breaker (NEC 625.42 continuous-load rule; NEC 625.41 requires 125% sizing). A
  15A breaker therefore provides 12A; a 20A breaker provides 16A.
- **Wall power:** `voltage × continuous amps / 1000`.
- **Charging efficiency:** wall-to-battery losses are user-adjustable. Defaults
  are 85% for 120V and 92% for 240V, roughly typical for Level 1 and Level 2.
- **Vehicle efficiency:** default 3.7 mi per battery kWh, derived from the EPA
  combined 114 MPGe for a 2025 Hyundai Ioniq 5 RWD Long Range (≈3.38 mi/kWh at
  the wall) divided by the 92% Level 2 charging efficiency. EPA MPGe and
  kWh/100 mi already include charging losses, so the app converts to a
  battery-side figure instead of applying the 92% twice. AWD is lower (about
  3.1–3.2 battery-side, or 2.9–3.1 at the wall).
- **Cost:** utility-billed wall energy × the selected $/kWh rate. The model
  assumes the entire session falls inside the selected period. If the plug-in
  window is longer than a contiguous period window, the app warns that the
  overflow would actually be billed at another rate.
- **Gas comparison:** regular unleaded, fuel only, using the user's MPG and pump
  price. Sliders cover 10–50 mpg and $2–10/gal; defaults are 25 mpg and
  $5.50/gal (AAA San Diego metro regular averaged $5.4685 on 2026-11-30). The
  card compares both cost per day and cost per mile. It excludes maintenance,
  insurance, registration, depreciation, and any live gas-price feed.
- **Monthly / yearly:** monthly cost uses 30 days; yearly uses 365 days.
- **Encinitas supply:** Encinitas customers are default-enrolled in San Diego
  Community Power (SDCP) **Power100**, not SDG&E bundled generation. SDCP's
  all-in Power100 totals are within about 1% of the bundled rates used here:
  its lower generation rate is largely offset by PCIA and franchise fees.
  Check your bill for your exact provider and vintage.
- **Excluded:** the fixed Base Services Charge ($0.79343/day on both plans),
  taxes, demand charges (none on these residential plans), and the TOU-DR1
  baseline credit (10.702¢/kWh up to 130% of baseline). This is an EV charging
  estimate, not a whole-house bill.

## Tariff data

Rates are bundled (non-CCA) residential total electric rates effective
**August 1, 2026**, verified 2026-11-30 from SDG&E's published total-rates PDFs:

- [EV-TOU-5 total rates table](https://www.sdge.com/sites/default/files/regulatory/8-1-26%20Schedule%20EV-TOU-5%20Total%20Rates%20Table.pdf)
  - Summer: 80.205¢ peak / 49.627¢ off-peak / 13.090¢ super off-peak
  - Winter: 52.383¢ peak / 46.566¢ off-peak / 12.332¢ super off-peak
- [TOU-DR1 total rates table](https://www.sdge.com/sites/default/files/regulatory/8-1-26%20Schedule%20TOU-DR1%20Total%20Rates%20Table.pdf)
  - Summer: 69.135¢ / 46.421¢ / 37.433¢
  - Winter: 61.471¢ / 53.060¢ / 43.719¢

Both plans share the same clock in this tariff cycle:

- **Peak:** every day, 4–9 pm.
- **Off-peak:** weekdays 6–10 am, 2–4 pm, and 9 pm–midnight; weekends 2–4 pm and
  9 pm–midnight.
- **Super off-peak:** weekdays midnight–6 am and 10 am–2 pm; weekends
  midnight–2 pm.

## Updating rates

1. Edit only `lib/sdge-rates.js` (rates, effective date, plan note, source URL).
2. Run `npm test`.
3. Reload the app. The UI reads the new data automatically.

If a future plan has different period windows, add its own `periods` array
instead of reusing `TOU_PERIODS`; the UI already reads periods from the selected
plan.

## Portal notes

The server is designed for OpenClaw Portals: it listens on `PORT` and logs
`PUBLIC_URL` when supplied. `GET /healthz` returns `{"ok":true,...}`. Portal
routes and bearer tokens are ephemeral and die on Gateway restart; the workspace
files and app code survive.
