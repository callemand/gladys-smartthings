// -----------------------------------------------------------------------------
// Washer dashboard widget (SDK >= 0.14 "dashboard widgets", Gladys >= 5.2.0 for
// the program form behind a button).
//
// One card per washer, built from a fresh SmartThings status:
//   - the program as heading;
//   - the remaining time and the progress tiles;
//   - the state with the cycle step, the program settings (temperature, spin,
//     rinses) and the remote control state as a status list;
//   - the buttons the machine accepts in its current state: Start + Program
//     when it is ready, Pause + Stop while it runs, Resume + Stop while it is
//     paused. None while "Smart Control" is off: the machine would refuse them,
//     a sentence says how to enable it instead.
//
// The buttons are widget actions (onWidgetAction), not device-feature buttons:
// the machine state and the program are text features, and a device-feature
// button only sends a number.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';

import { FEATURE_CODES, MAIN_COMPONENT } from '../constants.js';
import { buildCommand, buildStates, washerCycleOptions } from './capabilities.js';

export const WASHER_WIDGET_KEY = 'washer';

// The widget actions: the key is the action key of the button; `state` is the
// machine state sent (setMachineState), `cycle` takes the program chosen in the
// form of the button.
export const WASHER_WIDGET_ACTIONS = {
  START: 'start',
  PAUSE: 'pause',
  STOP: 'stop',
  CYCLE: 'cycle',
};
const MACHINE_STATE_BY_ACTION = {
  [WASHER_WIDGET_ACTIONS.START]: 'run',
  [WASHER_WIDGET_ACTIONS.PAUSE]: 'pause',
  [WASHER_WIDGET_ACTIONS.STOP]: 'stop',
};

// The content is re-pulled at this pace (the core caches it in between): a
// running cycle moves every minute, an idle machine rarely.
export const WASHER_WIDGET_TTL_ACTIVE_SECONDS = 30;
export const WASHER_WIDGET_TTL_IDLE_SECONDS = 300;

const DEFAULT_LANGUAGE = 'en';

function localized(texts, language) {
  return texts[language] || texts[DEFAULT_LANGUAGE];
}

const T = {
  state: { en: 'State', fr: 'État', de: 'Status', es: 'Estado' },
  ready: { en: 'Ready', fr: 'Prête', de: 'Bereit', es: 'Lista' },
  running: { en: 'Running', fr: 'En marche', de: 'Läuft', es: 'En marcha' },
  paused: { en: 'Paused', fr: 'En pause', de: 'Pausiert', es: 'En pausa' },
  remaining: { en: 'Remaining', fr: 'Restant', de: 'Restzeit', es: 'Restante' },
  progress: { en: 'Progress', fr: 'Progression', de: 'Fortschritt', es: 'Progreso' },
  temperature: { en: 'Temperature', fr: 'Température', de: 'Temperatur', es: 'Temperatura' },
  spin: { en: 'Spin', fr: 'Essorage', de: 'Schleudern', es: 'Centrifugado' },
  rinses: { en: 'Rinses', fr: 'Rinçages', de: 'Spülgänge', es: 'Aclarados' },
  remoteControl: {
    en: 'Remote control',
    fr: 'Contrôle à distance',
    de: 'Fernsteuerung',
    es: 'Control remoto',
  },
  enabled: { en: 'Enabled', fr: 'Activé', de: 'Aktiv', es: 'Activado' },
  disabled: { en: 'Disabled', fr: 'Désactivé', de: 'Deaktiviert', es: 'Desactivado' },
  cold: { en: 'Cold', fr: 'Froid', de: 'Kalt', es: 'Frío' },
  noSpin: { en: 'No spin', fr: 'Sans essorage', de: 'Ohne', es: 'Sin centrifugado' },
  rinseHold: { en: 'Rinse hold', fr: 'Arrêt cuve pleine', de: 'Spülstopp', es: 'Retener aclarado' },
  start: { en: 'Start', fr: 'Démarrer', de: 'Starten', es: 'Iniciar' },
  resume: { en: 'Resume', fr: 'Reprendre', de: 'Fortsetzen', es: 'Reanudar' },
  pause: { en: 'Pause', fr: 'Pause', de: 'Pause', es: 'Pausa' },
  stop: { en: 'Stop', fr: 'Arrêter', de: 'Stopp', es: 'Detener' },
  program: { en: 'Program', fr: 'Programme', de: 'Programm', es: 'Programa' },
  enableRemote: {
    en: 'Turn on "Smart Control" on the washer to control it from Gladys.',
    fr: 'Activez le « Smart Control » sur la machine pour la piloter depuis Gladys.',
    de: 'Aktivieren Sie „Smart Control“ an der Maschine, um sie über Gladys zu steuern.',
    es: 'Active «Smart Control» en la lavadora para controlarla desde Gladys.',
  },
  notAWasher: {
    en: 'This device is not a washer: choose a washer in the widget settings.',
    fr: "Cet appareil n'est pas un lave-linge : choisissez un lave-linge dans les réglages du widget.",
    de: 'Dieses Gerät ist keine Waschmaschine: Wählen Sie eine in den Widget-Einstellungen.',
    es: 'Este dispositivo no es una lavadora: elija una en los ajustes del widget.',
  },
};

