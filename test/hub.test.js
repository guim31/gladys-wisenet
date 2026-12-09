// -----------------------------------------------------------------------------
// The integration end to end, against the SDK's fake Gladys and the fake
// Wisenet cameras: discovery, states, images, detections and their triggers,
// outages, refused passwords, the stored descriptions, the container timer,
// the actions (success in green, failure in red) and the widget.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeConfig } from '../src/config.js';
import { TRIGGERS, WIDGET_KEY } from '../src/hub.js';
import {
  BASE_CONFIG,
  FakeWisenet,
  PASSWORD,
  cameraIds,
  createAll,
  createCameras,
  createWorld,
  legacyIds,
  multiIds,
  settle,
} from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const PERSON = 'Channel.0.ObjectDetection.Person';
const detections = (w) => w.fake.sceneEvents.filter((e) => e.key === TRIGGERS.DETECTION);

test('configuration: addresses, password, intervals, language', () => {
  const config = normalizeConfig({
    hosts: '192.0.2.10; https://camera.lan:8443, admin:secret@192.0.2.9, 192.0.2.10',
    password: ' pass ',
    event_interval: '7',
    snapshot_interval: '15',
    allow_outputs: 'true',
    language: 'xx',
  });
  assert.deepEqual(
    config.devices.map((device) => device.origin),
    ['http://192.0.2.10', 'https://camera.lan:8443'],
  );
  assert.equal(config.devices[0].username, 'admin');
  assert.equal(config.devices[0].password, ' pass ');
  assert.deepEqual(config.invalidHosts, ['…@…']);
  assert.equal(config.eventIntervalMs, 2000);
  assert.equal(config.snapshotIntervalMs, 15 * 60_000);
  assert.equal(config.allowOutputs, true);
  assert.equal(config.language, 'fr');
  const noPassword = normalizeConfig({ hosts: '192.0.2.10' });
  assert.deepEqual(noPassword.devices, []);
  assert.equal(noPassword.noPassword, true);
});

test('start: devices discovered, connected, nothing published before the devices are added', async (t) => {
  const w = await world(t);
  assert.equal(w.fake.discoveredDevices.length, 6);
  assert.deepEqual(w.fake.connectionStatus, { connected: true });
  assert.equal(w.fake.states.length, 0);
  for (const device of w.fake.discoveredDevices) {
    assert.equal(device.should_poll, false);
    assert.equal(device.poll_frequency, undefined);
  }
  await w.hub.store.flush();
  const stored = JSON.parse(readFileSync(join(w.dataDir, 'wisenet-state.json'), 'utf8'));
  assert.deepEqual(Object.keys(stored.devices).sort(), [
    'http://192.0.2.10',
    'http://192.0.2.11',
    'http://192.0.2.12',
  ]);
  assert.ok(!JSON.stringify(stored).includes(PASSWORD), 'no password under /data');
});

test('a device added in Gladys receives its states, its image and its transport', async (t) => {
  const w = await world(t);
  await createAll(w);
  const ids = cameraIds(w.gladys);
  assert.equal(w.fake.lastState(ids.feature('online')), 1);
  assert.equal(w.fake.lastState(ids.feature('person')), 0);
  assert.equal(w.fake.lastState(ids.feature('input_1')), 0);
  assert.ok(w.fake.cameraImages.some((image) => image.device_external_id === ids.device));
  assert.ok(
    w.fake.transports.some(
      (entry) => entry.device_external_id === ids.device && entry.transport === 'local',
    ),
  );
  // The legacy camera: its 1920 profile is too large, the 320 one is taken.
  const legacy = legacyIds(w.gladys).device;
  assert.ok(w.fake.cameraImages.some((image) => image.device_external_id === legacy));
  assert.ok(w.fake.widgetRefreshes.includes(WIDGET_KEY));
});

test('a person: the sensor, a fresh image, then one trigger; nothing on the way back', async (t) => {
  const w = await world(t);
  await createAll(w);
  const ids = cameraIds(w.gladys);
  const images = w.fake.cameraImages.length;
  w.clock.advance(60_000); // the last image is old
  await w.event('camera', PERSON, true);
  assert.equal(w.fake.lastState(ids.feature('person')), 1);
  assert.equal(w.fake.cameraImages.length, images + 1, 'the image is refreshed');
  assert.deepEqual(detections(w).at(-1).data, {
    camera: ids.device,
    kind: 'person',
    camera_name: 'Wisenet XNV-8082R',
    detection_name: 'Person',
    input: null,
  });
  await w.read();
  assert.equal(detections(w).length, 1, 'a detection that stays on fires once');
  await w.event('camera', PERSON, false);
  assert.equal(w.fake.lastState(ids.feature('person')), 0);
  assert.equal(detections(w).length, 1);
  // Again within 10 seconds: no second trigger; after, yes.
  await w.event('camera', PERSON, true);
  assert.equal(detections(w).length, 1);
  await w.event('camera', PERSON, false);
  w.clock.advance(10_000);
  await w.event('camera', PERSON, true);
  assert.equal(detections(w).length, 2);
});

