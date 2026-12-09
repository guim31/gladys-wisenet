// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, three fake Wisenet devices (an
// AI camera, an older camera without AI, a four-channel multi-sensor camera),
// a temporary /data and a manual clock, with the integration wired on top
// through registerHandlers. No periodic timer runs unless `timers: true`: the
// tests read the cameras with `world.read()`. (From guim31/gladys-axis.)
// -----------------------------------------------------------------------------

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';
import { FakeWisenet, PASSWORD, USERNAME, network } from './fakeWisenet.js';

// The integration logs its lifecycle; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export const ORIGINS = {
  camera: 'http://192.0.2.10',
  legacy: 'http://192.0.2.11',
  multisensor: 'http://192.0.2.12',
};

export const SERIALS = {
  camera: 'ZN7A70002BX',
  legacy: 'ZC5V6V2F30001',
  multisensor: 'ZJ9W70003AY',
};

export const BASE_CONFIG = {
  hosts: '192.0.2.10, 192.0.2.11, 192.0.2.12',
  username: USERNAME,
  password: PASSWORD,
  event_interval: '2',
  snapshot_interval: '5',
  allow_outputs: false,
  language: 'en',
};

/** A manual clock. */
export function createClock(start = Date.UTC(2026, 9, 15, 18, 0, 0)) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

export async function settle(rounds = 30) {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

export function createCameras() {
  return {
    camera: new FakeWisenet({ name: 'camera' }),
    legacy: new FakeWisenet({ name: 'legacy' }),
    multisensor: new FakeWisenet({ name: 'multisensor' }),
  };
}

/**
 * @param {object} [options]
 * @param {object} [options.cameras] fake cameras by name
 * @param {object} [options.config] raw integration config
 * @param {Array} [options.created] devices already created in Gladys
 * @param {boolean} [options.connect]
 * @param {boolean} [options.timers]
 * @param {object} [options.timings] HUB_TIMINGS overrides
 */
export async function createWorld({
  clock = createClock(),
  cameras = createCameras(),
  config = BASE_CONFIG,
  created = [],
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-wisenet-')),
  timings = {},
  timers = false,
} = {}) {
  const gladys = createFakeGladys({ config, devices: created });
  const transport = network(
    Object.fromEntries(Object.entries(cameras).map(([name, camera]) => [ORIGINS[name], camera])),
  );
  const app = registerHandlers(gladys, {
    store: new Store(dataDir),
    transport,
    timers,
    timings: { eventImageWaitMs: 200, secondMs: 5, ...timings },
    now: clock.now,
  });
  const world = {
    gladys,
    fake: gladys.fake,
    cameras,
    app,
    hub: app.hub,
    clock,
    dataDir,
    transport,
    /** One read of every camera, as the timer does. */
    async read() {
      clock.advance(2_000);
      await app.hub.readAll();
      await settle();
    },
    /** Switch an event of a camera, then read. */
    async event(name, key, on) {
      cameras[name].set(key, on);
      await world.read();
    },
  };
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return world;
}

/** External ids of a device of the fixtures. */
export const ids = (gladys, platformId) => gladys.externalIds('wisenet', platformId);
export const cameraIds = (gladys) => ids(gladys, SERIALS.camera);
export const legacyIds = (gladys) => ids(gladys, SERIALS.legacy);
export const multiIds = (gladys, channel) => ids(gladys, `${SERIALS.multisensor}-ch${channel}`);

/** Add every discovered device in Gladys, as the user would. */
export async function createAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
  await settle();
}

export { FakeWisenet, PASSWORD, USERNAME };
