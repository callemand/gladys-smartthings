// Unit tests for the SmartThings capability <-> Gladys feature mapping.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCommand,
  buildFeatures,
  buildStates,
  getCapabilityIds,
  isLightDevice,
  washerCycleOptions,
} from '../src/devices/capabilities.js';
import { AC_MODE, FEATURE_CODES } from '../src/constants.js';
import {
  BULB_DEVICE,
  BULB_STATUS,
  SENSOR_DEVICE,
  SENSOR_STATUS,
  PLUG_DEVICE,
  WASHER_DEVICE,
  WASHER_STATUS,
  WASHER_STOPPED_STATUS,
} from './fixtures.js';

// Minimal external-ids helper mirroring gladys.externalIds().
const idsFor = (deviceId) => ({
  device: `ext:test:device:${deviceId}`,
  feature: (code) => `ext:test:device:${deviceId}:${code}`,
});

test('getCapabilityIds reads the main component capabilities', () => {
  const capabilities = getCapabilityIds(BULB_DEVICE);
  assert.ok(capabilities.has('switch'));
  assert.ok(capabilities.has('colorControl'));
  assert.equal(capabilities.has('lock'), false);
});

test('isLightDevice detects a bulb via color capabilities', () => {
  assert.equal(isLightDevice(BULB_DEVICE), true);
  assert.equal(isLightDevice(PLUG_DEVICE), false);
  assert.equal(isLightDevice(SENSOR_DEVICE), false);
});

test('buildFeatures maps a bulb to the LIGHT category', () => {
  const features = buildFeatures(idsFor('bulb-1'), BULB_DEVICE);
  assert.deepEqual(
    features.map((f) => f.external_id.split(':').pop()),
    [
      FEATURE_CODES.SWITCH,
      FEATURE_CODES.BRIGHTNESS,
      FEATURE_CODES.HUE,
      FEATURE_CODES.SATURATION,
      FEATURE_CODES.COLOR_TEMPERATURE,
    ],
  );
  const power = features.find((f) => f.external_id.endsWith(`:${FEATURE_CODES.SWITCH}`));
  assert.equal(power.category, 'light');
  assert.equal(power.type, 'binary');
  assert.equal(power.read_only, false);
  assert.equal(power.has_feedback, true);

  const brightness = features.find((f) => f.external_id.endsWith(`:${FEATURE_CODES.BRIGHTNESS}`));
  assert.equal(brightness.category, 'light');
  assert.equal(brightness.type, 'brightness');
});

test('buildFeatures maps a plug switch to the SWITCH category and read-only meters', () => {
  const features = buildFeatures(idsFor('plug-1'), PLUG_DEVICE);
  const power = features.find((f) => f.external_id.endsWith(`:${FEATURE_CODES.SWITCH}`));
  assert.equal(power.category, 'switch');
  assert.equal(power.type, 'binary');

  const powerMeter = features.find((f) => f.external_id.endsWith(`:${FEATURE_CODES.POWER}`));
  assert.equal(powerMeter.category, 'energy-sensor');
  assert.equal(powerMeter.type, 'power');
  assert.equal(powerMeter.read_only, true);
  assert.equal(powerMeter.keep_history, true);
});

test('buildFeatures skips a device with no supported capability', () => {
  const features = buildFeatures(idsFor('hub-1'), {
    deviceId: 'hub-1',
    components: [{ id: 'main', capabilities: [{ id: 'bridge' }] }],
  });
  assert.equal(features.length, 0);
});

test('buildStates reads a bulb status', () => {
  const states = buildStates(idsFor('bulb-1'), BULB_STATUS);
  assert.deepEqual(states, [
    { device_feature_external_id: 'ext:test:device:bulb-1:switch', state: 1 },
    { device_feature_external_id: 'ext:test:device:bulb-1:brightness', state: 80 },
    { device_feature_external_id: 'ext:test:device:bulb-1:hue', state: 30 },
    { device_feature_external_id: 'ext:test:device:bulb-1:saturation', state: 60 },
    { device_feature_external_id: 'ext:test:device:bulb-1:color-temperature', state: 2700 },
  ]);
});

