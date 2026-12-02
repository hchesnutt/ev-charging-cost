/**
 * Pure EV charging math.
 *
 * This module deliberately contains no DOM, network, tariff, or formatting
 * concerns. Callers pass in a circuit's electrical values and a $/kWh rate;
 * every returned number is raw (unrounded) so tests and alternate UIs can
 * reuse it.
 *
 * Units:
 *   power    kW
 *   energy   kWh
 *   distance miles
 *   time     hours
 *   money    USD
 */

/** NEC 625.42 treats EV charging as a continuous load: 80% of the breaker. */
export const DEFAULT_DERATE = 0.8;

/**
 * The four household circuits this calculator compares.
 * `defaultEfficiency` is a typical wall-to-battery efficiency for that voltage;
 * it is only a UI default and can be overridden by the caller.
 */
export const CIRCUIT_PROFILES = Object.freeze([
  Object.freeze({
    id: '120-15',
    label: '120V · 15A',
    shortLabel: '120V/15A',
    voltage: 120,
    breakerAmps: 15,
    defaultEfficiency: 0.85,
    note: 'Standard household outlet',
  }),
  Object.freeze({
    id: '120-20',
    label: '120V · 20A',
    shortLabel: '120V/20A',
    voltage: 120,
    breakerAmps: 20,
    defaultEfficiency: 0.85,
    note: 'T-slot / 5-20 outlet',
  }),
  Object.freeze({
    id: '240-15',
    label: '240V · 15A',
    shortLabel: '240V/15A',
    voltage: 240,
    breakerAmps: 15,
    defaultEfficiency: 0.92,
    note: 'Small Level 2 circuit',
  }),
  Object.freeze({
    id: '240-20',
    label: '240V · 20A',
    shortLabel: '240V/20A',
    voltage: 240,
    breakerAmps: 20,
    defaultEfficiency: 0.92,
    note: 'Common Level 2 baseline',
  }),
]);

