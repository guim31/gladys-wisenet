// -----------------------------------------------------------------------------
// The hub: the configured Wisenet devices, their channels, the reads of their
// event status, the states, images and scene events sent to Gladys, and the
// commands.
//
// One read loop: every `event_interval` seconds, `eventstatus.cgi check` on
// each camera (one small request, Digest answered with the nonce kept). A
// detection that goes from off to on fires the scene trigger; the image of the
// camera is refreshed first, so "send the camera image" sends what it saw.
// The first read after a start or an outage only sets the baseline: a
// detection already on then fires nothing.
//
// Timers live here, never in Gladys: the devices are published with
// should_poll: false (GladysAssistant/Gladys#3198).
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import {
  DETECTION_KEYS,
  KEYS,
  buildDevice,
  channelIds,
  channelName,
  featureValues,
  NAMES,
} from './devices.js';
import { fittedSnapshot } from './image.js';
import { ERROR_KINDS, SunapiClient } from './sunapi/client.js';
import { snapshotProfiles } from './sunapi/parse.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CONNECTION_TEXT,
  ERROR_TEXT,
  REPORT_TEXT,
  localized,
  pick,
} from './texts.js';

const logger = createLogger({ name: 'wisenet' });

export const WIDGET_KEY = 'wisenet';

export const TRIGGERS = Object.freeze({
  DETECTION: 'camera_detection',
  OFFLINE: 'camera_offline',
});

// The values of the `kind` filter of the detection trigger.
export const INPUT_KIND = 'input';
export const TRIGGER_KINDS = Object.freeze([...DETECTION_KEYS, INPUT_KIND]);

// Detections worth a fresh image before the scene starts.
const IMAGE_KINDS = new Set([KEYS.MOTION, KEYS.PERSON, KEYS.VEHICLE, KEYS.ANALYTICS, KEYS.TAMPER]);

export const HUB_TIMINGS = Object.freeze({
  // publishChangedStates republishes an unchanged value after this long, so
  // the dashboard never shows "no recent value".
  heartbeatMs: 6 * 3600_000,
  // The core takes 12 images a minute per camera.
  imageSpacingMs: 5_100,
  // One trigger per camera and kind in this window (a flickering detection).
  triggerSpacingMs: 10_000,
  // How long a scene event waits for the fresh image.
  eventImageWaitMs: 3_000,
  // Reads failed in a row before a camera is offline (one lost packet is not
  // an outage).
  offlineAfterFailures: 2,
  // One second of an output pulse (shorter in the tests).
  secondMs: 1_000,
  // How long stop() waits for the outputs of running pulses to switch off.
  stopWaitMs: 10_000,
  // A camera that locked the account is tried again after this long.
  lockRetryMs: 10 * 60_000,
});

const MAX_DETECTIONS = 8; // kept for the widget
const MAX_COUNTED = 500;
const DAY_MS = 24 * 3600_000;
const AUTH_KINDS = new Set([ERROR_KINDS.AUTH, ERROR_KINDS.BLOCKED]);

const delay = (ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });

const signatureOf = (config) =>
  JSON.stringify(config.devices.map((host) => [host.origin, host.username, host.password]));

/** A stored description, checked: what the hub needs to rebuild the channels. */
function validInfo(info) {
  return (
    info &&
    typeof info === 'object' &&
    typeof info.serial === 'string' &&
    info.serial &&
    Number.isInteger(info.count) &&
    info.count >= 1 &&
    info.count <= 128
  );
}

