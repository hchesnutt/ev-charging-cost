import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CIRCUIT_PROFILES,
  chargeSession,
  circuitMetrics,
  dailyRequirement,
  iceCost,
} from './calculator.js';
import { RATE_PLANS, getPlan, getSeason, rateFor } from './sdge-rates.js';

const CLOSE = 1e-9;

function close(actual, expected, message) {
  assert.ok(
    Math.abs(actual - expected) < CLOSE,
    `${message ?? 'value'}: expected ${expected}, got ${actual}`
  );
}

function metricsFor(profileId, overrides = {}) {
  const profile = CIRCUIT_PROFILES.find((candidate) => candidate.id === profileId);
  assert.ok(profile, `missing circuit profile ${profileId}`);
  return circuitMetrics({
    voltage: profile.voltage,
    breakerAmps: profile.breakerAmps,
    efficiency: profile.defaultEfficiency,
    miPerKwh: 3.4,
    ratePerKwh: 0.12332,
    ...overrides,
  });
}

test('circuit profiles cover the four requested household circuits', () => {
  assert.deepEqual(
    CIRCUIT_PROFILES.map((profile) => profile.id),
    ['120-15', '120-20', '240-15', '240-20']
  );
});

test('all four circuits derate to the expected continuous amps and wall kW', () => {
  const expected = {
    '120-15': { amps: 12, kw: 1.44 },
    '120-20': { amps: 16, kw: 1.92 },
    '240-15': { amps: 12, kw: 2.88 },
    '240-20': { amps: 16, kw: 3.84 },
  };

  for (const profile of CIRCUIT_PROFILES) {
    const metrics = metricsFor(profile.id);
    close(metrics.continuousAmps, expected[profile.id].amps, `${profile.id} amps`);
    close(metrics.wallKw, expected[profile.id].kw, `${profile.id} kW`);
  }
});

test('240V/20A circuit: 16A continuous, 3.84 kW at the wall', () => {
  const metrics = metricsFor('240-20');

  close(metrics.continuousAmps, 16, 'continuous amps');
  close(metrics.wallKw, 3.84, 'wall kW');
  close(metrics.batteryKw, 3.5328, 'battery kW');
  close(metrics.milesPerHour, 12.01152, 'miles per hour');
  close(metrics.costPerHour, 0.4735488, 'cost per hour');
  close(metrics.costPerMile, 0.03942455242966752, 'cost per mile');
});

test('120V/15A circuit: 12A continuous, 1.44 kW at the wall', () => {
  const metrics = metricsFor('120-15');

  close(metrics.continuousAmps, 12, 'continuous amps');
  close(metrics.wallKw, 1.44, 'wall kW');
  close(metrics.batteryKw, 1.224, 'battery kW');
  close(metrics.milesPerHour, 4.1616, 'miles per hour');
  close(metrics.costPerHour, 0.1775808, 'cost per hour');
});

test('a 6-hour session reports grid energy, battery energy, miles, and cost', () => {
  const session = chargeSession({
    hours: 6,
    wallKw: 3.84,
    efficiency: 0.92,
    miPerKwh: 3.4,
    ratePerKwh: 0.12332,
  });

  close(session.wallKwh, 23.04, 'wall kWh');
  close(session.batteryKwh, 21.1968, 'battery kWh');
  close(session.miles, 72.06912, 'miles');
  close(session.cost, 2.8412928, 'cost');
});

test('with 3.4 mi per battery kWh, 35 miles/day needs 11.19 kWh at the wall and 2.91 hours on 240V/20A', () => {
  const daily = dailyRequirement({
    miles: 35,
    miPerKwh: 3.4,
    efficiency: 0.92,
    wallKw: 3.84,
    ratePerKwh: 0.12332,
  });

  close(daily.batteryKwh, 10.294117647058824, 'battery kWh');
  close(daily.wallKwh, 11.18925831202046, 'wall kWh');
  close(daily.hours, 2.913869352088661, 'hours');
  close(daily.costPerDay, 1.379859335038363, 'cost per day');
  close(daily.costPerMile, 0.03942455242966751, 'cost per mile');
  close(daily.costPerMonth, 41.39578005115089, 'cost per month');
  close(daily.costPerYear, 503.6486572890025, 'cost per year');
});

test('the same 35 miles takes 8.41 hours on a 120V/15A circuit', () => {
  const daily = dailyRequirement({
    miles: 35,
    miPerKwh: 3.4,
    efficiency: 0.85,
    wallKw: 1.44,
    ratePerKwh: 0.12332,
  });

  close(daily.wallKwh, 12.110726643598616, 'wall kWh');
  close(daily.hours, 8.410226835832372, 'hours');
});

test('zero miles or zero hours produce zero energy and zero cost', () => {
  const daily = dailyRequirement({
    miles: 0,
    miPerKwh: 3.4,
    efficiency: 0.92,
    wallKw: 3.84,
    ratePerKwh: 0.12332,
  });
  const session = chargeSession({
    hours: 0,
    wallKw: 3.84,
    efficiency: 0.92,
    miPerKwh: 3.4,
    ratePerKwh: 0.12332,
  });

  assert.equal(daily.wallKwh, 0);
  assert.equal(daily.costPerDay, 0);
  assert.equal(daily.costPerMile, 0);
  assert.equal(session.wallKwh, 0);
  assert.equal(session.miles, 0);
  assert.equal(session.cost, 0);
});