test('buildStates converts a Fahrenheit temperature to Celsius', () => {
  const states = buildStates(idsFor('sensor-1'), SENSOR_STATUS);
  const temperature = states.find((s) => s.device_feature_external_id.endsWith(':temperature'));
  assert.equal(temperature.state, 21.1); // 70°F -> 21.1°C
  const contact = states.find((s) => s.device_feature_external_id.endsWith(':contact'));
  assert.equal(contact.state, 1); // open
});

test('a Samsung washer maps switch, power (nested), child lock and the washer features', () => {
  const ids = idsFor('washer-1');
  const features = buildFeatures(ids, WASHER_DEVICE);
  // The cumulative `energy` sub-field is intentionally not exposed: only the
  // instantaneous power is mapped from powerConsumptionReport.
  assert.deepEqual(
    features.map((f) => f.external_id.split(':').pop()),
    [
      FEATURE_CODES.SWITCH,
      FEATURE_CODES.POWER,
      FEATURE_CODES.CHILD_LOCK,
      FEATURE_CODES.WASHER_MACHINE_STATE,
      FEATURE_CODES.WASHER_JOB_STATE,
      FEATURE_CODES.WASHER_REMAINING_TIME,
      FEATURE_CODES.REMOTE_CONTROL,
    ],
  );
  // A washer is not a light: the switch stays in the SWITCH category.
  assert.equal(features[0].category, 'switch');

  // Each feature carries an explicit selector based on its globally-unique
  // external_id (not the human name), so two features named "Power" cannot
  // collide on the global t_device_feature.selector constraint.
  const selectors = features.map((f) => f.selector);
  assert.deepEqual(
    selectors,
    features.map((f) => f.external_id),
  );
  assert.equal(new Set(selectors).size, selectors.length, 'selectors are unique');

  const states = buildStates(ids, WASHER_STATUS);
  const power = states.find((s) => s.device_feature_external_id.endsWith(':power'));
  assert.equal(power.state, 12); // W, read from the nested powerConsumption object
  // No cumulative energy feature is published.
  assert.equal(
    states.some((s) => s.device_feature_external_id.endsWith(':energy')),
    false,
  );
  const childLock = states.find((s) => s.device_feature_external_id.endsWith(':child-lock'));
  assert.equal(childLock.state, 0); // unlocked
});

test('the washer machine state is a controllable select, the cycle step a read-only one', () => {
  const features = buildFeatures(idsFor('washer-1'), WASHER_DEVICE);
  const byCode = (code) => features.find((f) => f.external_id.endsWith(`:${code}`));

  const machineState = byCode(FEATURE_CODES.WASHER_MACHINE_STATE);
  assert.equal(machineState.category, 'text');
  assert.equal(machineState.type, 'select');
  assert.equal(machineState.read_only, false);
  assert.equal(machineState.has_feedback, true);
  assert.deepEqual(
    machineState.supported_options.map((o) => o.value),
    ['run', 'pause', 'stop'],
  );
  // No range for a select, but Gladys requires min / max (NOT NULL).
  assert.equal(machineState.min, 0);
  assert.equal(machineState.max, 0);

  const jobState = byCode(FEATURE_CODES.WASHER_JOB_STATE);
  assert.equal(jobState.type, 'select');
  assert.equal(jobState.read_only, true);
  assert.ok(jobState.supported_options.some((o) => o.value === 'rinse' && o.label === 'Rinse'));

  const remaining = byCode(FEATURE_CODES.WASHER_REMAINING_TIME);
  assert.equal(remaining.category, 'duration');
  assert.equal(remaining.type, 'integer');
  assert.equal(remaining.unit, 'minutes');
  assert.equal(remaining.read_only, true);

  const remote = byCode(FEATURE_CODES.REMOTE_CONTROL);
  assert.equal(remote.read_only, true);
  assert.deepEqual(
    remote.supported_options.map((o) => o.value),
    ['true', 'false'],
  );
});

test('buildStates publishes the washer selects as text states and the remaining time', () => {
  const states = buildStates(idsFor('washer-1'), WASHER_STATUS);
  const byCode = (code) => states.find((s) => s.device_feature_external_id.endsWith(`:${code}`));

  assert.deepEqual(byCode(FEATURE_CODES.WASHER_MACHINE_STATE), {
    device_feature_external_id: `ext:test:device:washer-1:${FEATURE_CODES.WASHER_MACHINE_STATE}`,
    text: 'run',
  });
  assert.equal(byCode(FEATURE_CODES.WASHER_JOB_STATE).text, 'rinse');
  assert.equal(byCode(FEATURE_CODES.REMOTE_CONTROL).text, 'true');
  // Samsung remainingTime (minutes) wins over the completion date.
  const remaining = byCode(FEATURE_CODES.WASHER_REMAINING_TIME);
  assert.equal(remaining.state, 37);
  assert.equal(remaining.text, undefined);
});

