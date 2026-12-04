// Unit tests for the washer dashboard widget (content + actions).

import test from 'node:test';
import assert from 'node:assert/strict';

import { validateWidgetContent } from '@gladysassistant/integration-sdk';

import {
  WASHER_WIDGET_ACTIONS,
  WASHER_WIDGET_TTL_ACTIVE_SECONDS,
  WASHER_WIDGET_TTL_IDLE_SECONDS,
  buildWasherWidgetCommand,
  buildWasherWidgetContent,
  isRemoteControlEnabled,
  washerPhase,
} from '../src/devices/washerWidget.js';
import { PLUG_STATUS, WASHER_STATUS, WASHER_STOPPED_STATUS } from './fixtures.js';

const clone = (value) => structuredClone(value);
const byType = (content, type) => content.components.filter((c) => c.type === type);
const buttonKeys = (content) => byType(content, 'button').map((b) => b.action.key);
const statusValue = (content, en) =>
  byType(content, 'status')[0].items.find((item) => item.label.en === en)?.value;

// The real stopped washer, with "Smart Control" turned on.
function readyStatus() {
  const status = clone(WASHER_STOPPED_STATUS);
  status.components.main.remoteControlStatus.remoteControlEnabled.value = 'true';
  return status;
}

function pausedStatus() {
  const status = clone(WASHER_STATUS);
  status.components.main['samsungce.washerOperatingState'].operatingState.value = 'paused';
  status.components.main.washerOperatingState.machineState.value = 'pause';
  return status;
}

test('washerPhase reads the Samsung operating state, else the machine state', () => {
  assert.equal(washerPhase(WASHER_STATUS), 'running');
  assert.equal(washerPhase(pausedStatus()), 'paused');
  assert.equal(washerPhase(WASHER_STOPPED_STATUS), 'ready');
  const standard = clone(WASHER_STATUS);
  delete standard.components.main['samsungce.washerOperatingState'];
  assert.equal(washerPhase(standard), 'running');
  standard.components.main.washerOperatingState.machineState.value = 'pause';
  assert.equal(washerPhase(standard), 'paused');
  standard.components.main.washerOperatingState.machineState.value = 'stop';
  assert.equal(washerPhase(standard), 'ready');
  assert.equal(washerPhase(PLUG_STATUS), null);
});

test('the remote control is considered enabled when the washer does not report it', () => {
  assert.equal(isRemoteControlEnabled(WASHER_STATUS), true);
  assert.equal(isRemoteControlEnabled(WASHER_STOPPED_STATUS), false);
  const status = clone(WASHER_STATUS);
  delete status.components.main.remoteControlStatus;
  assert.equal(isRemoteControlEnabled(status), true);
});

test('a running washer shows its step, remaining time, progress, Pause and Stop', () => {
  const content = buildWasherWidgetContent(WASHER_STATUS, { language: 'fr' });
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(content.ttl_seconds, WASHER_WIDGET_TTL_ACTIVE_SECONDS);
  const [remaining] = byType(content, 'value');
  assert.equal(remaining.value, 37);
  assert.equal(remaining.unit, 'min');
  assert.equal(byType(content, 'gauge')[0].value, 61);
  assert.equal(statusValue(content, 'State'), 'En marche · Rinçage');
  assert.equal(statusValue(content, 'Temperature'), '40 °C');
  assert.equal(statusValue(content, 'Spin'), '1400 rpm');
  assert.equal(statusValue(content, 'Rinses'), '2');
  assert.equal(statusValue(content, 'Remote control'), 'Activé');
  assert.deepEqual(buttonKeys(content), [WASHER_WIDGET_ACTIONS.PAUSE, WASHER_WIDGET_ACTIONS.STOP]);
  const stop = byType(content, 'button')[1];
  assert.equal(stop.style, 'danger');
  assert.equal(stop.action.confirm, true);
});

test('a paused washer offers Resume and Stop', () => {
  const content = buildWasherWidgetContent(pausedStatus());
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(statusValue(content, 'State'), 'Paused · Rinse');
  assert.deepEqual(buttonKeys(content), [WASHER_WIDGET_ACTIONS.START, WASHER_WIDGET_ACTIONS.STOP]);
  assert.equal(byType(content, 'button')[0].label.en, 'Resume');
});

test('a ready washer shows its program, 0 min left, Start and the program form', () => {
  const content = buildWasherWidgetContent(readyStatus(), { language: 'en' });
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(content.ttl_seconds, WASHER_WIDGET_TTL_IDLE_SECONDS);
  const [heading] = byType(content, 'text');
  assert.equal(heading.variant, 'heading');
  assert.equal(heading.text, 'Eco 40-60');
  // Samsung reports the length of the selected cycle while stopped: not a
  // remaining time, and no progress either.
  assert.equal(byType(content, 'value')[0].value, 0);
  assert.equal(byType(content, 'gauge')[0].value, 0);
  assert.equal(statusValue(content, 'State'), 'Ready');
  assert.deepEqual(buttonKeys(content), [WASHER_WIDGET_ACTIONS.START, WASHER_WIDGET_ACTIONS.CYCLE]);
  const [field] = byType(content, 'button')[1].action.fields;
  assert.equal(field.type, 'select');
  assert.equal(field.default, 'Table_02_Course_1C');
  assert.equal(field.options.length, 22);
  assert.deepEqual(field.options.find((o) => o.value === 'Table_02_Course_1B').label, {
    en: 'Cotton',
  });
});

test('without Smart Control, the washer shows how to enable it instead of buttons', () => {
  const content = buildWasherWidgetContent(WASHER_STOPPED_STATUS, { language: 'fr' });
  assert.deepEqual(validateWidgetContent(content), []);
  assert.deepEqual(buttonKeys(content), []);
  const body = byType(content, 'text').find((t) => t.variant === 'body');
  assert.match(body.text.fr, /Smart Control/);
  assert.equal(statusValue(content, 'Remote control'), 'Désactivé');
  assert.equal(byType(content, 'status')[0].items.at(-1).color, 'warning');
});

test('a device that is not a washer gets an explanation, not an error', () => {
  const content = buildWasherWidgetContent(PLUG_STATUS);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.deepEqual(
    content.components.map((c) => c.type),
    ['text'],
  );
});

test('the widget actions map to the SmartThings washer commands', () => {
  assert.deepEqual(buildWasherWidgetCommand('start'), {
    capability: 'washerOperatingState',
    command: 'setMachineState',
    arguments: ['run'],
  });
  assert.deepEqual(buildWasherWidgetCommand('pause').arguments, ['pause']);
  assert.deepEqual(buildWasherWidgetCommand('stop').arguments, ['stop']);
  assert.deepEqual(buildWasherWidgetCommand('cycle', { cycle: 'Table_02_Course_1B' }), {
    capability: 'samsungce.washerCycle',
    command: 'setWasherCycle',
    arguments: ['Course_1B'],
  });
  assert.throws(() => buildWasherWidgetCommand('cycle', { cycle: 'nope' }), /Unknown washer/);
  assert.throws(() => buildWasherWidgetCommand('cycle'), /Unknown washer/);
  assert.throws(() => buildWasherWidgetCommand('explode'), /Unknown washer/);
});