test('default battery efficiency preserves the EPA wall-to-wheel figure', () => {
  const epaWallMiPerKwh = 114 / 33.7;
  const batteryMiPerKwh = epaWallMiPerKwh / 0.92;
  assert.ok(Math.abs(batteryMiPerKwh - 3.7) < 0.05, 'battery efficiency rounds to 3.7');

  const daily = dailyRequirement({
    miles: 35,
    miPerKwh: batteryMiPerKwh,
    efficiency: 0.92,
    wallKw: 3.84,
    ratePerKwh: 0.12332,
  });

  close(daily.wallKwh, 35 / epaWallMiPerKwh, 'wall kWh matches EPA');
  close(daily.costPerMile, 0.12332 / epaWallMiPerKwh, 'cost per mile matches EPA wall efficiency');
});

test('35 miles at 25 mpg and $5.50/gal costs $7.70 in gasoline', () => {
  const gas = iceCost({ miles: 35, mpg: 25, gasPricePerGallon: 5.5 });

  close(gas.gallonsPerDay, 1.4, 'gallons per day');
  close(gas.gallonsPerMonth, 42, 'gallons per month');
  close(gas.gallonsPerYear, 511, 'gallons per year');
  close(gas.costPerDay, 7.7, 'cost per day');
  close(gas.costPerMile, 0.22, 'cost per mile');
  close(gas.costPerMonth, 231, 'cost per month');
  close(gas.costPerYear, 2810.5, 'cost per year');
});

test('zero ICE miles produce zero fuel and zero cost', () => {
  const gas = iceCost({ miles: 0, mpg: 25, gasPricePerGallon: 5.5 });

  assert.equal(gas.gallonsPerDay, 0);
  assert.equal(gas.costPerDay, 0);
  assert.equal(gas.costPerMile, 0);
});

test('invalid inputs are rejected with RangeError', () => {
  assert.throws(
    () => chargeSession({ hours: -1, wallKw: 3.84, efficiency: 0.92, miPerKwh: 3.4, ratePerKwh: 0.1 }),
    RangeError
  );
  assert.throws(
    () => circuitMetrics({ voltage: 240, breakerAmps: 20, efficiency: 0, miPerKwh: 3.4, ratePerKwh: 0.1 }),
    RangeError
  );
  assert.throws(
    () => circuitMetrics({ voltage: 240, breakerAmps: 20, efficiency: 1.2, miPerKwh: 3.4, ratePerKwh: 0.1 }),
    RangeError
  );
  assert.throws(
    () => dailyRequirement({ miles: -5, miPerKwh: 3.4, efficiency: 0.92, wallKw: 3.84, ratePerKwh: 0.1 }),
    RangeError
  );
  assert.throws(
    () => dailyRequirement({ miles: 5, miPerKwh: 0, efficiency: 0.92, wallKw: 3.84, ratePerKwh: 0.1 }),
    RangeError
  );
  assert.throws(() => iceCost({ miles: 35, mpg: 0, gasPricePerGallon: 5.5 }), RangeError);
  assert.throws(() => iceCost({ miles: 35, mpg: 25, gasPricePerGallon: -1 }), RangeError);
});

test('tariff lookups return the published summer and winter rates', () => {
  assert.equal(RATE_PLANS.length, 2);
  assert.equal(getPlan('EV-TOU-5').effective, '2026-08-01');
  assert.equal(rateFor('EV-TOU-5', 'summer', 'superOffPeak'), 0.1309);
  assert.equal(rateFor('EV-TOU-5', 'summer', 'offPeak'), 0.49627);
  assert.equal(rateFor('EV-TOU-5', 'summer', 'onPeak'), 0.80205);
  assert.equal(rateFor('EV-TOU-5', 'winter', 'superOffPeak'), 0.12332);
  assert.equal(rateFor('EV-TOU-5', 'winter', 'offPeak'), 0.46566);
  assert.equal(rateFor('EV-TOU-5', 'winter', 'onPeak'), 0.52383);
  assert.equal(rateFor('TOU-DR1', 'winter', 'superOffPeak'), 0.43719);
  assert.equal(getSeason('TOU-DR1', 'winter').months, 'Nov 1 – May 31');
});

test('every rate plan explains who it fits and what to watch', () => {
  for (const plan of RATE_PLANS) {
    assert.ok(plan.badge, `${plan.id} badge`);
    assert.ok(plan.tagline, `${plan.id} tagline`);
    assert.ok(plan.bestFor, `${plan.id} bestFor`);
    assert.ok(plan.watchOut, `${plan.id} watchOut`);
    assert.ok(plan.periods.length >= 3, `${plan.id} periods`);
  }
});

test('the plan tradeoff matches the published rates', () => {
  for (const season of ['summer', 'winter']) {
    assert.ok(
      rateFor('EV-TOU-5', season, 'superOffPeak') <
        rateFor('TOU-DR1', season, 'superOffPeak'),
      `EV-TOU-5 should win overnight in ${season}`
    );
  }
  assert.ok(
    rateFor('TOU-DR1', 'summer', 'onPeak') < rateFor('EV-TOU-5', 'summer', 'onPeak'),
    'TOU-DR1 should have the lower summer peak rate'
  );
  assert.ok(
    rateFor('TOU-DR1', 'summer', 'offPeak') < rateFor('EV-TOU-5', 'summer', 'offPeak'),
    'TOU-DR1 should have the lower summer off-peak rate'
  );
});

test('unknown plans, seasons, and periods throw RangeError', () => {
  assert.throws(() => getPlan('NOPE'), RangeError);
  assert.throws(() => getSeason('EV-TOU-5', 'monsoon'), RangeError);
  assert.throws(() => rateFor('EV-TOU-5', 'winter', 'whenever'), RangeError);
});
