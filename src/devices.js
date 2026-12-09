// -----------------------------------------------------------------------------
// The Gladys devices: one per channel of a Wisenet device (a camera has one,
// a multi-sensor camera or a recorder several).
//
// Identity: the serial number the device reports (its MAC address when it
// reports none), never an address or a name: `gladys.externalIds('wisenet',
// serial)`, `…('wisenet', '<serial>-ch<n>')` for channel n of a device with
// several. Feature keys are permanent once published
// (test/gladys-rules.test.js checks the couples against the core table).
//
// Features, each one only when the camera announces it (its key is listed by
// `eventstatus.cgi`, on or off):
//   image        camera/image          snapshots
//   online       input/binary          the camera answers (shown On/Off)
//   motion       motion-sensor/binary  MotionDetection
//   person       motion-sensor/binary  AI object detection: a person
//   vehicle      motion-sensor/binary  AI object detection: a vehicle
//   analytics    motion-sensor/binary  any IVA rule (line, intrusion, loitering…)
//   audio        input/binary          AudioDetection, sound classification
//   tamper       tamper/binary         Tampering (moved, covered)
//   input_<n>    input/binary          alarm input n (first channel only)
//   output_<n>   input/binary          alarm output n, read only (first channel)
// The outputs are never a switch: they open gates and sound sirens, so they
// are a scene action only, off by default (src/scenes.js). "Online" and the
// ports are input/binary: presence-sensor would read "Presence detected" on a
// camera; sound has no category of its own in Gladys.
//
// The devices are published with should_poll: false: the integration reads
// the cameras on its own timer (src/hub.js), never waiting for Gladys to poll
// (GladysAssistant/Gladys#3198).
// -----------------------------------------------------------------------------

import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk';
import { KINDS } from './sunapi/parse.js';

export const DEVICE_TYPE = 'wisenet';

export const KEYS = Object.freeze({
  IMAGE: 'image',
  ONLINE: 'online',
  MOTION: KINDS.MOTION,
  PERSON: KINDS.PERSON,
  VEHICLE: KINDS.VEHICLE,
  ANALYTICS: KINDS.ANALYTICS,
  AUDIO: KINDS.AUDIO,
  TAMPER: KINDS.TAMPER,
});

export const INPUT_PREFIX = 'input_';
export const OUTPUT_PREFIX = 'output_';
export const inputKey = (number) => `${INPUT_PREFIX}${number}`;
export const outputKey = (number) => `${OUTPUT_PREFIX}${number}`;

// Display order of the detections.
export const DETECTION_KEYS = [
  KEYS.MOTION,
  KEYS.PERSON,
  KEYS.VEHICLE,
  KEYS.ANALYTICS,
  KEYS.AUDIO,
  KEYS.TAMPER,
];

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
export const NAMES = {
  en: {
    image: 'Image',
    online: 'Online',
    motion: 'Motion',
    person: 'Person',
    vehicle: 'Vehicle',
    analytics: 'Video analytics',
    audio: 'Sound detection',
    tamper: 'Tampering',
    input: 'Alarm input',
    output: 'Alarm output',
  },
  fr: {
    image: 'Image',
    online: 'En ligne',
    motion: 'Mouvement',
    person: 'Personne',
    vehicle: 'Véhicule',
    analytics: 'Analyse vidéo',
    audio: 'Détection sonore',
    tamper: 'Sabotage',
    input: "Entrée d'alarme",
    output: "Sortie d'alarme",
  },
  de: {
    image: 'Bild',
    online: 'Online',
    motion: 'Bewegung',
    person: 'Person',
    vehicle: 'Fahrzeug',
    analytics: 'Videoanalyse',
    audio: 'Geräuscherkennung',
    tamper: 'Sabotage',
    input: 'Alarmeingang',
    output: 'Alarmausgang',
  },
  es: {
    image: 'Imagen',
    online: 'En línea',
    motion: 'Movimiento',
    person: 'Persona',
    vehicle: 'Vehículo',
    analytics: 'Análisis de vídeo',
    audio: 'Detección de sonido',
    tamper: 'Sabotaje',
    input: 'Entrada de alarma',
    output: 'Salida de alarma',
  },
};

// Names of the devices, when a Wisenet device has several channels.
export const CHANNEL_NAMES = {
  en: 'camera',
  fr: 'caméra',
  de: 'Kamera',
  es: 'cámara',
};

const sensor = (category) => ({
  category,
  type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
  read_only: true,
  has_feedback: false,
  keep_history: true,
  min: 0,
  max: 1,
});

