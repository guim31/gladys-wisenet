// -----------------------------------------------------------------------------
// SUNAPI: the parsing of the real answer formats (test/fixtures/sunapi) and the
// client against the fake camera: Digest with the nonce kept, an expired
// nonce, a refused password that is never sent again, the lockout (490), `NG`
// errors, snapshots sized for Gladys.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fittedSnapshot, fitsCamera } from '../src/image.js';
import { ERROR_KINDS, SunapiClient } from '../src/sunapi/client.js';
import {
  KINDS,
  kindOfKey,
  parseEventStatus,
  parseKeyValues,
  parseNg,
  parseVideoProfiles,
  snapshotProfiles,
} from '../src/sunapi/parse.js';
import { FakeWisenet, PASSWORD, USERNAME, network } from './helpers/fakeWisenet.js';

const fixture = (name) =>
  readFileSync(new URL(`./fixtures/sunapi/${name}`, import.meta.url), 'latin1');

const ORIGIN = 'http://192.0.2.10';

function client(camera, password = PASSWORD) {
  return new SunapiClient({
    origin: ORIGIN,
    username: USERNAME,
    password,
    transport: network({ [ORIGIN]: camera }),
  });
}

test('Key=Value answers: CRLF, empty values, comments', () => {
  const values = parseKeyValues(fixture('camera-deviceinfo.txt'));
  assert.equal(values.get('Model'), 'XNV-8082R');
  assert.equal(values.get('SerialNumber'), 'ZN7A70002BX');
  assert.equal(values.get('DeviceLocation'), '');
  assert.equal(parseKeyValues('# comment\r\nA=1=2\r\n=x\r\n').get('A'), '1=2');
});

test('an NG answer gives its code and details', () => {
  assert.deepEqual(parseNg(fixture('ng-600.txt')), { code: '600', details: 'Submenu Not Found' });
  assert.deepEqual(parseNg('NG\r\nError Code: 608\r\nError Details: Not Authorized\r\n'), {
    code: '608',
    details: 'Not Authorized',
  });
  assert.equal(parseNg('Model=XNV-8082R'), null);
});

test('the event keys: what each one means, what is left out', () => {
  assert.equal(kindOfKey('MotionDetection'), KINDS.MOTION);
  assert.equal(kindOfKey('MotionDetection.RegionID.1'), null);
  assert.equal(kindOfKey('MotionDetection.RegionID.1.Level'), null);
  assert.equal(kindOfKey('Tampering'), KINDS.TAMPER);
  assert.equal(kindOfKey('AudioDetection'), KINDS.AUDIO);
  assert.equal(kindOfKey('AudioAnalytics.GlassBreak'), KINDS.AUDIO);
  assert.equal(kindOfKey('ObjectDetection.Person'), KINDS.PERSON);
  assert.equal(kindOfKey('ObjectDetection.Vehicle'), KINDS.VEHICLE);
  assert.equal(kindOfKey('VideoAnalytics.ObjectDetection.Person'), KINDS.PERSON);
  assert.equal(kindOfKey('ObjectDetection.Face'), null);
  assert.equal(kindOfKey('ObjectDetection.LicensePlate'), null);
  assert.equal(kindOfKey('VideoAnalytics.Passing'), KINDS.ANALYTICS);
  assert.equal(kindOfKey('VideoAnalytics.Loitering'), KINDS.ANALYTICS);
  assert.equal(kindOfKey('DefocusDetection'), null);
  assert.equal(kindOfKey('FogDetection'), null);
});

test('the event status of an AI camera: every kind announced, ports, one value per kind', () => {
  const status = parseEventStatus(fixture('camera-eventstatus.txt'));
  assert.deepEqual([...status.channels.keys()], [0]);
  assert.deepEqual([...status.channels.get(0).keys()].sort(), [
    'analytics',
    'audio',
    'motion',
    'person',
    'tamper',
    'vehicle',
  ]);
  assert.ok([...status.channels.get(0).values()].every((value) => value === false));
  assert.deepEqual([...status.inputs], [[1, false]]);
  assert.deepEqual([...status.outputs], [[1, false]]);
  // An IVA kind is on when one of its rules is.
  const on = parseEventStatus(
    fixture('camera-eventstatus.txt').replace(
      'VideoAnalytics.Intrusion=False',
      'VideoAnalytics.Intrusion=True',
    ),
  );
  assert.equal(on.channels.get(0).get('analytics'), true);
  // A region detail never switches the channel.
  const region = parseEventStatus(
    'Channel.0.MotionDetection=False\r\nChannel.0.MotionDetection.RegionID.1=True\r\n',
  );
  assert.equal(region.channels.get(0).get('motion'), false);
});

