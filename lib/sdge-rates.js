/**
 * SDG&E residential time-of-use tariff data.
 *
 * This is the only file that should need editing when SDG&E publishes a new
 * rate table. Rates are $/kWh for bundled (non-CCA) residential customers and
 * exclude the fixed Base Services Charge, taxes, and plan-specific credits
 * unless noted.
 *
 * Verified 2026-11-30 against the SDG&E total-rates PDFs effective 8/1/2026.
 */

/** EV-TOU-5 and TOU-DR1 use the same three-period clock in this tariff cycle. */
const TOU_PERIODS = Object.freeze([
  Object.freeze({
    id: 'superOffPeak',
    label: 'Super off-peak',
    shortLabel: 'Super off-peak',
    blurb: 'Overnight + weekday midday',
    windows: 'Weekdays 12–6 am & 10 am–2 pm · weekends 12 am–2 pm',
  }),
  Object.freeze({
    id: 'offPeak',
    label: 'Off-peak',
    shortLabel: 'Off-peak',
    blurb: 'Morning, afternoon & late evening',
    windows: 'Weekdays 6–10 am, 2–4 pm & 9 pm–12 am · weekends 2–4 pm & 9 pm–12 am',
  }),
  Object.freeze({
    id: 'onPeak',
    label: 'Peak',
    shortLabel: 'Peak',
    blurb: '4–9 pm every day',
    windows: 'Every day 4–9 pm',
  }),
]);

export const RATE_PLANS = Object.freeze([
  Object.freeze({
    id: 'EV-TOU-5',
    label: 'EV-TOU-5',
    description: 'EV owners · cheapest overnight',
    badge: 'EV plan',
    tagline: 'Deep overnight discount; 4–9 pm is the priciest window.',
    bestFor:
      'You charge mostly overnight or on weekday middays and can keep evening use modest.',
    watchOut:
      'Power used from 4–9 pm costs more than on TOU-DR1, especially in summer.',
    effective: '2026-08-01',
    baseServiceChargePerDay: 0.79343,
    note:
      'EV plan with the cheapest overnight rate. Excludes the $0.79/day Base Services Charge, taxes, and CCA generation differences.',
    seasons: Object.freeze({
      summer: Object.freeze({
        id: 'summer',
        label: 'Summer',
        months: 'Jun 1 – Oct 31',
        rates: Object.freeze({ superOffPeak: 0.1309, offPeak: 0.49627, onPeak: 0.80205 }),
      }),
      winter: Object.freeze({
        id: 'winter',
        label: 'Winter',
        months: 'Nov 1 – May 31',
        rates: Object.freeze({ superOffPeak: 0.12332, offPeak: 0.46566, onPeak: 0.52383 }),
      }),
    }),
    periods: TOU_PERIODS,
    source: Object.freeze({
      label: 'SDG&E EV-TOU-5 total rates table, effective 8/1/2026',
      url: 'https://www.sdge.com/sites/default/files/regulatory/8-1-26%20Schedule%20EV-TOU-5%20Total%20Rates%20Table.pdf',
    }),
  }),
  Object.freeze({
    id: 'TOU-DR1',
    label: 'TOU-DR1',
    description: 'Standard plan · no EV requirement',
    badge: 'Standard plan',
    tagline: 'Gentler peak rate; no deep overnight EV discount.',
    bestFor:
      'You cannot charge super off-peak, or your home uses a lot of power from 4–9 pm.',
    watchOut:
      'Overnight and weekday-midday charging costs much more than on EV-TOU-5.',
    effective: '2026-08-01',
    baseServiceChargePerDay: 0.79343,
    note:
      'Standard plan. Excludes the $0.79/day Base Services Charge, taxes, and a 10.7¢/kWh baseline credit available up to 130% of baseline.',
    seasons: Object.freeze({
      summer: Object.freeze({
        id: 'summer',
        label: 'Summer',
        months: 'Jun 1 – Oct 31',
        rates: Object.freeze({ superOffPeak: 0.37433, offPeak: 0.46421, onPeak: 0.69135 }),
      }),
      winter: Object.freeze({
        id: 'winter',
        label: 'Winter',
        months: 'Nov 1 – May 31',
        rates: Object.freeze({ superOffPeak: 0.43719, offPeak: 0.5306, onPeak: 0.61471 }),
      }),
    }),
    periods: TOU_PERIODS,
    source: Object.freeze({
      label: 'SDG&E TOU-DR1 total rates table, effective 8/1/2026',
      url: 'https://www.sdge.com/sites/default/files/regulatory/8-1-26%20Schedule%20TOU-DR1%20Total%20Rates%20Table.pdf',
    }),
  }),
]);

export function getPlan(planId) {
  const plan = RATE_PLANS.find((candidate) => candidate.id === planId);
  if (!plan) throw new RangeError(`Unknown rate plan: ${planId}`);
  return plan;
}

export function getSeason(planId, seasonId) {
  const season = getPlan(planId).seasons[seasonId];
  if (!season) throw new RangeError(`Unknown season for ${planId}: ${seasonId}`);
  return season;
}

export function getPeriod(planId, periodId) {
  const period = getPlan(planId).periods.find((candidate) => candidate.id === periodId);
  if (!period) throw new RangeError(`Unknown period for ${planId}: ${periodId}`);
  return period;
}

export function rateFor(planId, seasonId, periodId) {
  const rate = getSeason(planId, seasonId).rates[periodId];
  if (typeof rate !== 'number') {
    throw new RangeError(`No rate for ${planId}/${seasonId}/${periodId}`);
  }
  return rate;
}
