// -----------------------------------------------------------------------------
// What the integration writes at the default level (info): the lifecycle
// only. A normal cycle (reads, detections, images, scene events, widget)
// writes nothing; a failure that repeats is logged once, and its end once.
// Never a password of the configuration. (From guim31/gladys-axis.)
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_CONFIG, PASSWORD, cameraIds, createAll, createWorld } from './helpers/world.js';

/** Capture the lines of the SDK logger at a level. */
function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  const lines = [];
  const record =
    (stream) =>
    (...args) =>
      lines.push({
        stream,
        text: args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '),
      });
  t.mock.method(console, 'log', record('out'));
  t.mock.method(console, 'error', record('err'));
  t.mock.method(console, 'warn', record('err'));
  return {
    lines,
    clear: () => lines.splice(0),
    texts: () => lines.map((line) => line.text),
  };
}

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const PERSON = 'Channel.0.ObjectDetection.Person';
// The message, without the date, level and logger name.
const bare = (logs) => logs.texts().map((text) => text.replace(/^(\[[^\]]*\] ){3}/, ''));

test('a normal cycle writes nothing at info', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  assert.ok(
    logs.texts().some((text) => text.includes('Connected to Wisenet XNV-8082R at 192.0.2.10')),
    'the start is logged',
  );
  await createAll(w);
  logs.clear();
  for (let i = 0; i < 3; i += 1) {
    w.clock.advance(60_000);
    await w.event('camera', PERSON, true);
    await w.event('camera', 'Channel.0.MotionDetection', true);
    await w.event('legacy', 'AlarmInput.1', true);
    await w.event('camera', PERSON, false);
    await w.event('camera', 'Channel.0.MotionDetection', false);
    await w.event('legacy', 'AlarmInput.1', false);
    await w.hub.snapshotAll();
    await w.fake.widgetGet('wisenet', { settings: {}, language: 'en' });
  }
  assert.deepEqual(logs.texts(), []);
  assert.ok(w.fake.sceneEvents.length >= 6);
});

test('a camera that stays down is logged once, and once when it is back', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  logs.clear();
  w.cameras.camera.down = true;
  for (let i = 0; i < 6; i += 1) {
    await w.read();
  }
  assert.deepEqual(bare(logs), ['Wisenet XNV-8082R at 192.0.2.10 is offline']);
  logs.clear();
  w.cameras.camera.down = false;
  await w.read();
  await w.read();
  assert.deepEqual(bare(logs), ['Wisenet XNV-8082R at 192.0.2.10 is online again']);
});

test('a refused password is logged once; never a password', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t, { config: { ...BASE_CONFIG, password: 'Wrong-Secret-9' } });
  for (let i = 0; i < 4; i += 1) {
    await w.read();
  }
  const refused = logs.texts().filter((text) => /refused the user name or the password/.test(text));
  assert.equal(refused.length, 3, 'one line per camera');
  for (const text of logs.texts()) {
    assert.ok(!text.includes('Wrong-Secret-9'), text);
  }
});

test('a user command is one line; the stream address never holds the password', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t, { config: { ...BASE_CONFIG, allow_outputs: true } });
  await createAll(w);
  logs.clear();
  const camera = cameraIds(w.gladys).device;
  await w.fake.action('stream_url', { camera });
  await w.fake.sceneAction('refresh_snapshot', { camera });
  await w.fake.sceneAction('set_output', { device: camera, output: '1', mode: 'pulse_1' });
  assert.equal(logs.texts().length, 3);
  for (const text of logs.texts()) {
    assert.ok(!text.includes(PASSWORD), text);
  }
});

test('LOG_LEVEL=debug shows the reads; never a password', async (t) => {
  const logs = captureLogs(t, 'debug');
  const w = await world(t);
  w.cameras.camera.down = true;
  await w.read();
  await w.event('legacy', 'Channel.0.MotionDetection', true);
  assert.ok(logs.texts().some((text) => text.includes('does not answer')));
  assert.ok(logs.texts().some((text) => text.includes(': motion')));
  for (const text of logs.texts()) {
    assert.ok(!text.includes(PASSWORD), text);
  }
});