test('alarm inputs, analytics and a multi-sensor channel fire with their kind', async (t) => {
  const w = await world(t);
  await w.event('camera', 'AlarmInput.1', true);
  await w.event('camera', 'Channel.0.VideoAnalytics.Intrusion', true);
  await w.event('multisensor', 'Channel.2.MotionDetection', true);
  const data = detections(w).map((event) => event.data);
  assert.deepEqual(
    data.map((entry) => [entry.kind, entry.input]),
    [
      ['input', 1],
      ['analytics', null],
      ['motion', null],
    ],
  );
  assert.equal(data[0].detection_name, 'Alarm input 1');
  assert.equal(data[2].camera, multiIds(w.gladys, 3).device);
  assert.equal(data[2].camera_name, 'Wisenet PNM-9084RQZ camera 3');
});

test('a detection already on at start, or at the return of a camera, fires nothing', async (t) => {
  const cameras = createCameras();
  cameras.camera.set(PERSON, true);
  const w = await world(t, { cameras });
  await w.read();
  assert.equal(detections(w).length, 0);
  cameras.camera.down = true;
  await w.read();
  await w.read();
  cameras.camera.set(PERSON, false);
  cameras.camera.set('Channel.0.MotionDetection', true);
  cameras.camera.down = false;
  await w.read();
  assert.equal(detections(w).length, 0);
});

test('a camera down: offline after two failed reads, one trigger, back online', async (t) => {
  const w = await world(t);
  await createAll(w);
  const ids = cameraIds(w.gladys);
  w.cameras.camera.down = true;
  await w.read();
  assert.equal(w.fake.lastState(ids.feature('online')), 1, 'one failed read is not an outage');
  await w.read();
  assert.equal(w.fake.lastState(ids.feature('online')), 0);
  assert.equal(w.fake.transports.at(-1).transport, 'unreachable');
  const offline = w.fake.sceneEvents.filter((event) => event.key === TRIGGERS.OFFLINE);
  assert.deepEqual(
    offline.map((event) => event.data),
    [{ camera: ids.device, camera_name: 'Wisenet XNV-8082R' }],
  );
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(w.fake.connectionStatus.message.en.startsWith('Connected, but some'), true);
  await w.read();
  assert.equal(w.fake.sceneEvents.filter((event) => event.key === TRIGGERS.OFFLINE).length, 1);
  w.cameras.camera.down = false;
  await w.read();
  assert.equal(w.fake.lastState(ids.feature('online')), 1);
  assert.equal(w.fake.transports.at(-1).transport, 'local');
  assert.deepEqual(w.fake.connectionStatus, { connected: true });
});

test('a refused password: one try, the status says it, the timer never retries', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, password: 'wrong' } });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.fr, /Mot de passe refusé/);
  const camera = w.cameras.camera;
  assert.equal(camera.failedLogins, 1);
  await w.read();
  await w.read();
  assert.equal(camera.failedLogins, 1, 'never counted twice by the camera');
  // The user tests the connection: one more try, shown in red.
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /192\.0\.2\.10 : Mot de passe refusé/);
  assert.equal(camera.failedLogins, 2);
});

test('the right password in the configuration starts the cameras again', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, password: 'wrong' } });
  await w.fake.configUpdated({ ...BASE_CONFIG });
  await settle();
  assert.deepEqual(w.fake.connectionStatus, { connected: true });
  assert.equal(w.fake.discoveredDevices.length, 6);
});