test('a stopped washer reports no remaining time (real Samsung payload)', () => {
  const states = buildStates(idsFor('washer-1'), WASHER_STOPPED_STATUS);
  const byCode = (code) => states.find((s) => s.device_feature_external_id.endsWith(`:${code}`));
  assert.equal(byCode(FEATURE_CODES.WASHER_MACHINE_STATE).text, 'stop');
  assert.equal(byCode(FEATURE_CODES.WASHER_JOB_STATE).text, 'none');
  assert.equal(byCode(FEATURE_CODES.REMOTE_CONTROL).text, 'false');
  // remainingTime says 170 min (the selected cycle), but nothing is running.
  assert.equal(byCode(FEATURE_CODES.WASHER_REMAINING_TIME).state, 0);
});

test('a paused washer keeps its remaining time', () => {
  const status = structuredClone(WASHER_STATUS);
  status.components.main['samsungce.washerOperatingState'].operatingState.value = 'paused';
  const states = buildStates(idsFor('washer-1'), status);
  const remaining = states.find((s) =>
    s.device_feature_external_id.endsWith(`:${FEATURE_CODES.WASHER_REMAINING_TIME}`),
  );
  assert.equal(remaining.state, 37);
});

test('every published feature has a numeric min and max (NOT NULL in Gladys)', () => {
  const devices = [
    [BULB_DEVICE, undefined],
    [SENSOR_DEVICE, undefined],
    [PLUG_DEVICE, undefined],
    [WASHER_DEVICE, WASHER_STOPPED_STATUS],
  ];
  for (const [device, status] of devices) {
    for (const feature of buildFeatures(idsFor(device.deviceId), device, status)) {
      assert.equal(typeof feature.min, 'number', `${feature.external_id} min`);
      assert.equal(typeof feature.max, 'number', `${feature.external_id} max`);
    }
  }
});

test('washerCycleOptions names the cycles of a real washer (Table_02)', () => {
  const options = washerCycleOptions(WASHER_STOPPED_STATUS);
  assert.equal(options.length, 22);
  assert.deepEqual(options[0], { value: 'Table_02_Course_1C', label: 'Eco 40-60' });
  const label = (code) => options.find((o) => o.value === `Table_02_Course_${code}`).label;
  assert.equal(label('1B'), 'Cotton');
  assert.equal(label('24'), 'Bedding');
  assert.equal(label('33'), 'Towels');
  assert.equal(label('3A'), 'Drum Clean');
  // Without a status (or without the capability), no option.
  assert.deepEqual(washerCycleOptions(undefined), []);
  assert.deepEqual(washerCycleOptions(WASHER_STATUS), []);
});

test('washerCycleOptions falls back to the code for an unknown table, and reads string lists', () => {
  const status = {
    components: {
      main: {
        'samsungce.washerCycle': {
          // No referenceTable: the table comes from the current value.
          washerCycle: { value: 'Table_09_Course_1c' },
          supportedCycles: { value: ['1c', '2A', '2A', 'bogus value'] },
        },
      },
    },
  };
  assert.deepEqual(washerCycleOptions(status), [
    { value: 'Table_09_Course_1C', label: 'Course 1C' },
    { value: 'Table_09_Course_2A', label: 'Course 2A' },
  ]);
});

test('the washer cycle is a select built from the status, published as a text state', () => {
  const ids = idsFor('washer-1');
  // Without the status (no cycles known), the feature is not created.
  assert.equal(
    buildFeatures(ids, WASHER_DEVICE).some((f) => f.external_id.endsWith(':washer-cycle')),
    false,
  );
  const cycle = buildFeatures(ids, WASHER_DEVICE, WASHER_STOPPED_STATUS).find((f) =>
    f.external_id.endsWith(`:${FEATURE_CODES.WASHER_CYCLE}`),
  );
  assert.equal(cycle.category, 'text');
  assert.equal(cycle.type, 'select');
  assert.equal(cycle.read_only, false);
  assert.equal(cycle.supported_options.length, 22);

  const state = buildStates(ids, WASHER_STOPPED_STATUS).find((s) =>
    s.device_feature_external_id.endsWith(`:${FEATURE_CODES.WASHER_CYCLE}`),
  );
  assert.equal(state.text, 'Table_02_Course_1C');
});

