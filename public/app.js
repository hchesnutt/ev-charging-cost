import {
  CIRCUIT_PROFILES,
  chargeSession,
  circuitMetrics,
  dailyRequirement,
  iceCost,
} from './lib/calculator.js';
import { RATE_PLANS, getPeriod, getPlan, getSeason, rateFor } from './lib/sdge-rates.js';

const STORAGE_KEY = 'ev-charging-cost.v1';
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const fmt0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const fmt1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});
const money2 = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const PERIOD_WINDOW_HOURS = { onPeak: 5 };

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function currentSeasonId() {
  const month = new Date().getMonth();
  return month >= 5 && month <= 9 ? 'summer' : 'winter';
}

function defaultState() {
  const profile = CIRCUIT_PROFILES.find((candidate) => candidate.id === '240-20');
  return {
    circuitId: profile.id,
    planId: 'EV-TOU-5',
    seasonId: currentSeasonId(),
    periodId: 'superOffPeak',
    milesPerDay: 35,
    plugHours: 6,
    miPerKwh: 3.7,
    efficiencyPct: Math.round(profile.defaultEfficiency * 100),
    iceMpg: 25,
    gasPrice: 5.5,
  };
}

function loadState() {
  const next = defaultState();
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (!saved || typeof saved !== 'object') return next;

    if (CIRCUIT_PROFILES.some((profile) => profile.id === saved.circuitId)) {
      next.circuitId = saved.circuitId;
    }
    if (RATE_PLANS.some((plan) => plan.id === saved.planId)) {
      next.planId = saved.planId;
    }
    if (saved.seasonId === 'winter' || saved.seasonId === 'summer') {
      next.seasonId = saved.seasonId;
    }
    if (getPlan(next.planId).periods.some((period) => period.id === saved.periodId)) {
      next.periodId = saved.periodId;
    }
    if (Number.isFinite(saved.milesPerDay)) {
      next.milesPerDay = clamp(saved.milesPerDay, 0, 150);
    }
    if (Number.isFinite(saved.plugHours)) {
      next.plugHours = clamp(saved.plugHours, 0, 12);
    }
    if (Number.isFinite(saved.miPerKwh)) {
      next.miPerKwh = clamp(saved.miPerKwh, 1, 10);
    }
    if (Number.isFinite(saved.efficiencyPct)) {
      next.efficiencyPct = clamp(Math.round(saved.efficiencyPct), 50, 100);
    }
    if (Number.isFinite(saved.iceMpg)) {
      next.iceMpg = clamp(saved.iceMpg, 10, 50);
    }
    if (Number.isFinite(saved.gasPrice)) {
      next.gasPrice = clamp(saved.gasPrice, 2, 10);
    }
  } catch {
    // A corrupt or unavailable localStorage should never break the calculator.
  }
  return next;
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private browsing / storage-blocked contexts can still use the app.
  }
}

function formatHours(hours) {
  if (!Number.isFinite(hours) || hours <= 0) return '0 min';
  const totalMinutes = Math.round(hours * 60);
  const wholeHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (wholeHours === 0) return `${minutes} min`;
  if (minutes === 0) return `${wholeHours} h`;
  return `${wholeHours} h ${minutes} min`;
}

function rateCents(rate) {
  return `${fmt1.format(rate * 100)}¢`;
}