// The cycle steps, by washerJobState value (the labels of the "Cycle step"
// feature, in every language).
const JOB_STATES = {
  weightSensing: { en: 'Weight sensing', fr: 'Pesée', de: 'Beladungserkennung', es: 'Pesaje' },
  delayWash: {
    en: 'Delayed start',
    fr: 'Départ différé',
    de: 'Startzeitvorwahl',
    es: 'Inicio diferido',
  },
  preWash: { en: 'Pre-wash', fr: 'Prélavage', de: 'Vorwäsche', es: 'Prelavado' },
  wash: { en: 'Wash', fr: 'Lavage', de: 'Waschen', es: 'Lavado' },
  rinse: { en: 'Rinse', fr: 'Rinçage', de: 'Spülen', es: 'Aclarado' },
  spin: { en: 'Spin', fr: 'Essorage', de: 'Schleudern', es: 'Centrifugado' },
  drying: { en: 'Drying', fr: 'Séchage', de: 'Trocknen', es: 'Secado' },
  cooling: { en: 'Cooling', fr: 'Refroidissement', de: 'Abkühlen', es: 'Enfriamiento' },
  airWash: { en: 'Air wash', fr: 'Lavage à air', de: 'Luftwäsche', es: 'Lavado con aire' },
  wrinklePrevent: {
    en: 'Wrinkle prevent',
    fr: 'Anti-froissage',
    de: 'Knitterschutz',
    es: 'Antiarrugas',
  },
  freezeProtection: { en: 'Freeze protection', fr: 'Hors-gel', de: 'Frostschutz', es: 'Antihielo' },
  finish: { en: 'Finished', fr: 'Terminé', de: 'Fertig', es: 'Terminado' },
  aIWash: { en: 'AI wash', fr: 'Lavage IA', de: 'KI-Waschen', es: 'Lavado IA' },
  aIRinse: { en: 'AI rinse', fr: 'Rinçage IA', de: 'KI-Spülen', es: 'Aclarado IA' },
  aISpin: { en: 'AI spin', fr: 'Essorage IA', de: 'KI-Schleudern', es: 'Centrifugado IA' },
};

/**
 * Read the value of a capability attribute of the main component.
 * @returns {*} the value, or undefined
 */
function attributeValue(status, capability, attribute) {
  const main = (status && status.components && status.components[MAIN_COMPONENT]) || {};
  const attr = main[capability] && main[capability][attribute];
  return attr && attr.value !== null ? attr.value : undefined;
}