export class WisenetHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} options.store src/store.js
   * @param {object} [options.transport] network seam (tests)
   * @param {boolean} [options.timers] false in the tests: they drive the reads
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now] clock
   */
  constructor({ gladys, store, transport, timers = true, timings = {}, now = Date.now }) {
    this.gladys = gladys;
    this.store = store;
    this.transport = transport;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now;
    this.config = null;
    this.signature = null;
    this.saved = { devices: {} };
    this.devices = new Map(); // origin → device record
    this.warned = new Set();
    this.discovery = null;
    this.connection = null;
    this.transports = new Map();
    this.images = new Map(); // channel key → { at, image }
    this.imageReads = new Map();
    this.lastTriggers = new Map();
    this.detections = [];
    this.detectionTimes = [];
    this.detectionCount = 0;
    this.thumbnails = new Map();
    this.readTimer = null;
    this.snapshotTimer = null;
    this.stopped = false;
    this.pulses = new Set(); // outputs on for a pulse: { end, done }
  }

  get language() {
    return this.config?.language ?? 'en';
  }

  // --- Logs ------------------------------------------------------------------

  /** A problem: logged once, then at debug until it is resolved. */
  problem(key, message, level = 'warn') {
    if (this.warned.has(key)) {
      logger.debug(message);
      return;
    }
    this.warned.add(key);
    logger[level](message);
  }

  /** The problem `key` is gone: say so once, the next occurrence logs again. */
  resolved(key, message) {
    if (this.warned.delete(key) && message) {
      logger.info(message);
    }
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    const saved = await this.store.load();
    this.saved = {
      devices: saved.devices && typeof saved.devices === 'object' ? saved.devices : {},
    };
    await this.reconfigure(config);
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.readTimer);
    clearInterval(this.snapshotTimer);
    // An output on for a pulse is switched off now, not left on by the exit.
    const pulses = [...this.pulses];
    for (const pulse of pulses) {
      pulse.end();
    }
    await Promise.race([
      Promise.allSettled(pulses.map((pulse) => pulse.done)),
      delay(this.timings.stopWaitMs),
    ]);
    await this.store.flush();
  }

  /** Gladys came back: send again what it may have lost. */
  async resync(config) {
    this.gladys.forgetPublishedStates?.();
    this.transports.clear();
    this.connection = null;
    this.discovery = null;
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    const next = signatureOf(config);
    const changed = next !== this.signature;
    this.config = config;
    if (changed) {
      this.signature = next;
      this.devices.clear();
      this.images.clear();
      for (const host of config.devices) {
        const stored = this.saved.devices[host.origin];
        this.devices.set(host.origin, {
          host,
          client: new SunapiClient({
            origin: host.origin,
            username: host.username,
            password: host.password,
            transport: this.transport,
            now: this.now,
            lockRetryMs: this.timings.lockRetryMs,
          }),
          info: validInfo(stored) ? stored : null,
          described: false,
          status: null,
          failures: 0,
          online: undefined,
          error: null,
          reading: null,
        });
      }
      for (const host of config.devices) {
        logger.debug(`Wisenet device configured at ${host.label}`);
      }
    }
    // Features known from the last run first: an unreachable camera keeps its
    // device in the Discovery tab.
    await this.publishDevices();
    await this.readAll();
    this.scheduleTimers();
  }

  scheduleTimers() {
    clearInterval(this.readTimer);
    clearInterval(this.snapshotTimer);
    if (!this.timersEnabled || this.stopped || this.devices.size === 0) {
      return;
    }
    this.readTimer = setInterval(() => {
      this.readAll().catch((err) => logger.error('Read loop failed', err));
    }, this.config.eventIntervalMs);
    if (this.config.snapshotIntervalMs > 0) {
      this.snapshotTimer = setInterval(() => {
        this.snapshotAll().catch((err) => logger.error('Image loop failed', err));
      }, this.config.snapshotIntervalMs);
    }
  }

  // --- Channels --------------------------------------------------------------

  /** The channels of every described device. */
  channels() {
    const list = [];
    for (const device of this.devices.values()) {
      const info = device.info;
      if (!info) {
        continue;
      }
      for (let index = 0; index < info.count; index += 1) {
        list.push({
          key: `${device.host.origin}#${index}`,
          origin: device.host.origin,
          label: device.host.label,
          index,
          count: info.count,
          multi: info.multi ?? info.count > 1,
          serial: info.serial,
          model: info.model,
          kinds: info.kinds?.[index] ?? [],
          inputs: info.inputs ?? [],
          outputs: info.outputs ?? [],
          profiles: info.profiles?.[index] ?? [null],
          device,
        });
      }
    }
    return list;
  }

  findChannel(externalId) {
    return (
      this.channels().find((channel) => channelIds(this.gladys, channel).device === externalId) ??
      null
    );
  }

  isCreated(externalId) {
    return (this.gladys.devices ?? []).some((device) => device.external_id === externalId);
  }

  // --- Reads -----------------------------------------------------------------

  /** Read every camera once (concurrently; one read at a time per camera). */
  async readAll({ describe = false } = {}) {
    await Promise.all([...this.devices.values()].map((device) => this.read(device, { describe })));
    await this.afterReads();
  }

  read(device, options = {}) {
    if (device.reading) {
      // A description asked (test, search) runs after the read in progress.
      return options.describe
        ? device.reading.then(() => this.read(device, options))
        : device.reading;
    }
    device.reading = this.readOnce(device, options).finally(() => {
      device.reading = null;
    });
    return device.reading;
  }

  async readOnce(device, { describe = false } = {}) {
    if (this.stopped) {
      return;
    }
    const previous = device.status;
    let status;
    try {
      if (describe || !device.described) {
        status = await this.describe(device);
      } else {
        status = await device.client.eventStatus();
        this.learn(device, status);
      }
    } catch (err) {
      this.readFailed(device, err);
      return;
    }
    device.failures = 0;
    device.error = null;
    device.status = status;
    this.resolved(`read-${device.host.origin}`);
    this.setOnline(device, true);
    // The states first: a scene started by the trigger sees the sensor on.
    for (const channel of this.channels().filter((entry) => entry.device === device)) {
      await this.publishStates(channel);
    }
    if (previous) {
      await this.detect(device, previous, status);
    }
  }

  readFailed(device, err) {
    device.failures += 1;
    device.error = err;
    const name = device.info?.model ? `Wisenet ${device.info.model}` : 'Wisenet device';
    if (AUTH_KINDS.has(err.kind)) {
      this.problem(`read-${device.host.origin}`, `${name} at ${device.host.label}: ${err.message}`);
    } else {
      this.problem(
        `read-${device.host.origin}`,
        `${name} at ${device.host.label} does not answer: ${err.message}`,
        'debug',
      );
    }
    if (
      device.online === undefined ||
      AUTH_KINDS.has(err.kind) ||
      device.failures >= this.timings.offlineAfterFailures
    ) {
      device.status = null; // the next answer sets a new baseline
      this.setOnline(device, false);
      // "Online 0" keeps its heartbeat while the camera stays down.
      for (const channel of this.channels().filter((entry) => entry.device === device)) {
        this.publishStates(channel).catch(() => {});
      }
    }
  }

  /** Identity, channels, events and profiles of a device. */
  async describe(device) {
    const client = device.client;
    const identity = await client.deviceInfo();
    const status = await client.eventStatus();
    let profiles = new Map();
    try {
      profiles = await client.videoProfiles();
    } catch (err) {
      if (AUTH_KINDS.has(err.kind)) {
        throw err;
      }
      logger.debug(`${device.host.label}: no video profiles (${err.message})`);
    }
    const serial = String(identity.serial || identity.mac || '').replace(/[^A-Za-z0-9]/g, '');
    if (!serial) {
      const error = new Error('The device reports neither a serial number nor a MAC address');
      error.kind = ERROR_KINDS.NOT_SUNAPI;
      throw error;
    }
    const indexes = [...status.channels.keys(), ...profiles.keys()];
    const count = Math.min(128, indexes.length > 0 ? Math.max(...indexes) + 1 : 1);
    const info = {
      serial,
      model: identity.model,
      firmware: identity.firmware,
      deviceType: identity.deviceType,
      count,
      kinds: {},
      inputs: [...status.inputs.keys()].sort((a, b) => a - b),
      outputs: [...status.outputs.keys()].sort((a, b) => a - b),
      profiles: {},
    };
    for (let index = 0; index < count; index += 1) {
      info.kinds[index] = DETECTION_KEYS.filter((kind) => status.channels.get(index)?.has(kind));
      info.profiles[index] = snapshotProfiles(profiles.get(index));
    }
    const before = device.info;
    const recorder = /NVR|DVR|HVR/i.test(info.deviceType ?? '');
    info.multi =
      before?.serial === info.serial
        ? (before.multi ?? before.count > 1) || info.count > 1
        : recorder || info.count > 1;
    if (before && before.serial !== info.serial) {
      logger.info(
        `${device.host.label}: another device answers (${info.model ?? info.serial}), its devices replace the old ones`,
      );
    }
    // A detection seen once stays: switching an IVA rule off must not remove
    // its feature (and its history) from Gladys.
    if (before && before.serial === info.serial) {
      // The channels never decrease either: the ids of a multi-channel device
      // (`<serial>-ch<n>`) must not fall back to `<serial>` because a recorder
      // listed fewer channels or the profiles could not be read this time.
      if (before.count > info.count) {
        for (let index = info.count; index < before.count; index += 1) {
          info.kinds[index] = before.kinds?.[index] ?? [];
          info.profiles[index] = before.profiles?.[index] ?? [null];
        }
        info.count = before.count;
      }
      for (let index = 0; index < info.count; index += 1) {
        const kept = new Set([...(before.kinds?.[index] ?? []), ...info.kinds[index]]);
        info.kinds[index] = DETECTION_KEYS.filter((kind) => kept.has(kind));
      }
      info.inputs = [...new Set([...(before.inputs ?? []), ...info.inputs])].sort((a, b) => a - b);
      info.outputs = [...new Set([...(before.outputs ?? []), ...info.outputs])].sort(
        (a, b) => a - b,
      );
    }
    if (!device.described) {
      logger.info(
        `Connected to Wisenet ${info.model ?? info.serial} at ${device.host.label} (${count} channel${count > 1 ? 's' : ''})`,
      );
    }
    device.described = true;
    this.saveInfo(device, info);
    await this.publishDevices();
    return status;
  }

  /** A detection the camera did not list at the description (an AI rule switched on). */
  learn(device, status) {
    const info = device.info;
    if (!info) {
      return;
    }
    let changed = false;
    const kinds = { ...info.kinds };
    for (const [index, map] of status.channels) {
      if (index >= info.count) {
        continue;
      }
      const known = new Set(kinds[index] ?? []);
      const added = DETECTION_KEYS.filter((kind) => map.has(kind) && !known.has(kind));
      if (added.length > 0) {
        kinds[index] = DETECTION_KEYS.filter((kind) => known.has(kind) || added.includes(kind));
        changed = true;
      }
    }
    const inputs = [...new Set([...info.inputs, ...status.inputs.keys()])].sort((a, b) => a - b);
    const outputs = [...new Set([...info.outputs, ...status.outputs.keys()])].sort((a, b) => a - b);
    if (inputs.length !== info.inputs.length || outputs.length !== info.outputs.length) {
      changed = true;
    }
    if (changed) {
      logger.debug(`${device.host.label}: new detections learned`);
      this.saveInfo(device, { ...info, kinds, inputs, outputs });
      this.publishDevices().catch(() => {});
    }
  }

  saveInfo(device, info) {
    device.info = info;
    this.saved.devices[device.host.origin] = info;
    // Only the configured devices are kept.
    const devices = Object.fromEntries(
      [...this.devices.values()]
        .filter((entry) => entry.info)
        .map((entry) => [entry.host.origin, entry.info]),
    );
    this.store.save({ devices });
  }

  setOnline(device, online) {
    const before = device.online;
    device.online = online;
    if (before === online) {
      return;
    }
    const name = device.info?.model ? `Wisenet ${device.info.model}` : 'Wisenet device';
    if (before !== undefined) {
      logger.info(`${name} at ${device.host.label} is ${online ? 'online again' : 'offline'}`);
    }
    if (before === true && !online) {
      for (const channel of this.channels().filter((entry) => entry.device === device)) {
        this.fire(TRIGGERS.OFFLINE, {
          camera: channelIds(this.gladys, channel).device,
          camera_name: channelName(channel, this.language),
        }).catch(() => {});
      }
      for (const channel of this.channels().filter((entry) => entry.device === device)) {
        this.publishStates(channel).catch(() => {});
      }
    }
    this.onlineChanged = true;
  }

  /** After the reads: transports, connection status, widget. */
  async afterReads() {
    await this.publishTransports();
    await this.publishConnectionStatus();
    if (this.onlineChanged) {
      this.onlineChanged = false;
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  // --- Detections --------------------------------------------------------------

  async detect(device, previous, status) {
    // The channels side by side: the image wait of one never delays another.
    await Promise.all(
      this.channels()
        .filter((entry) => entry.device === device)
        .map(async (channel) => {
          const before = previous.channels.get(channel.index);
          const now = status.channels.get(channel.index);
          for (const kind of DETECTION_KEYS) {
            if (before?.get(kind) === false && now?.get(kind) === true) {
              await this.detection(channel, kind);
            }
          }
          if (channel.index === 0) {
            for (const [number, on] of status.inputs) {
              if (on && previous.inputs.get(number) === false) {
                await this.detection(channel, INPUT_KIND, number);
              }
            }
          }
        }),
    );
  }

  /** One trigger per channel, kind and window: true when this one may fire. */
  mayFire(id) {
    const last = this.lastTriggers.get(id);
    if (last !== undefined && this.now() - last < this.timings.triggerSpacingMs) {
      return false;
    }
    this.lastTriggers.set(id, this.now());
    return true;
  }

  /** What the widget lists: no motion on a camera that tells persons and vehicles. */
  listed(channel, kind) {
    if (kind === KEYS.AUDIO) {
      return false;
    }
    if (kind === KEYS.MOTION) {
      return !channel.kinds.includes(KEYS.PERSON) && !channel.kinds.includes(KEYS.VEHICLE);
    }
    return true;
  }

  async detection(channel, kind, input = null) {
    if (!this.mayFire(`${channel.key}:${kind}:${input ?? ''}`)) {
      return;
    }
    logger.debug(`${channelName(channel)}: ${kind}${input ? ` ${input}` : ''}`);
    const detection = this.listed(channel, kind) ? this.remember(channel, kind, input) : null;
    if (IMAGE_KINDS.has(kind)) {
      await this.imageFor(channel, detection);
    }
    const names = NAMES[this.language] ?? NAMES.en;
    await this.fire(TRIGGERS.DETECTION, {
      camera: channelIds(this.gladys, channel).device,
      kind,
      camera_name: channelName(channel, this.language),
      detection_name: kind === INPUT_KIND ? `${names.input} ${input}` : names[kind],
      input,
    });
    if (detection) {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  /** Keep a detection for the widget. */
  remember(channel, kind, input) {
    this.detectionCount += 1;
    const detection = {
      id: `${this.now().toString(36)}${this.detectionCount.toString(36)}`,
      at: this.now(),
      key: channel.key,
      kind,
      input,
      imageKey: null,
    };
    this.detections.unshift(detection);
    for (const dropped of this.detections.splice(MAX_DETECTIONS)) {
      this.thumbnails.delete(dropped.imageKey);
    }
    this.detectionTimes.push({ at: detection.at, key: channel.key });
    if (this.detectionTimes.length > MAX_COUNTED) {
      this.detectionTimes.splice(0, this.detectionTimes.length - MAX_COUNTED);
    }
    return detection;
  }

  /** Detections listed over the last 24 hours, of one channel or all. */
  detectionsToday(key) {
    const since = this.now() - DAY_MS;
    this.detectionTimes = this.detectionTimes.filter((entry) => entry.at >= since);
    return this.detectionTimes.filter((entry) => !key || entry.key === key).length;
  }

  /** A fresh image for a detection, waited for a few seconds at most. */
  async imageFor(channel, detection) {
    const read = this.cameraImage(channel).then((image) => {
      if (image && detection && !detection.imageKey) {
        detection.imageKey = `det-${detection.id.replace(/[^a-z0-9]/g, '').slice(0, 40)}`;
        this.thumbnails.set(detection.imageKey, image.slice(image.indexOf(',') + 1));
      }
    });
    await Promise.race([read, delay(this.timings.eventImageWaitMs)]);
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
      this.resolved('scene-event');
    } catch (err) {
      this.problem('scene-event', `Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Publishing to Gladys ----------------------------------------------------

  async publishDevices() {
    const devices = this.channels().map((channel) =>
      buildDevice(this.gladys, channel, { language: this.language }),
    );
    const key = JSON.stringify(devices);
    if (key === this.discovery) {
      return;
    }
    try {
      // Even an empty list: the Discovery tab then shows no stale device.
      await this.gladys.publishDiscoveredDevices(devices);
      this.discovery = key;
      this.resolved('discovery');
    } catch (err) {
      this.problem('discovery', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: describe the cameras again. */
  async rediscover() {
    this.discovery = null;
    await this.readAll({ describe: true });
    await this.publishDevices();
  }

  /** The user added a device: send its values and its image. */
  async onDeviceCreated(device) {
    const channel = this.findChannel(device.external_id);
    if (!channel) {
      return;
    }
    // The SDK may hold values published before the device existed.
    this.gladys.forgetPublishedStates?.(device.external_id);
    this.transports.delete(device.external_id);
    await this.publishStates(channel);
    await this.publishTransports();
    if (channel.device.online) {
      this.images.delete(channel.key);
      await this.cameraImage(channel);
    }
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  async publishStates(channel) {
    const ids = channelIds(this.gladys, channel);
    if (!this.isCreated(ids.device)) {
      return;
    }
    const values = featureValues(channel, {
      online: channel.device.online === true,
      status: channel.device.status,
    });
    const states = Object.entries(values)
      .filter(([, value]) => value !== null && value !== undefined)
      .map(([key, value]) => ({ device_feature_external_id: ids.feature(key), state: value }));
    if (states.length === 0) {
      return;
    }
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.resolved('states');
    } catch (err) {
      this.problem('states', `States of ${channelName(channel)} refused: ${err.message}`);
    }
  }

  async publishTransports() {
    const entries = [];
    for (const channel of this.channels()) {
      const externalId = channelIds(this.gladys, channel).device;
      if (!this.isCreated(externalId) || channel.device.online === undefined) {
        continue;
      }
      const transport = channel.device.online
        ? DEVICE_TRANSPORTS.LOCAL
        : DEVICE_TRANSPORTS.UNREACHABLE;
      if (this.transports.get(externalId) !== transport) {
        entries.push({ external_id: externalId, transport });
      }
    }
    if (entries.length === 0) {
      return;
    }
    try {
      // The SDK takes 100 entries per request.
      for (let at = 0; at < entries.length; at += 100) {
        const chunk = entries.slice(at, at + 100);
        await this.gladys.publishTransports(chunk);
        for (const entry of chunk) {
          this.transports.set(entry.external_id, entry.transport);
        }
      }
      this.resolved('transports');
    } catch (err) {
      this.problem('transports', `Transports refused: ${err.message}`);
    }
  }

  /** The status under the integration name, in the Configuration screen. */
  connectionStatus() {
    const config = this.config;
    if (!config || config.devices.length === 0) {
      let message = CONNECTION_TEXT.noHost;
      if (config?.noPassword) {
        message = CONNECTION_TEXT.noPassword;
      } else if (config?.invalidHosts.length > 0) {
        message = CONNECTION_TEXT.invalidHost;
      }
      return { connected: false, message };
    }
    const devices = [...this.devices.values()];
    if (devices.some((device) => device.online === undefined)) {
      return null; // first read not done yet
    }
    const failed = devices.filter((device) => !device.online);
    const refused = failed.find((device) => AUTH_KINDS.has(device.error?.kind));
    if (refused) {
      return { connected: false, message: ERROR_TEXT[refused.error.kind] };
    }
    if (failed.length === devices.length) {
      return {
        connected: false,
        message: ERROR_TEXT[failed[0].error?.kind] ?? ERROR_TEXT[ERROR_KINDS.HTTP],
      };
    }
    if (failed.length > 0 || config.invalidHosts.length > 0) {
      return { connected: true, message: CONNECTION_TEXT.someDown };
    }
    return { connected: true };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    if (!status) {
      return;
    }
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.resolved('connection-status');
    } catch (err) {
      this.problem('connection-status', `Connection status refused: ${err.message}`);
    }
  }

  // --- Camera images -------------------------------------------------------------

  /**
   * A fresh image of a channel, sent to Gladys when the camera is added.
   * Concurrent calls share the read; a read younger than `imageSpacingMs` is
   * reused (the core takes 12 images a minute per camera).
   * @returns {Promise<string|null>} the `image/jpg;base64,…` string
   */
  cameraImage(channel) {
    const last = this.images.get(channel.key);
    if (last && this.now() - last.at < this.timings.imageSpacingMs) {
      return Promise.resolve(last.image);
    }
    const running = this.imageReads.get(channel.key);
    if (running) {
      return running;
    }
    const read = this.readImage(channel).finally(() => this.imageReads.delete(channel.key));
    this.imageReads.set(channel.key, read);
    return read;
  }

  async readImage(channel) {
    let image;
    try {
      image = await fittedSnapshot(
        (profile) => channel.device.client.snapshot(channel.index, profile),
        channel.profiles,
      );
      this.resolved(`image-${channel.key}`, `Images of ${channelName(channel)}: back`);
    } catch (err) {
      this.problem(`image-${channel.key}`, `No image from ${channelName(channel)}: ${err.message}`);
      return null;
    }
    this.images.set(channel.key, { at: this.now(), image });
    const externalId = channelIds(this.gladys, channel).device;
    if (this.isCreated(externalId)) {
      try {
        await this.gladys.publishCameraImage(externalId, image);
        this.resolved('camera-image');
      } catch (err) {
        this.problem('camera-image', `Image of ${channelName(channel)} refused: ${err.message}`);
      }
    }
    return image;
  }

  /** The image timer: every camera added to Gladys that answers. */
  async snapshotAll() {
    for (const channel of this.channels()) {
      if (channel.device.online && this.isCreated(channelIds(this.gladys, channel).device)) {
        await this.cameraImage(channel);
      }
    }
  }

  /** Gladys asks for an image (dashboard, "send a camera image"). */
  async getImage(device) {
    const channel = this.findChannel(device.external_id);
    if (!channel) {
      throw new ActionFailure(ACTION_TEXT.unknownCamera);
    }
    const image = await this.cameraImage(channel);
    if (!image) {
      throw new ActionFailure(ACTION_TEXT.snapshotFailed);
    }
    return image;
  }

  /** A device deleted in Gladys: its badge is sent again if it comes back. */
  onDeviceDeleted(device) {
    this.transports.delete(device?.external_id);
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  /** A widget image: a detection thumbnail (base64 JPEG). */
  thumbnail(key) {
    const image = this.thumbnails.get(key);
    if (!image) {
      throw new Error(`Unknown image ${key}`);
    }
    return image;
  }

  // --- Commands --------------------------------------------------------------------

  requireChannel(externalId) {
    if (this.devices.size === 0) {
      throw new ActionFailure(ACTION_TEXT.notConfigured);
    }
    if (!externalId) {
      throw new ActionFailure(ACTION_TEXT.pickCamera);
    }
    const channel = this.findChannel(externalId);
    if (!channel) {
      throw new ActionFailure(ACTION_TEXT.unknownCamera);
    }
    return channel;
  }

  /** No feature takes a command: the outputs are a scene action only. */
  async setValue(device, feature) {
    throw new Error(`No command for ${feature.external_id}`);
  }

  /** Scene action: a fresh image now, sent to Gladys. */
  async refreshSnapshot(externalId) {
    const channel = this.requireChannel(externalId);
    logger.info(`Scene action: fresh image of ${channelName(channel)}`);
    this.images.delete(channel.key);
    const image = await this.cameraImage(channel);
    if (!image) {
      throw new ActionFailure(
        channel.device.online ? ACTION_TEXT.snapshotFailed : ACTION_TEXT.offline,
      );
    }
  }

  /**
   * Scene action: drive an alarm output. On, off, or on then off after a few
   * seconds (the default, so a gate or a siren never stays on by mistake).
   * The command is sent once, never retried; in a pulse, the switch back off
   * is always tried, even when the "on" failed (it may have reached the
   * camera) and when the integration stops during the pulse.
   */
  async setOutput(externalId, number, mode) {
    if (!this.config?.allowOutputs) {
      throw new ActionFailure(ACTION_TEXT.outputsDisabled);
    }
    const channel = this.requireChannel(externalId);
    if (!channel.outputs.includes(number)) {
      throw new ActionFailure(ACTION_TEXT.noOutput);
    }
    const client = channel.device.client;
    const label = `alarm output ${number} of ${channelName(channel)}`;
    const pulse = mode.match(/^pulse_(\d+)$/);
    if (!pulse) {
      try {
        await client.setOutput(number, mode === 'on');
      } catch (err) {
        logger.warn(`Scene action: ${label} not set: ${err.message}`);
        throw this.outputFailure(err);
      }
      logger.info(`Scene action: ${label}: ${mode}`);
      return;
    }
    // A pulse is tracked from before its "on": stop() ends it (an early end
    // still waits for the "on", then sends the "off").
    let end;
    const ended = new Promise((resolve) => {
      end = resolve;
    });
    const entry = { end };
    this.pulses.add(entry);
    entry.done = (async () => {
      try {
        await client.setOutput(number, true);
      } catch (err) {
        logger.warn(`Scene action: ${label} not set: ${err.message}`);
        // The "on" may have reached the camera: switched back off, once.
        if (!AUTH_KINDS.has(err.kind)) {
          await client.setOutput(number, false).catch(() => {});
        }
        throw this.outputFailure(err);
      }
      logger.info(`Scene action: ${label}: ${mode}`);
      const timer = setTimeout(end, Number(pulse[1]) * this.timings.secondMs);
      await ended;
      clearTimeout(timer);
      try {
        await client.setOutput(number, false);
      } catch (err) {
        logger.warn(`Scene action: ${label} not switched back off: ${err.message}`);
        throw new ActionFailure(ACTION_TEXT.outputFailed);
      }
    })();
    try {
      await entry.done;
    } finally {
      this.pulses.delete(entry);
    }
  }

  outputFailure(err) {
    return new ActionFailure(
      AUTH_KINDS.has(err.kind) ? ERROR_TEXT[err.kind] : ACTION_TEXT.outputFailed,
    );
  }

  // --- Configuration actions -------------------------------------------------------

  /** "Test the connection": every camera described again, one line each. */
  async testConnection() {
    if (this.devices.size === 0) {
      throw new ActionFailure(this.connectionStatus().message);
    }
    // One more try of a refused password, asked by the user.
    for (const device of this.devices.values()) {
      device.client.unblock();
    }
    await this.readAll({ describe: true });
    const devices = [...this.devices.values()];
    const ok = devices.filter((device) => device.online).length;
    logger.info(`Connection test: ${ok} of ${devices.length} camera(s) answered`);
    const report = localized((language) =>
      devices
        .map((device) => {
          const text = REPORT_TEXT[language];
          if (device.online && device.info) {
            return text.ok(
              device.host.label,
              device.info.model ? `Wisenet ${device.info.model}` : device.info.serial,
              device.info.count,
            );
          }
          const kind = device.error?.kind ?? ERROR_KINDS.HTTP;
          return text.failed(
            device.host.label,
            pick(ERROR_TEXT[kind] ?? ERROR_TEXT.http, language),
          );
        })
        .join(' '),
    );
    if (ok === 0) {
      throw new ActionFailure(report);
    }
    return report;
  }

  /** "Video stream address": the RTSP address, never with the password. */
  streamUrl(externalId) {
    const channel = this.requireChannel(externalId);
    const host = new URL(channel.origin).hostname;
    const user = encodeURIComponent(channel.device.host.username);
    // Recorders: `/LiveChannel/<n>/media.smp`; multi-sensor cameras:
    // `/<n>/profile2/media.smp` (both unverified on real hardware).
    const recorder = /NVR|DVR|HVR/i.test(channel.device.info.deviceType ?? '');
    let path = '/profile2/media.smp';
    if (recorder) {
      path = `/LiveChannel/${channel.index}/media.smp`;
    } else if (channel.multi) {
      path = `/${channel.index}/profile2/media.smp`;
    }
    // Wisenet recorders serve RTSP on 558 by default, cameras on 554.
    const rtsp = `rtsp://${user}:PASSWORD@${host}:${recorder ? 558 : 554}${path}`;
    logger.info(`Configuration action: stream address of ${channelName(channel)} shown`);
    return localized((language) => `${pick(ACTION_TEXT.stream, language)} ${rtsp}`);
  }

  // --- Widget view ---------------------------------------------------------------

  /** What the widget shows. */
  view() {
    return {
      configured: this.devices.size > 0,
      channels: this.channels().map((channel) => ({
        ...channel,
        externalId: channelIds(this.gladys, channel).device,
        name: this.gladysName(channel),
        online: channel.device.online === true,
      })),
      failed: [...this.devices.values()].filter((device) => device.online === false),
      detections: this.detections,
      detectionsToday: (key) => this.detectionsToday(key),
    };
  }

  /** The name the user gave the device in Gladys, else ours. */
  gladysName(channel) {
    const externalId = channelIds(this.gladys, channel).device;
    const created = (this.gladys.devices ?? []).find((device) => device.external_id === externalId);
    return created?.name || channelName(channel, this.language);
  }
}