function formatDate(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

let state = loadState();

/* ------------------------------------------------------------------ build */

function buildControls() {
  $('#planSelect').innerHTML = RATE_PLANS.map(
    (plan) => `<option value="${plan.id}">${plan.label} — ${plan.description}</option>`
  ).join('');

  $('#seasonToggle').innerHTML = ['winter', 'summer']
    .map((season) => `<button type="button" data-season="${season}">${season === 'winter' ? 'Winter' : 'Summer'}</button>`)
    .join('');

  $('#circuitOptions').innerHTML = CIRCUIT_PROFILES.map((profile) => {
    const wallKw = (profile.voltage * profile.breakerAmps * 0.8) / 1000;
    return `<button type="button" class="circuit-option" data-circuit="${profile.id}" aria-pressed="false">
      <span class="c-volts">${profile.voltage}V</span>
      <span class="c-amps">${profile.breakerAmps}A breaker</span>
      <span class="c-kw">${fmt2.format(wallKw)} kW at the plug</span>
    </button>`;
  }).join('');

  $('#periodOptions').innerHTML = getPlan(state.planId).periods
    .map(
      (period) => `<button type="button" class="period-option period-${period.id}" data-period="${period.id}" aria-pressed="false">
        <span class="period-dot"></span>
        <span class="period-copy"><strong>${period.label}</strong><small>${period.blurb}</small></span>
        <span class="period-rate" data-rate="${period.id}"></span>
      </button>`
    )
    .join('');
}

function syncInputs() {
  $('#milesNumber').value = String(state.milesPerDay);
  $('#milesRange').value = String(clamp(state.milesPerDay, 0, 150));
  $('#hoursNumber').value = String(state.plugHours);
  $('#hoursRange').value = String(clamp(state.plugHours, 0, 12));
  $('#miPerKwh').value = String(state.miPerKwh);
  $('#efficiency').value = String(state.efficiencyPct);
  $('#iceMpgNumber').value = String(state.iceMpg);
  $('#iceMpgRange').value = String(clamp(state.iceMpg, 10, 50));
  $('#gasPriceNumber').value = Number(state.gasPrice).toFixed(2);
  $('#gasPriceRange').value = String(clamp(state.gasPrice, 2, 10));
}

/* ----------------------------------------------------------------- render */

function render() {
  const plan = getPlan(state.planId);
  const season = getSeason(plan.id, state.seasonId);
  const profile =
    CIRCUIT_PROFILES.find((candidate) => candidate.id === state.circuitId) ??
    CIRCUIT_PROFILES[CIRCUIT_PROFILES.length - 1];
  const period = plan.periods.find((candidate) => candidate.id === state.periodId) ?? plan.periods[0];
  const rate = rateFor(plan.id, season.id, period.id);
  const efficiency = state.efficiencyPct / 100;
  const metrics = circuitMetrics({
    voltage: profile.voltage,
    breakerAmps: profile.breakerAmps,
    efficiency,
    miPerKwh: state.miPerKwh,
    ratePerKwh: rate,
  });
  const session = chargeSession({
    hours: state.plugHours,
    wallKw: metrics.wallKw,
    efficiency,
    miPerKwh: state.miPerKwh,
    ratePerKwh: rate,
  });
  const daily = dailyRequirement({
    miles: state.milesPerDay,
    miPerKwh: state.miPerKwh,
    efficiency,
    wallKw: metrics.wallKw,
    ratePerKwh: rate,
  });
  const gas = iceCost({
    miles: state.milesPerDay,
    mpg: state.iceMpg,
    gasPricePerGallon: state.gasPrice,
  });
  const gasDelta = gas.costPerDay - daily.costPerDay;
  const perMileDelta = gas.costPerMile - daily.costPerMile;
  let perMileVerdict;
  if (state.milesPerDay === 0) {
    perMileVerdict = 'Add miles per day to compare.';
  } else if (Math.abs(perMileDelta) < 0.00005) {
    perMileVerdict = 'Break-even per mile.';
  } else if (perMileDelta > 0) {
    perMileVerdict = `EV is ${Math.round(
      (perMileDelta / gas.costPerMile) * 100
    )}% cheaper per mile.`;
  } else {
    perMileVerdict = `EV costs ${Math.round(
      (-perMileDelta / gas.costPerMile) * 100
    )}% more per mile.`;
  }

  $('#planSelect').value = plan.id;
  $$('#seasonToggle [data-season]').forEach((button) => {
    const selected = button.dataset.season === season.id;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  $$('#circuitOptions [data-circuit]').forEach((button) => {
    const selected = button.dataset.circuit === profile.id;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  $$('#periodOptions [data-period]').forEach((button) => {
    const id = button.dataset.period;
    const selected = id === period.id;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
    const rateEl = $(`[data-rate="${id}"]`, button);
    if (rateEl) rateEl.textContent = rateCents(rateFor(plan.id, season.id, id));
  });

  $('#tariffNote').innerHTML = `<span class="tariff-provider">SDG&amp;E ${
    plan.label
  }</span> ${season.label} total rates · effective ${formatDate(
    plan.effective
  )} · <a href="${plan.source.url}" target="_blank" rel="noopener">rate source (PDF)</a> · ${money2.format(
    plan.baseServiceChargePerDay
  )}/day base charge excluded`;

  $('#periodHint').textContent = `${period.windows}. Assumes the whole session lands in this period.`;

  let windowText =
    {
      superOffPeak:
        'Super off-peak: weekdays 12–6 am & 10 am–2 pm; weekends/holidays 12 am–2 pm. A weekday overnight session gets 6 h at this rate.',
      offPeak: 'Off-peak is split across morning, afternoon, and late evening.',
      onPeak: 'Peak is 5 hours (4–9 pm) every day.',
    }[period.id] ?? '';
  const windowLimit = PERIOD_WINDOW_HOURS[period.id];
  if (windowLimit && state.plugHours > windowLimit) {
    windowText += ` Your ${formatHours(state.plugHours)} session exceeds the ${windowLimit} h ${
      period.label.toLowerCase()
    } window; energy outside it would be billed at another rate.`;
  }
  $('#windowHint').textContent = `${windowText} Used for the session estimate and the fit check.`;

  const fits = daily.hours <= state.plugHours + 1e-9;
  const spare = state.plugHours - daily.hours;

  $('#kpis').innerHTML = `
    <div class="kpi" style="--kpi-color: #1c7a5b">
      <span class="kpi-label">At the plug</span>
      <div class="kpi-value">${fmt2.format(metrics.wallKw)}<span class="unit">kW</span></div>
      <span class="kpi-sub">${fmt0.format(metrics.continuousAmps)} A continuous on a ${profile.breakerAmps} A breaker</span>
    </div>
    <div class="kpi" style="--kpi-color: #2f5f8a">
      <span class="kpi-label">Into the battery</span>
      <div class="kpi-value">${fmt2.format(metrics.batteryKw)}<span class="unit">kW</span></div>
      <span class="kpi-sub">${state.efficiencyPct}% wall-to-battery efficiency</span>
    </div>
    <div class="kpi" style="--kpi-color: #b97a1f">
      <span class="kpi-label">Miles per hour</span>
      <div class="kpi-value">${fmt1.format(metrics.milesPerHour)}<span class="unit">mi/h</span></div>
      <span class="kpi-sub">${state.miPerKwh} mi/kWh battery · Ioniq 5 RWD</span>
    </div>
    <div class="kpi money" style="--kpi-color: #c25436">
      <span class="kpi-label">Cost per hour</span>
      <div class="kpi-value">${money2.format(metrics.costPerHour)}<span class="unit">/h</span></div>
      <span class="kpi-sub">${period.shortLabel} · ${rateCents(rate)}/kWh</span>
    </div>
  `;

  $('#sessionCard').innerHTML = `
    <div class="card-head">
      <div>
        <p class="kicker">Charging session</p>
        <h3><span class="big">${fmt0.format(session.miles)}</span> miles in ${formatHours(
          state.plugHours
        )}</h3>
      </div>
      <span class="tag period-${period.id}">${period.shortLabel}</span>
    </div>
    <p class="muted">${fmt2.format(session.wallKwh)} kWh from the grid · ${fmt2.format(
      session.batteryKwh
    )} kWh into the battery</p>
    <div class="price-line">
      <strong>${money2.format(session.cost)}</strong>
      <span>at ${rateCents(rate)}/kWh</span>
    </div>
    <div class="session-stats">
      <div><span>Wall draw</span><strong>${fmt2.format(metrics.wallKw)} kW</strong></div>
      <div><span>Miles/hour</span><strong>${fmt1.format(metrics.milesPerHour)}</strong></div>
      <div><span>Cost/hour</span><strong>${money2.format(metrics.costPerHour)}</strong></div>
    </div>
  `;

  let fitMarkup;
  if (state.milesPerDay === 0) {
    fitMarkup = `<div class="fit good">No driving today — nothing to recharge</div>`;
  } else if (fits) {
    fitMarkup = `<div class="fit good">Fits in your ${formatHours(
      state.plugHours
    )} window · ${formatHours(spare)} to spare</div>`;
  } else {
    fitMarkup = `<div class="fit warn">Needs ${formatHours(daily.hours)} · ${formatHours(
      state.plugHours
    )} gives ${fmt0.format(session.miles)} of ${fmt0.format(state.milesPerDay)} mi</div>`;
  }

  $('#dailyCard').innerHTML = `
    <div class="card-head">
      <div>
        <p class="kicker">Daily driving</p>
        <h3><span class="big">${money2.format(daily.costPerDay)}</span> to replace ${fmt0.format(
          state.milesPerDay
        )} miles</h3>
      </div>
      <span class="tag">${season.label}</span>
    </div>
    <p class="muted">${fmt2.format(daily.wallKwh)} kWh at the wall · ${formatHours(
      daily.hours
    )} on this circuit</p>
    ${fitMarkup}
    <div class="mini-grid">
      <div><span>Per month</span><strong>${money0.format(daily.costPerMonth)}</strong></div>
      <div><span>Per year</span><strong>${money0.format(daily.costPerYear)}</strong></div>
      <div><span>Per mile</span><strong>${rateCents(daily.costPerMile)}</strong></div>
    </div>
    <p class="card-note">Charging energy only. The fixed Base Services Charge is separate.</p>
  `;

  $('#gasHeading').innerHTML = `${fmt0.format(state.milesPerDay)} ${
    state.milesPerDay === 1 ? 'mile' : 'miles'
  } costs <span class="big">${money2.format(daily.costPerDay)}</span> electric or <span class="big">${money2.format(
    gas.costPerDay
  )}</span> gas`;
  $('#gasSub').textContent = `${fmt0.format(state.milesPerDay)} mi/day · ${fmt1.format(
    state.iceMpg
  )} mpg · ${money2.format(state.gasPrice)}/gal · ${period.shortLabel.toLowerCase()} EV rate`;
  $('#gasCompare').innerHTML = `
    <div class="gas-col ev">
      <span>Electric</span>
      <strong>${money2.format(daily.costPerDay)}</strong>
      <small>${rateCents(daily.costPerMile)}/mi · ${fmt2.format(daily.wallKwh)} kWh/day</small>
    </div>
    <div class="gas-col gas">
      <span>Gasoline</span>
      <strong>${money2.format(gas.costPerDay)}</strong>
      <small>${rateCents(gas.costPerMile)}/mi · ${fmt2.format(gas.gallonsPerDay)} gal/day</small>
    </div>
    <div class="gas-permile">
      <span>Per mile driven</span>
      <strong>${rateCents(daily.costPerMile)} electric <em>vs</em> ${rateCents(
        gas.costPerMile
      )} gas</strong>
      <small>${perMileVerdict}</small>
    </div>
  `;

  const verdict = $('#gasVerdict');
  if (Math.abs(gasDelta) < 0.005) {
    verdict.className = 'fit';
    verdict.textContent = 'Break-even';
  } else if (gasDelta > 0) {
    verdict.className = 'fit good';
    verdict.textContent = `Fuel savings ${money2.format(gasDelta)}/day · ${money0.format(
      gasDelta * 365
    )}/yr`;
  } else {
    verdict.className = 'fit warn';
    verdict.textContent = `Gas fuel savings ${money2.format(-gasDelta)}/day · ${money0.format(
      -gasDelta * 365
    )}/yr`;
  }

  const periodRows = plan.periods.map((candidate) => {
    const candidateRate = rateFor(plan.id, season.id, candidate.id);
    const candidateDaily = dailyRequirement({
      miles: state.milesPerDay,
      miPerKwh: state.miPerKwh,
      efficiency,
      wallKw: metrics.wallKw,
      ratePerKwh: candidateRate,
    });
    return { period: candidate, rate: candidateRate, daily: candidateDaily };
  });
  const maxCost = Math.max(...periodRows.map((row) => row.daily.costPerDay), 0.01);
  const superRow = periodRows.find((row) => row.period.id === 'superOffPeak');
  const peakRow = periodRows.find((row) => row.period.id === 'onPeak');
  const deltaDay = peakRow.daily.costPerDay - superRow.daily.costPerDay;
  const deltaYear = deltaDay * 365;

  $('#periodCard').innerHTML = `
    <p class="kicker">What timing is worth</p>
    <h3>Daily cost by charging period</h3>
    <p class="muted">${fmt0.format(state.milesPerDay)} mi/day · ${
      profile.shortLabel
    } · ${season.label.toLowerCase()} rates</p>
    <div class="compare-list">
      ${periodRows
        .map(
          (row) => `<div class="compare-row period-${row.period.id} ${
            row.period.id === period.id ? 'selected' : ''
          }">
            <div class="compare-label">
              <strong>${row.period.label}</strong>
              <small>${rateCents(row.rate)}/kWh · ${money0.format(row.daily.costPerYear)}/yr</small>
            </div>
            <div class="compare-bar"><i style="width:${Math.max(
              2,
              (row.daily.costPerDay / maxCost) * 100
            )}%"></i></div>
            <div class="compare-value"><strong>${money2.format(
              row.daily.costPerDay
            )}</strong><small>/day</small></div>
          </div>`
        )
        .join('')}
    </div>
    <div class="callout">Charging at peak instead of super off-peak costs <strong>${money2.format(
      deltaDay
    )} more per day</strong> — ${money0.format(deltaYear)} more per year.</div>
  `;

  const circuitRows = CIRCUIT_PROFILES.map((candidate) => {
    const candidateEfficiency =
      candidate.id === profile.id ? efficiency : candidate.defaultEfficiency;
    const candidateMetrics = circuitMetrics({
      voltage: candidate.voltage,
      breakerAmps: candidate.breakerAmps,
      efficiency: candidateEfficiency,
      miPerKwh: state.miPerKwh,
      ratePerKwh: rate,
    });
    const candidateDaily = dailyRequirement({
      miles: state.milesPerDay,
      miPerKwh: state.miPerKwh,
      efficiency: candidateEfficiency,
      wallKw: candidateMetrics.wallKw,
      ratePerKwh: rate,
    });
    return { profile: candidate, metrics: candidateMetrics, daily: candidateDaily };
  });

  $('#circuitCard').innerHTML = `
    <p class="kicker">Circuit comparison</p>
    <h3>Time to replace ${fmt0.format(state.milesPerDay)} miles</h3>
    <p class="muted">Typical efficiency for each voltage. A larger circuit does not change the energy needed — it shortens the session.</p>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Circuit</th><th>At plug</th><th>Miles/h</th><th>Time</th></tr></thead>
        <tbody>
          ${circuitRows
            .map(
              (row) => `<tr class="${row.profile.id === profile.id ? 'selected' : ''}">
                <td><strong>${row.profile.label}</strong></td>
                <td class="num">${fmt2.format(row.metrics.wallKw)} kW</td>
                <td class="num">${fmt1.format(row.metrics.milesPerHour)}</td>
                <td class="num ${row.daily.hours > state.plugHours && state.milesPerDay > 0 ? 'warn' : ''}">${formatHours(
                  row.daily.hours
                )}</td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
    <p class="card-note">Green row uses your selected circuit's current efficiency; other rows use each circuit's typical efficiency. Times assume ${state.miPerKwh} mi per battery kWh.</p>
  `;

  const planRows = RATE_PLANS.map((candidate) => {
    const candidateRate = rateFor(candidate.id, season.id, period.id);
    const candidateDaily = dailyRequirement({
      miles: state.milesPerDay,
      miPerKwh: state.miPerKwh,
      efficiency,
      wallKw: metrics.wallKw,
      ratePerKwh: candidateRate,
    });
    return {
      plan: candidate,
      daily: candidateDaily,
    };
  });
  const cheapestPlan = planRows.reduce((best, row) =>
    row.daily.costPerDay < best.daily.costPerDay ? row : best
  );
  const priciestPlan = planRows.reduce((worst, row) =>
    row.daily.costPerDay > worst.daily.costPerDay ? row : worst
  );
  const planSavingsPerYear =
    (priciestPlan.daily.costPerDay - cheapestPlan.daily.costPerDay) * 365;

  $('#planSource').innerHTML = `<strong>Source: SDG&amp;E.</strong> Rates below are ${season.label.toLowerCase()} totals from SDG&amp;E's published residential total-rates tables, effective ${formatDate(
    plan.effective
  )}: ${RATE_PLANS.map(
    (candidate) =>
      `<a href="${candidate.source.url}" target="_blank" rel="noopener">${candidate.label} table (PDF)</a>`
  ).join(' · ')}.`;

  $('#planVerdict').className = 'fit good';
  if (state.milesPerDay === 0) {
    $('#planVerdict').className = 'fit';
    $('#planVerdict').textContent = 'Add miles to compare plans';
  } else if (planSavingsPerYear < 5) {
    $('#planVerdict').className = 'fit';
    $('#planVerdict').textContent = 'Both plans cost about the same here';
  } else {
    $('#planVerdict').textContent = `${cheapestPlan.plan.label} costs ${money0.format(
      planSavingsPerYear
    )}/yr less for this charging pattern`;
  }

  $('#planCards').innerHTML = planRows
    .map((row) => {
      const selected = row.plan.id === state.planId;
      return `<article class="plan-option ${selected ? 'selected' : ''}">
        <div class="plan-option-head">
          <div class="plan-name">
            <h4>${row.plan.label}</h4>
            <span class="plan-badge">${row.plan.badge}</span>
          </div>
          <button type="button" class="plan-use" data-plan="${row.plan.id}" ${
            selected ? 'disabled' : ''
          }>${selected ? 'Selected' : 'Use this plan'}</button>
        </div>
        <p class="plan-tagline">${row.plan.tagline}</p>
        <div class="plan-rates">
          ${row.plan.periods
            .map((candidate) => {
              const candidateRate = rateFor(row.plan.id, season.id, candidate.id);
              return `<div class="${candidate.id === period.id ? 'current' : ''}">
                <span>${candidate.shortLabel}</span>
                <strong>${rateCents(candidateRate)}</strong>
              </div>`;
            })
            .join('')}
        </div>
        <div class="plan-cost">
          <span>${fmt0.format(state.milesPerDay)} mi/day charged ${period.shortLabel.toLowerCase()}</span>
          <strong>${money2.format(row.daily.costPerDay)}<em>/day · ${money0.format(
            row.daily.costPerYear
          )}/yr</em></strong>
        </div>
        <p class="plan-source-link">SDG&amp;E ${row.plan.label} total rates, effective ${formatDate(
          row.plan.effective
        )} · <a href="${row.plan.source.url}" target="_blank" rel="noopener">source (PDF)</a></p>
        <p class="plan-detail"><strong>Best for</strong> ${row.plan.bestFor}</p>
        <p class="plan-detail watch"><strong>Watch out</strong> ${row.plan.watchOut}</p>
      </article>`;
    })
    .join('');

  $('#fineprint').innerHTML = `
    <p><strong>Rates.</strong> ${plan.label} total electric rates effective ${formatDate(
      plan.effective
    )}, ${season.label} (${season.months}), bundled residential. ${plan.note} <a href="${
      plan.source.url
    }" target="_blank" rel="noopener">SDG&amp;E rate table</a>.</p>
    <p><strong>Model.</strong> EV charging is treated as a continuous load (NEC 625.42; 625.41 125% sizing): ${
      profile.breakerAmps
    } A breaker × 80% = ${fmt0.format(metrics.continuousAmps)} A. Wall-to-battery efficiency ${
      state.efficiencyPct
    }%; vehicle ${state.miPerKwh} mi per battery kWh. No demand charge, taxes, or fixed charge included. Estimates, not a bill.</p>
    <p><strong>Gas comparison.</strong> Fuel only at ${fmt1.format(state.iceMpg)} mpg and ${money2.format(
      state.gasPrice
    )}/gal; excludes maintenance, insurance, registration, depreciation, and any live price feed. Monthly and yearly figures use 30 and 365 days.</p>
    <p><strong>Vehicle.</strong> 2025 Ioniq 5 RWD Long Range: EPA 114 MPGe ≈ 3.4 mi/kWh at the wall; at ${state.efficiencyPct}% charging efficiency that is about ${state.miPerKwh} mi per battery kWh. AWD is lower (~3.1–3.2 battery). Driving style, climate, and charging losses will vary.</p>
    <p><strong>Encinitas supply.</strong> Encinitas customers are default-enrolled in San Diego Community Power Power100, not SDG&E bundled generation. SDCP's all-in Power100 totals are within about 1% of these bundled rates (lower generation is largely offset by PCIA and franchise fees); check your bill for your exact provider.</p>
  `;
}

/* ------------------------------------------------------------------ events */

function selectPlan(planId) {
  state.planId = planId;
  if (!getPlan(state.planId).periods.some((period) => period.id === state.periodId)) {
    state.periodId = getPlan(state.planId).periods[0].id;
  }
  saveState();
  render();
}

$('#planSelect').addEventListener('change', (event) => {
  selectPlan(event.target.value);
});

$('#planCards').addEventListener('click', (event) => {
  const button = event.target.closest('[data-plan]');
  if (!button) return;
  selectPlan(button.dataset.plan);
});

$('#seasonToggle').addEventListener('click', (event) => {
  const button = event.target.closest('[data-season]');
  if (!button) return;
  state.seasonId = button.dataset.season;
  saveState();
  render();
});

$('#circuitOptions').addEventListener('click', (event) => {
  const button = event.target.closest('[data-circuit]');
  if (!button) return;
  const profile = CIRCUIT_PROFILES.find((candidate) => candidate.id === button.dataset.circuit);
  if (!profile) return;
  state.circuitId = profile.id;
  state.efficiencyPct = Math.round(profile.defaultEfficiency * 100);
  syncInputs();
  saveState();
  render();
});

$('#periodOptions').addEventListener('click', (event) => {
  const button = event.target.closest('[data-period]');
  if (!button) return;
  state.periodId = button.dataset.period;
  saveState();
  render();
});

function bindNumberRange(numberInput, rangeInput, key, { format = (value) => String(value) } = {}) {
  rangeInput.addEventListener('input', () => {
    state[key] = Number(rangeInput.value);
    numberInput.value = format(state[key]);
    saveState();
    render();
  });

  numberInput.addEventListener('input', () => {
    if (numberInput.value === '') return;
    const raw = Number(numberInput.value);
    if (!Number.isFinite(raw)) return;
    state[key] = clamp(raw, Number(numberInput.min), Number(numberInput.max));
    rangeInput.value = String(clamp(state[key], Number(rangeInput.min), Number(rangeInput.max)));
    saveState();
    render();
  });

  numberInput.addEventListener('blur', () => {
    numberInput.value = format(state[key]);
  });
}

function bindScalar(input, key, min, max, transform = (value) => value) {
  input.addEventListener('input', () => {
    if (input.value === '') return;
    const raw = Number(input.value);
    if (!Number.isFinite(raw)) return;
    state[key] = transform(clamp(raw, min, max));
    saveState();
    render();
  });

  input.addEventListener('blur', () => {
    input.value = String(state[key]);
  });
}

bindNumberRange($('#milesNumber'), $('#milesRange'), 'milesPerDay');
bindNumberRange($('#hoursNumber'), $('#hoursRange'), 'plugHours');
bindNumberRange($('#iceMpgNumber'), $('#iceMpgRange'), 'iceMpg');
bindNumberRange($('#gasPriceNumber'), $('#gasPriceRange'), 'gasPrice', {
  format: (value) => Number(value).toFixed(2),
});
bindScalar($('#miPerKwh'), 'miPerKwh', 1, 10);
bindScalar($('#efficiency'), 'efficiencyPct', 50, 100, Math.round);

$('#resetButton').addEventListener('click', () => {
  state = defaultState();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
  syncInputs();
  render();
});

buildControls();
syncInputs();
render();