test('the event status of a multi-sensor camera has four channels', () => {
  const status = parseEventStatus(fixture('multisensor-eventstatus.txt'));
  assert.deepEqual([...status.channels.keys()], [0, 1, 2, 3]);
  assert.deepEqual([...status.channels.get(3).keys()].sort(), ['motion', 'tamper']);
});

test('video profiles, and the profiles a snapshot is taken from', () => {
  const camera = parseVideoProfiles(fixture('camera-videoprofile.txt')).get(0);
  assert.deepEqual(
    camera.map((profile) => [profile.number, profile.width]),
    [
      [1, 3328],
      [2, 3328],
      [3, 3328],
      [4, 640],
    ],
  );
  assert.deepEqual(snapshotProfiles(camera), [4]);
  const legacy = parseVideoProfiles(fixture('legacy-videoprofile.txt')).get(0);
  assert.deepEqual(snapshotProfiles(legacy), [1, 3]); // 1920 first, then 320
  assert.deepEqual(snapshotProfiles([]), [null]);
  assert.deepEqual(snapshotProfiles(undefined), [null]);
});

test('Digest: the first request learns the challenge, the next ones reuse the nonce', async () => {
  const camera = new FakeWisenet({ name: 'camera' });
  const sunapi = client(camera);
  const info = await sunapi.deviceInfo();
  assert.equal(info.model, 'XNV-8082R');
  assert.equal(info.serial, 'ZN7A70002BX');
  assert.equal(info.mac, '00:09:18:A1:B2:C3');
  assert.equal(camera.requests.length, 2); // 401, then the answer
  await sunapi.eventStatus();
  await sunapi.eventStatus();
  assert.equal(camera.requests.length, 4, 'one request per read once the nonce is known');
  // An expired nonce: answered once more, not a refused password.
  camera.expireNonces();
  await sunapi.eventStatus();
  assert.equal(camera.requests.length, 6);
  assert.equal(sunapi.blocked, null);
  assert.equal(camera.failedLogins, 0);
});

test('a refused password is sent once, then never again until unblocked', async () => {
  const camera = new FakeWisenet({ name: 'camera' });
  const sunapi = client(camera, 'wrong');
  await assert.rejects(sunapi.deviceInfo(), { kind: ERROR_KINDS.AUTH });
  assert.equal(camera.failedLogins, 1);
  const sent = camera.requests.length;
  await assert.rejects(sunapi.eventStatus(), { kind: ERROR_KINDS.AUTH });
  await assert.rejects(sunapi.eventStatus(), { kind: ERROR_KINDS.AUTH });
  assert.equal(camera.requests.length, sent, 'nothing sent while blocked');
  assert.equal(camera.failedLogins, 1, 'the camera never counts a second failure');
  sunapi.unblock();
  await assert.rejects(sunapi.eventStatus(), { kind: ERROR_KINDS.AUTH });
  assert.equal(camera.failedLogins, 2);
});

test('a locked account (490) is its own error, and blocks the client', async () => {
  const camera = new FakeWisenet({ name: 'camera' });
  camera.locked = true;
  const sunapi = client(camera);
  await assert.rejects(sunapi.deviceInfo(), { kind: ERROR_KINDS.BLOCKED, status: 490 });
  assert.ok(sunapi.blocked);
});

test('network errors and answers that are not SUNAPI', async () => {
  const camera = new FakeWisenet({ name: 'camera' });
  camera.down = true;
  await assert.rejects(client(camera).deviceInfo(), { kind: ERROR_KINDS.UNREACHABLE });
  const timeout = new SunapiClient({
    origin: ORIGIN,
    username: USERNAME,
    password: PASSWORD,
    transport: {
      request: async () => {
        const err = new Error('No answer within 8 s');
        err.code = 'ETIMEDOUT';
        throw err;
      },
    },
  });
  await assert.rejects(timeout.eventStatus(), { kind: ERROR_KINDS.TIMEOUT });
  const web = new SunapiClient({
    origin: ORIGIN,
    username: USERNAME,
    password: PASSWORD,
    transport: {
      request: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: Buffer.from('<html>router</html>'),
      }),
    },
  });
  await assert.rejects(web.deviceInfo(), { kind: ERROR_KINDS.NOT_SUNAPI });
  const missing = new SunapiClient({
    origin: ORIGIN,
    username: USERNAME,
    password: PASSWORD,
    transport: { request: async () => ({ status: 404, headers: {}, body: Buffer.from('') }) },
  });
  await assert.rejects(missing.deviceInfo(), { kind: ERROR_KINDS.NOT_SUNAPI });
});