function finite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number`);
  }
  return value;
}

function positive(value, name) {
  finite(value, name);
  if (value <= 0) throw new RangeError(`${name} must be greater than zero`);
  return value;
}

function nonNegative(value, name) {
  finite(value, name);
  if (value < 0) throw new RangeError(`${name} cannot be negative`);
  return value;
}

function fraction(value, name) {
  finite(value, name);
  if (value <= 0 || value > 1) {
    throw new RangeError(`${name} must be greater than 0 and at most 1`);
  }
  return value;
}

/**
 * Electrical and per-hour performance for one circuit.
 *
 * @param {object} input
 * @param {number} input.voltage              volts (120 or 240)
 * @param {number} input.breakerAmps          breaker rating in amps
 * @param {number} input.efficiency           wall-to-battery fraction, 0–1
 * @param {number} input.miPerKwh             vehicle efficiency, miles per battery kWh
 * @param {number} input.ratePerKwh           tariff rate in $/kWh
 * @param {number} [input.derate=DEFAULT_DERATE] continuous-load fraction
 * @returns {{
 *   continuousAmps: number,
 *   wallKw: number,
 *   batteryKw: number,
 *   kwhPerHourWall: number,
 *   kwhPerHourBattery: number,
 *   milesPerHour: number,
 *   costPerHour: number,
 *   costPerMile: number
 * }}
 */
export function circuitMetrics({
  voltage,
  breakerAmps,
  efficiency,
  miPerKwh,
  ratePerKwh,
  derate = DEFAULT_DERATE,
}) {
  positive(voltage, 'voltage');
  positive(breakerAmps, 'breakerAmps');
  fraction(efficiency, 'efficiency');
  positive(miPerKwh, 'miPerKwh');
  nonNegative(ratePerKwh, 'ratePerKwh');
  fraction(derate, 'derate');

  const continuousAmps = breakerAmps * derate;
  const wallKw = (voltage * continuousAmps) / 1000;
  const batteryKw = wallKw * efficiency;
  const milesPerHour = batteryKw * miPerKwh;
  const costPerHour = wallKw * ratePerKwh;
  const costPerMile = ratePerKwh / (miPerKwh * efficiency);

  return {
    continuousAmps,
    wallKw,
    batteryKw,
    kwhPerHourWall: wallKw,
    kwhPerHourBattery: batteryKw,
    milesPerHour,
    costPerHour,
    costPerMile,
  };
}

/**
 * Energy and miles delivered during a charging session of known duration.
 *
 * @param {object} input
 * @param {number} input.hours          hours plugged in
 * @param {number} input.wallKw         charger draw at the wall
 * @param {number} input.efficiency     wall-to-battery fraction, 0–1
 * @param {number} input.miPerKwh       vehicle efficiency, miles per battery kWh
 * @param {number} input.ratePerKwh    tariff rate in $/kWh
 * @returns {{hours:number, wallKwh:number, batteryKwh:number, miles:number, cost:number}}
 */
export function chargeSession({ hours, wallKw, efficiency, miPerKwh, ratePerKwh }) {
  nonNegative(hours, 'hours');
  positive(wallKw, 'wallKw');
  fraction(efficiency, 'efficiency');
  positive(miPerKwh, 'miPerKwh');
  nonNegative(ratePerKwh, 'ratePerKwh');

  const wallKwh = wallKw * hours;
  const batteryKwh = wallKwh * efficiency;

  return {
    hours,
    wallKwh,
    batteryKwh,
    miles: batteryKwh * miPerKwh,
    cost: wallKwh * ratePerKwh,
  };
}

/**
 * Energy, time, and cost required to replace a day's driving.
 *
 * @param {object} input
 * @param {number} input.miles          miles driven per day
 * @param {number} input.miPerKwh       vehicle efficiency, miles per battery kWh
 * @param {number} input.efficiency     wall-to-battery fraction, 0–1
 * @param {number} input.wallKw         charger draw at the wall
 * @param {number} input.ratePerKwh     tariff rate in $/kWh
 * @returns {{
 *   miles: number,
 *   batteryKwh: number,
 *   wallKwh: number,
 *   hours: number,
 *   costPerDay: number,
 *   costPerMile: number,
 *   costPerMonth: number,
 *   costPerYear: number
 * }}
 */
export function dailyRequirement({ miles, miPerKwh, efficiency, wallKw, ratePerKwh }) {
  nonNegative(miles, 'miles');
  positive(miPerKwh, 'miPerKwh');
  fraction(efficiency, 'efficiency');
  positive(wallKw, 'wallKw');
  nonNegative(ratePerKwh, 'ratePerKwh');

  const batteryKwh = miles / miPerKwh;
  const wallKwh = batteryKwh / efficiency;
  const costPerDay = wallKwh * ratePerKwh;

  return {
    miles,
    batteryKwh,
    wallKwh,
    hours: wallKwh / wallKw,
    costPerDay,
    costPerMile: miles > 0 ? costPerDay / miles : 0,
    costPerMonth: costPerDay * 30,
    costPerYear: costPerDay * 365,
  };
}

/**
 * Fuel cost for the same daily miles in an internal-combustion vehicle.
 *
 * This is fuel only: no maintenance, insurance, depreciation, or registration.
 * The caller supplies the MPG and pump price so the comparison can be adjusted
 * without changing the math.
 *
 * @param {object} input
 * @param {number} input.miles               miles driven per day
 * @param {number} input.mpg                 miles per gallon
 * @param {number} input.gasPricePerGallon   pump price in USD/gallon
 * @returns {{
 *   miles: number,
 *   mpg: number,
 *   gasPricePerGallon: number,
 *   gallonsPerDay: number,
 *   gallonsPerMonth: number,
 *   gallonsPerYear: number,
 *   costPerDay: number,
 *   costPerMile: number,
 *   costPerMonth: number,
 *   costPerYear: number
 * }}
 */
export function iceCost({ miles, mpg, gasPricePerGallon }) {
  nonNegative(miles, 'miles');
  positive(mpg, 'mpg');
  nonNegative(gasPricePerGallon, 'gasPricePerGallon');

  const gallonsPerDay = miles / mpg;
  const costPerDay = gallonsPerDay * gasPricePerGallon;

  return {
    miles,
    mpg,
    gasPricePerGallon,
    gallonsPerDay,
    gallonsPerMonth: gallonsPerDay * 30,
    gallonsPerYear: gallonsPerDay * 365,
    costPerDay,
    costPerMile: miles > 0 ? costPerDay / miles : 0,
    costPerMonth: costPerDay * 30,
    costPerYear: costPerDay * 365,
  };
}