/**
 * The phase of a washer: ready, running or paused (the Samsung operatingState
 * when present, else the standard machineState), or null when the status is
 * not a washer one.
 * @param {object} status the device status
 * @returns {'ready'|'running'|'paused'|null}
 */
export function washerPhase(status) {
  const operatingState = attributeValue(status, 'samsungce.washerOperatingState', 'operatingState');
  if (operatingState === 'running' || operatingState === 'paused') {
    return operatingState;
  }
  if (operatingState) {
    return 'ready';
  }
  const machineState = attributeValue(status, 'washerOperatingState', 'machineState');
  if (machineState === 'run') return 'running';
  if (machineState === 'pause') return 'paused';
  if (machineState) return 'ready';
  return null;
}

/**
 * Whether the washer accepts commands from the cloud ("Smart Control"):
 * considered enabled when the machine does not report it.
 * @param {object} status the device status
 * @returns {boolean}
 */
export function isRemoteControlEnabled(status) {
  const value = attributeValue(status, 'remoteControlStatus', 'remoteControlEnabled');
  return value === undefined || String(value) === 'true';
}

function temperatureText(value, language) {
  if (value === undefined || value === 'none') return null;
  if (value === 'cold') return localized(T.cold, language);
  return /^\d+$/.test(String(value)) ? `${value} °C` : String(value);
}

function spinText(value, language) {
  if (value === undefined || value === 'none') return null;
  if (value === 'noSpin') return localized(T.noSpin, language);
  if (value === 'rinseHold') return localized(T.rinseHold, language);
  return /^\d+$/.test(String(value)) ? `${value} rpm` : String(value);
}

function button(label, key, extra = {}) {
  return { type: 'button', label, ...extra, action: { key, ...extra.action } };
}

/**
 * Build the washer widget content from its SmartThings status.
 * @param {object} status the SmartThings device status
 * @param {object} [options]
 * @param {string} [options.language] the Gladys user language
 * @param {number} [options.now] the current time, in ms (for testing)
 * @returns {object} a WidgetContent
 */