test('an NG answer is an error with its code', async () => {
  const camera = new FakeWisenet({ name: 'camera' });
  camera.noProfiles = true;
  await assert.rejects(client(camera).videoProfiles(), {
    kind: ERROR_KINDS.UNSUPPORTED,
    code: '600',
  });
});

test('snapshots: the chosen profile, and a smaller one when the image is too large', async () => {
  const camera = new FakeWisenet({ name: 'legacy' });
  const sunapi = client(camera);
  const asked = [];
  const image = await fittedSnapshot(
    (profile) => {
      asked.push(profile);
      return sunapi.snapshot(0, profile);
    },
    [1, 3],
  );
  assert.deepEqual(asked, [1, 3]);
  assert.match(image, /^image\/jpg;base64,\/9j\//);
  assert.ok(image.length <= 150 * 1024);
  const snapshots = camera.requests.filter((request) => request.path.includes('snapshot'));
  assert.match(
    snapshots.at(-1).path,
    /video\.cgi\?msubmenu=snapshot&action=view&Channel=0&Profile=3$/,
  );
  await assert.rejects(
    fittedSnapshot((profile) => sunapi.snapshot(0, profile), [1]),
    /larger than the 150 KB/,
  );
  await assert.rejects(
    fittedSnapshot(async () => Buffer.from('NG'), [null]),
    /not a JPEG/,
  );
  assert.equal(fitsCamera(Buffer.alloc(100)), true);
});

test('the alarm output command', async () => {
  const camera = new FakeWisenet({ name: 'camera' });
  const sunapi = client(camera);
  await sunapi.setOutput(1, true);
  await sunapi.setOutput(1, false);
  assert.deepEqual(camera.outputCommands, [
    { output: 1, state: 'On' },
    { output: 1, state: 'Off' },
  ]);
  assert.ok(
    camera.requests.some((request) =>
      request.path.endsWith(
        '/stw-cgi/io.cgi?msubmenu=alarmoutput&action=control&AlarmOutput.1.State=On',
      ),
    ),
  );
  await assert.rejects(sunapi.setOutput(3, true), { kind: ERROR_KINDS.UNSUPPORTED });
});

test('a locked account is tried again after a while, a refused password never', async () => {
  const camera = new FakeWisenet({ name: 'camera' });
  camera.locked = true;
  let time = 0;
  const sunapi = new SunapiClient({
    origin: ORIGIN,
    username: USERNAME,
    password: PASSWORD,
    transport: network({ [ORIGIN]: camera }),
    now: () => time,
    lockRetryMs: 1000,
  });
  await assert.rejects(sunapi.eventStatus(), { kind: ERROR_KINDS.BLOCKED });
  const sent = camera.requests.length;
  await assert.rejects(sunapi.eventStatus(), { kind: ERROR_KINDS.BLOCKED });
  assert.equal(camera.requests.length, sent);
  camera.locked = false;
  time = 1000;
  await sunapi.eventStatus();
  assert.equal(sunapi.blocked, null);
});

test('a firmware that refuses every reused nonce: the client stops reusing them', async () => {
  const camera = new FakeWisenet({ name: 'camera' });
  const sunapi = client(camera);
  await sunapi.eventStatus();
  for (let i = 0; i < 4; i += 1) {
    camera.expireNonces();
    await sunapi.eventStatus();
  }
  assert.equal(sunapi.reuseNonce, false);
  assert.equal(camera.failedLogins, 0);
  const sent = camera.requests.length;
  await sunapi.eventStatus();
  assert.equal(camera.requests.length, sent + 2, 'one challenge per request from now on');
});

test('one request at a time; an output command goes before the waiting reads', async () => {
  const camera = new FakeWisenet({ name: 'camera' });
  const inner = network({ [ORIGIN]: camera });
  let inFlight = 0;
  let most = 0;
  const order = [];
  const sunapi = new SunapiClient({
    origin: ORIGIN,
    username: USERNAME,
    password: PASSWORD,
    transport: {
      async request(url, options) {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 2));
        try {
          return await inner.request(url, options);
        } finally {
          inFlight -= 1;
          if (options.headers.Authorization) {
            order.push(url.includes('io.cgi') ? 'output' : 'read');
          }
        }
      },
    },
  });
  await Promise.all([
    sunapi.eventStatus(),
    sunapi.eventStatus(),
    sunapi.eventStatus(),
    sunapi.setOutput(1, true),
  ]);
  assert.equal(most, 1);
  assert.deepEqual(order, ['read', 'output', 'read', 'read']);
  assert.equal(sunapi.reuseNonce, true);
});
