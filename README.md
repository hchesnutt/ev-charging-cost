# EV Charging Cost — Encinitas

A small, dependency-free portal app that answers a practical question:

> If I plug an EV into a 120V or 240V household circuit, how fast does it charge,
> how many miles does that add, and what does it cost on SDG&E time-of-use rates?

The app compares four circuits (120V/15A, 120V/20A, 240V/15A, 240V/20A), three
charging periods (super off-peak, off-peak, peak), two SDG&E residential plans
(EV-TOU-5 and TOU-DR1), summer and winter rates, and a user-controlled daily
driving distance and plug-in window. It also compares the same daily miles with
an internal-combustion car at user-selected MPG and gasoline price.

## Choosing a rate plan

The plan selector reflects the plan named on your SDG&E bill. To make the choice
less opaque, the app also includes a live **Rate plans** comparison card:

- **EV-TOU-5** is the EV plan. Super off-peak charging is very cheap, but power
  used from 4–9 pm is the most expensive of the two plans.
- **TOU-DR1** is the standard residential plan. It has a gentler peak rate but
  no deep overnight EV discount.

The comparison card shows each plan's three current-season rates and the daily
and yearly EV charging cost at your current miles, circuit, and charging period.
It also highlights which plan is cheaper for that charging pattern and lets you
switch plans without returning to the header. The comparison covers EV charging
energy only; a plan also prices the rest of the home, so check the bill before
switching.

## Run it

```bash
cd ev-charging-cost
npm test          # pure calculator + tariff tests
npm start         # http://localhost:8794
npm run build     # single-file offline preview at dist/ev-charging-cost.html
```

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

1. Edit only `lib/sdge-rates.js` (rates, effective date, plan note, plan-guide
   copy, source URL).
2. Run `npm test`.
3. Reload the app. The UI reads the new data automatically.

If a future plan has different period windows, add its own `periods` array
instead of reusing `TOU_PERIODS`; the UI already reads periods from the selected
plan.

## Deploying to Cloudflare Pages

The app is plain static files, so Pages only needs `public/` at `/` and
`lib/*.js` at `/lib/`. `npm run build:pages` assembles exactly that into `out/`.

CI/CD lives in `.github/workflows/deploy.yml`:

1. **Check** — `npm test` on every push and pull request.
2. **Build** — `npm run build` (single-file bundle) then `npm run build:pages`.
3. **Deploy** — `wrangler pages deploy out`:
   - push to `main` → production deployment;
   - pull request → preview deployment on that branch.

### One-time setup

1. Create the Pages project (skip if it already exists):

   ```bash
   npx wrangler pages project create ev-charging-cost-terminutt --production-branch=main
   ```

2. Create a Cloudflare API token with the **Cloudflare Pages: Edit** permission
   (My Profile → API Tokens → Create Token → "Edit Cloudflare Workers" template,
   or a custom token scoped to the account with Pages: Edit).

3. Add both as GitHub repository secrets:

   | Secret | Value |
   | --- | --- |
   | `CLOUDFLARE_API_TOKEN` | the token from step 2 |
   | `CLOUDFLARE_ACCOUNT_ID` | account ID from the Cloudflare dashboard URL |

   ```bash
   gh secret set CLOUDFLARE_API_TOKEN
   gh secret set CLOUDFLARE_ACCOUNT_ID
   ```

4. Push to `main` (or run the workflow manually) and check the Actions tab.

Production URL: `https://ev-charging-cost-terminutt.pages.dev`. Add a custom
domain under **Pages → your project → Custom domains**; that needs no workflow
change.

> Note: the exact hostname `ev-charging-cost.terminutt.pages.dev` is not
> possible on Pages. A project maps 1:1 to `<project-name>.pages.dev`, and
> `pages.dev` is Cloudflare's zone, so a nested subdomain cannot be attached as
> a custom domain. `ev-charging-cost-terminutt.pages.dev` is the closest
> equivalent. If you own `terminutt.dev`, add `ev-charging-cost.terminutt.dev`
> as a custom domain instead.

### Alternative: Cloudflare's Git integration

If you would rather not keep a workflow, connect the repo in the Cloudflare
dashboard with build command `npm run build:pages` and output directory `out`.
The GitHub Actions route above is better if you want tests to gate deploys and
per-PR preview URLs.

## Portal notes

The server is designed for OpenClaw Portals: it listens on `PORT` and logs
`PUBLIC_URL` when supplied. `GET /healthz` returns `{"ok":true,...}`. Portal
routes and bearer tokens are ephemeral and die on Gateway restart; the workspace
files and app code survive.