test('buildCommand sends the cycle without its reference table (Course_<code>)', () => {
  assert.deepEqual(buildCommand(FEATURE_CODES.WASHER_CYCLE, 'Table_02_Course_1b'), {
    capability: 'samsungce.washerCycle',
    command: 'setWasherCycle',
    arguments: ['Course_1B'],
  });
  assert.equal(buildCommand(FEATURE_CODES.WASHER_CYCLE, 'Eco 40-60'), null);
  assert.equal(buildCommand(FEATURE_CODES.WASHER_CYCLE, 3), null);
});

test('without the Samsung remaining time, it is computed from the completion date', () => {
  const status = {
    components: {
      main: {
        washerOperatingState: {
          machineState: { value: 'run' },
          completionTime: { value: '2026-12-03T10:42:00Z' },
        },
      },
    },
  };
  const now = Date.parse('2026-12-03T10:00:30Z');
  const states = buildStates(idsFor('washer-2'), status, { now });
  const remaining = states.find((s) =>
    s.device_feature_external_id.endsWith(`:${FEATURE_CODES.WASHER_REMAINING_TIME}`),
  );
  assert.equal(remaining.state, 42); // 41.5 min, rounded up

  // A stopped machine has no remaining time, whatever the completion date.
  const stopped = structuredClone(status);
  stopped.components.main.washerOperatingState.machineState.value = 'stop';
  assert.equal(
    buildStates(idsFor('washer-2'), stopped, { now }).find((s) =>
      s.device_feature_external_id.endsWith(`:${FEATURE_CODES.WASHER_REMAINING_TIME}`),
    ).state,
    0,
  );

  // A past completion date means the cycle is over: 0, never negative.
  const after = buildStates(idsFor('washer-2'), status, {
    now: Date.parse('2026-12-03T12:00:00Z'),
  });
  assert.equal(
    after.find((s) =>
      s.device_feature_external_id.endsWith(`:${FEATURE_CODES.WASHER_REMAINING_TIME}`),
    ).state,
    0,
  );
});

test('an unknown machine state publishes no state, an unknown step publishes "unknown"', () => {
  const status = {
    components: {
      main: {
        washerOperatingState: {
          machineState: { value: 'somethingNew' },
          washerJobState: { value: 'somethingNew' },
        },
      },
    },
  };
  // The step is not left on its previous value: it becomes "unknown".
  assert.deepEqual(buildStates(idsFor('washer-3'), status), [
    {
      device_feature_external_id: `ext:test:device:washer-3:${FEATURE_CODES.WASHER_JOB_STATE}`,
      text: 'unknown',
    },
  ]);
  // The AI steps of recent Samsung washers are known.
  status.components.main.washerOperatingState.washerJobState.value = 'aIWash';
  assert.equal(buildStates(idsFor('washer-3'), status)[0].text, 'aIWash');
});

test('a paused cycle without the Samsung remaining time publishes no new remaining time', () => {
  const status = {
    components: {
      main: {
        washerOperatingState: {
          machineState: { value: 'pause' },
          completionTime: { value: '2026-12-03T10:42:00Z' },
        },
      },
    },
  };
  // Hours after the pause, the frozen completion date would say 0 min.
  const states = buildStates(idsFor('washer-4'), status, {
    now: Date.parse('2026-12-03T14:00:00Z'),
  });
  assert.equal(
    states.some((s) =>
      s.device_feature_external_id.endsWith(`:${FEATURE_CODES.WASHER_REMAINING_TIME}`),
    ),
    false,
  );
});

test('washerCycleOptions adds the cycle in use when the machine does not list it', () => {
  const status = structuredClone(WASHER_STOPPED_STATUS);
  status.components.main['samsungce.washerCycle'].washerCycle.value = 'Table_02_Course_87';
  const options = washerCycleOptions(status);
  assert.equal(options.length, 23);
  assert.deepEqual(options.at(-1), { value: 'Table_02_Course_87', label: 'Download' });
  // Already listed: not added twice.
  assert.equal(washerCycleOptions(WASHER_STOPPED_STATUS).length, 22);
});