test('a camera off at start keeps its devices, from /data', async (t) => {
  const first = await createWorld();
  await first.app.stop();
  const cameras = createCameras();
  cameras.multisensor.down = true;
  const w = await world(t, { cameras, dataDir: first.dataDir });
  assert.equal(w.fake.discoveredDevices.length, 6);
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('a detection switched on later on the camera is learned, the device updated', async (t) => {
  const cameras = createCameras();
  cameras.legacy.events.delete('Channel.0.AudioDetection');
  const w = await world(t, { cameras });
  const legacy = () =>
    w.fake.discoveredDevices.find((device) => device.external_id === legacyIds(w.gladys).device);
  assert.ok(!legacy().features.some((feature) => feature.external_id.endsWith(':audio')));
  cameras.legacy.set('Channel.0.AudioDetection', false);
  await w.read();
  await settle();
  assert.ok(legacy().features.some((feature) => feature.external_id.endsWith(':audio')));
  // Switched off again on the camera: the feature stays.
  cameras.legacy.events.delete('Channel.0.AudioDetection');
  await w.fake.scanRequest();
  assert.ok(legacy().features.some((feature) => feature.external_id.endsWith(':audio')));
});

test('the container reads the cameras on its own timer, without onPoll', async (t) => {
  const w = await world(t, { timers: true, config: { ...BASE_CONFIG, event_interval: '1' } });
  await createAll(w);
  const ids = cameraIds(w.gladys);
  w.cameras.camera.set(PERSON, true);
  for (let i = 0; i < 40 && w.fake.lastState(ids.feature('person')) !== 1; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(w.fake.lastState(ids.feature('person')), 1);
});

test('a feature-less command is refused', async (t) => {
  const w = await world(t);
  await createAll(w);
  const device = w.fake.discoveredDevices[0];
  const ack = await w.fake.setValue(device, device.features[1], 1);
  assert.equal(ack.success, false);
});

test('Gladys asks for an image', async (t) => {
  const w = await world(t);
  await createAll(w);
  const device = w.fake.discoveredDevices[0];
  const ack = await w.fake.getImage(device);
  assert.equal(ack.success, true);
  assert.match(ack.data.image, /^image\/jpg;base64,/);
  w.cameras.camera.down = true;
  w.clock.advance(60_000);
  const failed = await w.fake.getImage(device);
  assert.equal(failed.success, false);
  assert.match(failed.error.fr, /Aucune image/);
});

// --- Actions: green on success, red with the text in every language on failure ---

test('action test_connection: green with the cameras, red without any', async (t) => {
  const w = await world(t);
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /Wisenet PNM-9084RQZ, 4 canaux, OK/);
  const empty = await world(t, { config: { ...BASE_CONFIG, hosts: '' } });
  const failed = await empty.fake.action('test_connection', {});
  assert.equal(failed.success, false);
  assert.match(failed.error.fr, /Saisissez l'adresse/);
});

test('action stream_url: the RTSP address without the password; red without a camera', async (t) => {
  const w = await world(t);
  await createAll(w);
  const ack = await w.fake.action('stream_url', { camera: cameraIds(w.gladys).device });
  assert.equal(ack.success, true);
  assert.match(
    ack.data.message.en,
    /rtsp:\/\/admin:PASSWORD@192\.0\.2\.10:554\/profile2\/media\.smp$/,
  );
  assert.ok(!JSON.stringify(ack).includes(PASSWORD));
  const multi = await w.fake.action('stream_url', { camera: multiIds(w.gladys, 2).device });
  assert.match(multi.data.message.en, /192\.0\.2\.12:554\/1\/profile2\/media\.smp$/);
  const failed = await w.fake.action('stream_url', {});
  assert.equal(failed.success, false);
  assert.equal(failed.error.fr, 'Choisissez une caméra.');
});

test('scene action refresh_snapshot: green, red when the camera is down', async (t) => {
  const w = await world(t);
  await createAll(w);
  const camera = cameraIds(w.gladys).device;
  const ack = await w.fake.sceneAction('refresh_snapshot', { camera });
  assert.equal(ack.success, true);
  w.cameras.camera.down = true;
  await w.read();
  await w.read();
  const failed = await w.fake.sceneAction('refresh_snapshot', { camera });
  assert.equal(failed.success, false);
  assert.equal(failed.error.fr, 'La caméra ne répond pas pour le moment.');
  const unknown = await w.fake.sceneAction('refresh_snapshot', { camera: 'ext:x:y' });
  assert.equal(unknown.success, false);
  assert.match(unknown.error.fr, /plus configurée/);
});

test('scene action set_output: refused by default, a pulse once allowed, red on a missing output', async (t) => {
  const w = await world(t);
  await createAll(w);
  const device = cameraIds(w.gladys).device;
  const refused = await w.fake.sceneAction('set_output', { device, output: '1', mode: 'on' });
  assert.equal(refused.success, false);
  assert.match(refused.error.fr, /désactivé/);
  assert.deepEqual(w.cameras.camera.outputCommands, []);

  await w.fake.configUpdated({ ...BASE_CONFIG, allow_outputs: true });
  const ack = await w.fake.sceneAction('set_output', { device, output: '1', mode: 'pulse_5' });
  assert.equal(ack.success, true);
  assert.deepEqual(w.cameras.camera.outputCommands, [
    { output: 1, state: 'On' },
    { output: 1, state: 'Off' },
  ]);
  const missing = await w.fake.sceneAction('set_output', { device, output: '2', mode: 'on' });
  assert.equal(missing.success, false);
  assert.equal(missing.error.fr, "Cette caméra n'a pas cette sortie d'alarme.");
  w.cameras.camera.down = true;
  const down = await w.fake.sceneAction('set_output', { device, output: '1', mode: 'off' });
  assert.equal(down.success, false);
  assert.match(down.error.fr, /n'a pas piloté/);
});

// --- Widget ---------------------------------------------------------------------

test('widget: tiles, the detections with their image, the states; settings hide them', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.clock.advance(60_000);
  await w.event('camera', PERSON, true);
  await w.event('camera', 'Channel.0.MotionDetection', true); // not listed: the camera tells persons
  await w.event('legacy', 'Channel.0.MotionDetection', true); // listed: no AI
  await w.event('legacy', 'Channel.0.AudioDetection', true); // never listed
  const ack = await w.fake.widgetGet(WIDGET_KEY, { settings: {}, language: 'fr' });
  assert.equal(ack.success, true);
  const components = ack.data.content.components;
  assert.deepEqual(
    components.map((component) => component.type),
    ['value', 'value', 'card-list', 'status'],
  );
  assert.equal(components[0].value, '6/6');
  assert.equal(components[1].value, 2);
  const titles = components[2].items.map((item) => item.title);
  assert.deepEqual(titles, ['Mouvement · Wisenet SNO-6084R', 'Personne · Wisenet XNV-8082R']);
  const image = components[2].items[1].image;
  assert.ok(image);
  const thumbnail = await w.fake.widgetGetImage(image);
  assert.equal(thumbnail.success, true);

  const hidden = await w.fake.widgetGet(WIDGET_KEY, {
    settings: { show_detections: false, show_status: false },
    language: 'en',
  });
  assert.deepEqual(
    hidden.data.content.components.map((component) => component.type),
    ['value', 'value'],
  );
  const one = await w.fake.widgetGet(WIDGET_KEY, {
    settings: { device: legacyIds(w.gladys).device },
    language: 'en',
  });
  assert.equal(one.data.content.components[0].value, '1/1');
  assert.equal(one.data.content.components[1].value, 1);
  const unknown = await w.fake.widgetGet(WIDGET_KEY, {
    settings: { device: 'ext:gone' },
    language: 'de',
  });
  assert.match(unknown.data.content.components[0].text, /nicht mehr konfiguriert/);
});

test('widget: the names given in Gladys; a message when nothing is configured', async (t) => {
  const w = await world(t);
  await createAll(w);
  const created = w.fake.discoveredDevices[0];
  await w.fake.deviceUpdated({ ...created, name: 'Portail' });
  const ack = await w.fake.widgetGet(WIDGET_KEY, { settings: {}, language: 'fr' });
  const status = ack.data.content.components.find((component) => component.type === 'status');
  assert.equal(status.items[0].label, 'Portail');
  const empty = await world(t, { config: { ...BASE_CONFIG, hosts: '' } });
  const message = await empty.fake.widgetGet(WIDGET_KEY, { settings: {}, language: 'es' });
  assert.match(message.data.content.components[0].text, /Introduzca la dirección/);
});

test('connection status without a password or with a bad address', async (t) => {
  const noPassword = await world(t, { config: { ...BASE_CONFIG, password: '' } });
  assert.equal(noPassword.fake.connectionStatus.connected, false);
  assert.match(noPassword.fake.connectionStatus.message.en, /password/);
  const bad = await world(t, { config: { ...BASE_CONFIG, hosts: 'bad_host!' } });
  assert.match(bad.fake.connectionStatus.message.en, /Address not understood/);
  assert.ok(new FakeWisenet({ name: 'camera' }));
});

// --- Safety of the alarm outputs and stability of the ids ---------------------------

test('a pulse running when the integration stops: the output is switched off first', async (t) => {
  const w = await createWorld({
    config: { ...BASE_CONFIG, allow_outputs: true },
    timings: { secondMs: 60_000 },
  });
  await createAll(w);
  const device = cameraIds(w.gladys).device;
  const action = w.fake.sceneAction('set_output', { device, output: '1', mode: 'pulse_5' });
  for (let i = 0; i < 50 && w.cameras.camera.outputCommands.length === 0; i += 1) {
    await settle();
  }
  assert.deepEqual(w.cameras.camera.outputCommands, [{ output: 1, state: 'On' }]);
  await w.app.stop();
  assert.deepEqual(w.cameras.camera.outputCommands, [
    { output: 1, state: 'On' },
    { output: 1, state: 'Off' },
  ]);
  assert.equal((await action).success, true);
  t.after(() => {});
});

test('a pulse whose "on" fails is switched off anyway, and shown in red', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, allow_outputs: true } });
  await createAll(w);
  const camera = w.cameras.camera;
  const handle = camera.handle.bind(camera);
  let lost = true;
  // The camera executes "On" but the answer is lost (timeout).
  t.mock.method(camera, 'handle', (request) => {
    const answer = handle(request);
    if (lost && request.path.includes('State=On') && answer.status === 200) {
      lost = false;
      return { status: 200, headers: {}, body: Buffer.from('NG\r\nError Code: 0\r\n') };
    }
    return answer;
  });
  const ack = await w.fake.sceneAction('set_output', {
    device: cameraIds(w.gladys).device,
    output: '1',
    mode: 'pulse_1',
  });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /n'a pas piloté/);
  assert.deepEqual(camera.outputCommands.at(-1), { output: 1, state: 'Off' });
  assert.equal(camera.events.get('AlarmOutput.1'), 'False');
});