const DEFINITIONS = {
  [KEYS.IMAGE]: {
    category: DEVICE_FEATURE_CATEGORIES.CAMERA,
    type: DEVICE_FEATURE_TYPES.CAMERA.IMAGE,
    read_only: true,
    has_feedback: false,
    // Images travel on their own channel, never in the states history.
    keep_history: false,
    min: 0,
    max: 0,
  },
  [KEYS.ONLINE]: sensor(DEVICE_FEATURE_CATEGORIES.INPUT),
  [KEYS.MOTION]: sensor(DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR),
  [KEYS.PERSON]: sensor(DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR),
  [KEYS.VEHICLE]: sensor(DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR),
  [KEYS.ANALYTICS]: sensor(DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR),
  [KEYS.AUDIO]: sensor(DEVICE_FEATURE_CATEGORIES.INPUT),
  [KEYS.TAMPER]: sensor(DEVICE_FEATURE_CATEGORIES.TAMPER),
};

const definition = (key) =>
  key.startsWith(INPUT_PREFIX) || key.startsWith(OUTPUT_PREFIX)
    ? sensor(DEVICE_FEATURE_CATEGORIES.INPUT)
    : DEFINITIONS[key];

/**
 * The platform id of a channel: the serial, plus the channel on a device with
 * several or on a recorder (`multi`, fixed at the first description: a
 * recorder that gains a camera keeps its ids).
 */
export function platformId(channel) {
  const serial = String(channel.serial).replace(/[^A-Za-z0-9]/g, '');
  return channel.multi ? `${serial}-ch${channel.index + 1}` : serial;
}

/** External ids of a channel and its features. */
export const channelIds = (gladys, channel) => gladys.externalIds(DEVICE_TYPE, platformId(channel));

/** The name shown for a channel: `Wisenet XNV-8080R`, `Wisenet PNM-9084RQZ caméra 2`. */
export function channelName(channel, language = 'en') {
  const base = channel.model
    ? `Wisenet ${channel.model}`
    : `Wisenet ${String(channel.serial).slice(-6)}`;
  if (channel.multi) {
    return `${base} ${CHANNEL_NAMES[language] ?? CHANNEL_NAMES.en} ${channel.index + 1}`;
  }
  return base;
}

/**
 * The feature keys of a channel, in display order.
 * @param {object} channel { index, kinds: string[], inputs: number[], outputs: number[] }
 */
export function featureKeys(channel) {
  const kinds = new Set(channel.kinds ?? []);
  const first = channel.index === 0;
  return [
    KEYS.IMAGE,
    KEYS.ONLINE,
    ...DETECTION_KEYS.filter((key) => kinds.has(key)),
    ...(first ? (channel.inputs ?? []).map(inputKey) : []),
    ...(first ? (channel.outputs ?? []).map(outputKey) : []),
  ];
}

/** The name of a feature, in a language. */
export function featureName(key, language = 'en') {
  const names = NAMES[language] ?? NAMES.en;
  if (key.startsWith(INPUT_PREFIX)) {
    return `${names.input} ${key.slice(INPUT_PREFIX.length)}`;
  }
  if (key.startsWith(OUTPUT_PREFIX)) {
    return `${names.output} ${key.slice(OUTPUT_PREFIX.length)}`;
  }
  return names[key];
}

/**
 * The discovery payload of a channel.
 * @param {object} gladys SDK client
 * @param {object} channel see src/hub.js
 * @param {object} [options] { language }
 */
export function buildDevice(gladys, channel, { language = 'en' } = {}) {
  const ids = channelIds(gladys, channel);
  return {
    name: channelName(channel, language),
    external_id: ids.device,
    ...(channel.model ? { model: `Wisenet ${channel.model}` } : {}),
    should_poll: false,
    params: [
      { name: 'host', value: channel.label },
      { name: 'channel', value: String(channel.index + 1) },
    ],
    features: featureKeys(channel).map((key) => ({
      ...definition(key),
      name: featureName(key, language),
      external_id: ids.feature(key),
    })),
  };
}

const flag = (value) => (value ? 1 : 0);

/**
 * The value of every feature of a channel (null: nothing to publish yet).
 * @param {object} channel see src/hub.js
 * @param {object} live { online, status: parsed event status or null }
 */
export function featureValues(channel, { online, status }) {
  const values = {};
  const kinds = status?.channels.get(channel.index);
  for (const key of featureKeys(channel)) {
    if (key === KEYS.IMAGE) {
      continue;
    }
    if (key === KEYS.ONLINE) {
      values[key] = flag(online);
    } else if (!online || !status) {
      // Offline: the last detections are not known any more; keep them.
      values[key] = null;
    } else if (key.startsWith(INPUT_PREFIX)) {
      const value = status.inputs.get(Number(key.slice(INPUT_PREFIX.length)));
      values[key] = value === undefined ? null : flag(value);
    } else if (key.startsWith(OUTPUT_PREFIX)) {
      const value = status.outputs.get(Number(key.slice(OUTPUT_PREFIX.length)));
      values[key] = value === undefined ? null : flag(value);
    } else {
      const value = kinds?.get(key);
      values[key] = value === undefined ? null : flag(value);
    }
  }
  return values;
}