export function buildWasherWidgetContent(
  status,
  { language = DEFAULT_LANGUAGE, now = Date.now() } = {},
) {
  const phase = washerPhase(status);
  if (!phase) {
    return {
      ttl_seconds: WASHER_WIDGET_TTL_IDLE_SECONDS,
      components: [{ type: 'text', variant: 'body', text: T.notAWasher }],
    };
  }

  // The values of the device features, computed as they are published (the
  // remaining time is 0 when no cycle runs, the program is a select value).
  const byCode = new Map(
    buildStates({ feature: (code) => code }, status, { now }).map((s) => [
      s.device_feature_external_id,
      s.text ?? s.state,
    ]),
  );
  const cycles = washerCycleOptions(status);
  const cycleValue = byCode.get(FEATURE_CODES.WASHER_CYCLE);
  const cycle = cycles.find((option) => option.value === cycleValue);
  const active = phase !== 'ready';
  const remote = isRemoteControlEnabled(status);

  const components = [];
  if (cycle) {
    components.push({ type: 'text', variant: 'heading', text: cycle.label });
  }
  const jobState = byCode.get(FEATURE_CODES.WASHER_JOB_STATE);
  const step =
    active && JOB_STATES[jobState] ? ` · ${localized(JOB_STATES[jobState], language)}` : '';

  // Tiles: the remaining time, and the progress while a cycle runs.
  const remaining = byCode.get(FEATURE_CODES.WASHER_REMAINING_TIME);
  if (remaining !== undefined) {
    components.push({
      type: 'value',
      label: T.remaining,
      value: remaining,
      unit: 'min',
      icon: 'clock',
      color: active ? WIDGET_COLORS.PRIMARY : WIDGET_COLORS.NEUTRAL,
    });
  }
  const progress = Number(attributeValue(status, 'samsungce.washerOperatingState', 'progress'));
  if (Number.isFinite(progress)) {
    components.push({
      type: 'gauge',
      label: T.progress,
      value: active ? Math.min(100, Math.max(0, Math.round(progress))) : 0,
      min: 0,
      max: 100,
      unit: '%',
      color: WIDGET_COLORS.PRIMARY,
    });
  }

  // The state (with the cycle step), the program settings and the remote
  // control state. The state is a row, not a caption: the cards allow two
  // texts, the heading and the "enable Smart Control" sentence.
  const items = [
    {
      label: T.state,
      value: `${localized(T[phase], language)}${step}`,
      color: {
        ready: WIDGET_COLORS.NEUTRAL,
        running: WIDGET_COLORS.INFO,
        paused: WIDGET_COLORS.WARNING,
      }[phase],
    },
  ];
  const temperature = temperatureText(
    attributeValue(status, 'custom.washerWaterTemperature', 'washerWaterTemperature'),
    language,
  );
  if (temperature) items.push({ label: T.temperature, value: temperature, icon: 'thermometer' });
  const spin = spinText(
    attributeValue(status, 'custom.washerSpinLevel', 'washerSpinLevel'),
    language,
  );
  if (spin) items.push({ label: T.spin, value: spin, icon: 'rotate-cw' });
  const rinses = attributeValue(status, 'custom.washerRinseCycles', 'washerRinseCycles');
  if (rinses !== undefined) items.push({ label: T.rinses, value: String(rinses), icon: 'droplet' });
  items.push({
    label: T.remoteControl,
    value: localized(remote ? T.enabled : T.disabled, language),
    color: remote ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.WARNING,
  });
  components.push({ type: 'status', items });

  // The buttons the machine accepts now.
  if (!remote) {
    components.push({ type: 'text', variant: 'body', text: T.enableRemote });
  } else if (phase === 'ready') {
    components.push(
      button(T.start, WASHER_WIDGET_ACTIONS.START, { icon: 'play', style: 'primary' }),
    );
    if (cycles.length > 0) {
      components.push(
        button(T.program, WASHER_WIDGET_ACTIONS.CYCLE, {
          icon: 'list',
          style: 'secondary',
          action: {
            fields: [
              {
                key: 'cycle',
                type: 'select',
                required: true,
                label: T.program,
                options: cycles.map((option) => ({
                  value: option.value,
                  label: { en: option.label },
                })),
                ...(cycle ? { default: cycle.value } : {}),
              },
            ],
          },
        }),
      );
    }
  } else {
    components.push(
      phase === 'running'
        ? button(T.pause, WASHER_WIDGET_ACTIONS.PAUSE, { icon: 'pause', style: 'primary' })
        : button(T.resume, WASHER_WIDGET_ACTIONS.START, { icon: 'play', style: 'primary' }),
      button(T.stop, WASHER_WIDGET_ACTIONS.STOP, {
        icon: 'square',
        style: 'danger',
        action: { confirm: true },
      }),
    );
  }

  return {
    ttl_seconds: active ? WASHER_WIDGET_TTL_ACTIVE_SECONDS : WASHER_WIDGET_TTL_IDLE_SECONDS,
    components,
  };
}

/**
 * The SmartThings command of a widget action.
 * @param {string} actionKey the action key of the button
 * @param {object} [values] the values typed in the form of the button
 * @returns {object} `{ capability, command, arguments }`
 * @throws when the action or the program is unknown
 */
export function buildWasherWidgetCommand(actionKey, values = {}) {
  const command =
    actionKey === WASHER_WIDGET_ACTIONS.CYCLE
      ? buildCommand(FEATURE_CODES.WASHER_CYCLE, values && values.cycle)
      : MACHINE_STATE_BY_ACTION[actionKey] &&
        buildCommand(FEATURE_CODES.WASHER_MACHINE_STATE, MACHINE_STATE_BY_ACTION[actionKey]);
  if (!command) {
    throw new Error(`Unknown washer widget action: ${actionKey}`);
  }
  return command;
}