test('scene action set_output refuses an unknown command instead of guessing', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, allow_outputs: true } });
  await createAll(w);
  const ack = await w.fake.sceneAction('set_output', {
    device: cameraIds(w.gladys).device,
    output: '1',
    mode: 'open_forever',
  });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /commande inconnue/);
  assert.deepEqual(w.cameras.camera.outputCommands, []);
});

test('a multi-channel device keeps its ids when it lists fewer channels', async (t) => {
  const w = await world(t);
  const before = w.fake.discoveredDevices.map((device) => device.external_id).sort();
  const multi = w.cameras.multisensor;
  for (const key of [...multi.events.keys()]) {
    if (/^Channel\.[123]\./.test(key)) {
      multi.events.delete(key);
    }
  }
  multi.noProfiles = true;
  await w.fake.scanRequest();
  const after = w.fake.discoveredDevices.map((device) => device.external_id).sort();
  assert.deepEqual(after, before);
  assert.ok(after.includes(multiIds(w.gladys, 4).device));
});

test('widget on one camera: the error of another camera is not shown', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.cameras.legacy.down = true;
  await w.read();
  await w.read();
  const ack = await w.fake.widgetGet(WIDGET_KEY, {
    settings: { device: cameraIds(w.gladys).device },
    language: 'en',
  });
  const texts = ack.data.content.components.filter((component) => component.type === 'text');
  assert.deepEqual(
    texts.map((component) => component.text),
    ['No detection since the integration started.'],
  );
});

test('a stop during the "on" of a pulse still switches the output off', async () => {
  const w = await createWorld({ config: { ...BASE_CONFIG, allow_outputs: true } });
  await createAll(w);
  const action = w.fake.sceneAction('set_output', {
    device: cameraIds(w.gladys).device,
    output: '1',
    mode: 'pulse_5',
  });
  await settle(2); // the "on" is on its way
  await w.app.stop();
  assert.deepEqual(w.cameras.camera.outputCommands, [
    { output: 1, state: 'On' },
    { output: 1, state: 'Off' },
  ]);
  await action;
});

test('a recorder keeps channel ids even with one camera', async (t) => {
  const cameras = createCameras();
  cameras.legacy.deviceInfo = cameras.legacy.deviceInfo.replace('DeviceType=NWC', 'DeviceType=NVR');
  const w = await world(t, { cameras });
  assert.ok(
    w.fake.discoveredDevices.some((device) => device.external_id.endsWith(':ZC5V6V2F30001-ch1')),
  );
  await w.fake.action('stream_url', { camera: w.fake.discoveredDevices[1].external_id });
});