test('buildCommand maps the washer machine state to setMachineState', () => {
  assert.deepEqual(buildCommand(FEATURE_CODES.WASHER_MACHINE_STATE, 'pause'), {
    capability: 'washerOperatingState',
    command: 'setMachineState',
    arguments: ['pause'],
  });
  // Not one of the options, or a read-only washer feature: no command.
  assert.equal(buildCommand(FEATURE_CODES.WASHER_MACHINE_STATE, 'explode'), null);
  assert.equal(buildCommand(FEATURE_CODES.WASHER_JOB_STATE, 'rinse'), null);
  assert.equal(buildCommand(FEATURE_CODES.WASHER_REMAINING_TIME, 10), null);
  assert.equal(buildCommand(FEATURE_CODES.REMOTE_CONTROL, 'true'), null);
});

test('an air-quality device maps dust (PM2.5/PM10) and atmospheric pressure', () => {
  const ids = idsFor('air-1');
  const device = {
    deviceId: 'air-1',
    label: 'Air monitor',
    components: [
      {
        id: 'main',
        capabilities: [
          { id: 'dustSensor' },
          { id: 'atmosphericPressureMeasurement' },
          { id: 'carbonDioxideMeasurement' },
        ],
      },
    ],
  };
  const status = {
    components: {
      main: {
        dustSensor: { fineDustLevel: { value: 12, unit: 'μg/m^3' }, dustLevel: { value: 20 } },
        atmosphericPressureMeasurement: { atmosphericPressure: { value: 1013, unit: 'hPa' } },
        carbonDioxideMeasurement: { carbonDioxide: { value: 640, unit: 'ppm' } },
      },
    },
  };
  const codes = buildFeatures(ids, device).map((f) => f.external_id.split(':').pop());
  assert.deepEqual(codes, [FEATURE_CODES.CO2, FEATURE_CODES.PM25, FEATURE_CODES.PM10, 'pressure']);

  const states = buildStates(ids, status);
  const byCode = Object.fromEntries(
    states.map((s) => [s.device_feature_external_id.split(':').pop(), s.state]),
  );
  assert.equal(byCode.pm25, 12);
  assert.equal(byCode.pm10, 20);
  assert.equal(byCode.pressure, 1013);
  assert.equal(byCode.co2, 640);
});

test('buildStates skips capabilities absent from the status', () => {
  const states = buildStates(idsFor('bulb-1'), {
    components: { main: { switch: { switch: { value: 'off' } } } },
  });
  assert.deepEqual(states, [
    { device_feature_external_id: 'ext:test:device:bulb-1:switch', state: 0 },
  ]);
});

test('buildCommand maps controllable features to SmartThings commands', () => {
  assert.deepEqual(buildCommand(FEATURE_CODES.SWITCH, 1), {
    capability: 'switch',
    command: 'on',
    arguments: [],
  });
  assert.deepEqual(buildCommand(FEATURE_CODES.SWITCH, 0), {
    capability: 'switch',
    command: 'off',
    arguments: [],
  });
  assert.deepEqual(buildCommand(FEATURE_CODES.BRIGHTNESS, 55), {
    capability: 'switchLevel',
    command: 'setLevel',
    arguments: [55],
  });
  assert.deepEqual(buildCommand(FEATURE_CODES.LOCK, 1), {
    capability: 'lock',
    command: 'lock',
    arguments: [],
  });
  assert.deepEqual(buildCommand(FEATURE_CODES.THERMOSTAT_MODE, AC_MODE.COOLING), {
    capability: 'thermostatMode',
    command: 'setThermostatMode',
    arguments: ['cool'],
  });
});

test('buildCommand clamps a brightness out of range', () => {
  assert.deepEqual(buildCommand(FEATURE_CODES.BRIGHTNESS, 150).arguments, [100]);
  assert.deepEqual(buildCommand(FEATURE_CODES.BRIGHTNESS, -10).arguments, [0]);
});

test('buildCommand returns null for a read-only or unknown feature', () => {
  assert.equal(buildCommand(FEATURE_CODES.TEMPERATURE, 20), null);
  assert.equal(buildCommand('does-not-exist', 1), null);
});
