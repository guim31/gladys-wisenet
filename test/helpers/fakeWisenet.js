// -----------------------------------------------------------------------------
// A fake Wisenet camera speaking SUNAPI, built from the answers in
// test/fixtures/sunapi: HTTP Digest (MD5, qop auth, nonces that expire), the
// lockout after five refused logins (HTTP 490), `Key=Value` answers, `NG`
// errors, snapshots per video profile and the alarm outputs.
//
// It serves the integration in two ways: in memory through `network()` (the
// transport seam of src/sunapi/transport.js), and over real HTTP through
// `serve()` (the Docker checks, scripts/fake-camera.mjs).
// -----------------------------------------------------------------------------

import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';

export const USERNAME = 'admin';
export const PASSWORD = 'Wisenet-Test-1';

const fixture = (name) =>
  readFileSync(new URL(`../fixtures/sunapi/${name}`, import.meta.url), 'latin1');

const md5 = (text) => createHash('md5').update(text, 'utf8').digest('hex');

export const SMALL_JPEG = readFileSync(
  new URL('../fixtures/sunapi/snapshot-small.jpg', import.meta.url),
);

/** A JPEG of `size` bytes: the small one, padded by comment segments. */
export function jpegOfSize(size) {
  const parts = [SMALL_JPEG.subarray(0, 2)];
  let length = SMALL_JPEG.length;
  while (length < size) {
    const chunk = Math.min(65_533, size - length);
    const segment = Buffer.alloc(chunk + 4, 0x20);
    segment[0] = 0xff;
    segment[1] = 0xfe;
    segment.writeUInt16BE(chunk + 2, 2);
    parts.push(segment);
    length += segment.length;
  }
  parts.push(SMALL_JPEG.subarray(2));
  return Buffer.concat(parts);
}

const parseAuthorization = (header) => {
  const match = String(header ?? '').match(/^Digest\s+(.*)$/is);
  if (!match) {
    return null;
  }
  const params = {};
  for (const [, key, quoted, bare] of match[1].matchAll(
    /([a-z0-9_-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^,\s]*))/gi,
  )) {
    params[key.toLowerCase()] = quoted !== undefined ? quoted.replace(/\\(.)/g, '$1') : bare;
  }
  return params;
};

export class FakeWisenet {
  /**
   * @param {object} options
   * @param {string} options.name fixtures prefix: camera, legacy, multisensor
   * @param {string} [options.password]
   * @param {number} [options.largeWidth] profiles at least this wide give a too large JPEG
   */
  constructor({ name, password = PASSWORD, largeWidth = 1280 }) {
    this.name = name;
    this.password = password;
    this.deviceInfo = fixture(`${name}-deviceinfo.txt`);
    this.profiles = fixture(`${name}-videoprofile.txt`);
    this.mac = this.deviceInfo.match(/ConnectedMACAddress=(\S+)/)?.[1] ?? '00:00:00:00:00:00';
    this.realm = `iPolis_${this.mac}`;
    // The event status, in the order of the fixture.
    this.events = new Map(
      fixture(`${name}-eventstatus.txt`)
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => line.split('=')),
    );
    this.largeWidth = largeWidth;
    this.nonces = new Map(); // nonce → last nc
    this.failedLogins = 0;
    this.locked = false;
    this.down = false;
    this.requests = [];
    this.outputCommands = [];
    this.noProfiles = false;
  }

  /** Switch an event key on or off: `set('Channel.0.ObjectDetection.Person', true)`. */
  set(key, on) {
    this.events.set(key, on ? 'True' : 'False');
  }

  /** Expire every nonce: the next request with an old one gets a fresh 401. */
  expireNonces() {
    this.nonces.clear();
  }

  challenge(stale = false) {
    const nonce = randomBytes(12).toString('hex');
    this.nonces.set(nonce, 0);
    return {
      status: 401,
      headers: {
        'www-authenticate': `Digest realm="${this.realm}", nonce="${nonce}", qop="auth"${stale ? ', stale=TRUE' : ''}`,
        'content-type': 'text/html',
      },
      body: Buffer.from('<html><body>401 Unauthorized</body></html>'),
    };
  }

  /** Check the Digest answer; null when accepted, else the answer to send. */
  authenticate(method, path, header) {
    const auth = parseAuthorization(header);
    if (!auth) {
      return this.challenge();
    }
    if (!this.nonces.has(auth.nonce)) {
      return this.challenge(true);
    }
    const nc = parseInt(auth.nc, 16);
    if (!(nc > this.nonces.get(auth.nonce))) {
      return this.challenge(true); // a replayed counter
    }
    const ha1 = md5(`${auth.username}:${this.realm}:${this.password}`);
    const ha2 = md5(`${method}:${auth.uri}`);
    const expected = md5(`${ha1}:${auth.nonce}:${auth.nc}:${auth.cnonce}:auth:${ha2}`);
    if (auth.username !== USERNAME || auth.response !== expected || auth.uri !== path) {
      this.failedLogins += 1;
      if (this.failedLogins >= 5) {
        this.locked = true;
      }
      return this.challenge();
    }
    this.nonces.set(auth.nonce, nc);
    this.failedLogins = 0;
    return null;
  }

  text(body, status = 200) {
    return { status, headers: { 'content-type': 'text/plain' }, body: Buffer.from(body, 'latin1') };
  }

  /** One HTTP request → { status, headers, body }. */
  handle({ method = 'GET', path, headers = {} }) {
    this.requests.push({ path, authorized: Boolean(headers.authorization) });
    if (this.locked) {
      return this.text('Account is blocked', 490);
    }
    const refused = this.authenticate(method, path, headers.authorization);
    if (refused) {
      return this.locked ? this.text('Account is blocked', 490) : refused;
    }
    const url = new URL(path, 'http://camera');
    const q = (key) => url.searchParams.get(key);
    const cgi = url.pathname;
    if (cgi === '/stw-cgi/system.cgi' && q('msubmenu') === 'deviceinfo') {
      return this.text(this.deviceInfo);
    }
    if (cgi === '/stw-cgi/eventstatus.cgi' && q('msubmenu') === 'eventstatus') {
      return this.text([...this.events].map(([key, value]) => `${key}=${value}\r\n`).join(''));
    }
    if (cgi === '/stw-cgi/media.cgi' && q('msubmenu') === 'videoprofile') {
      return this.noProfiles ? this.text(fixture('ng-600.txt')) : this.text(this.profiles);
    }
    if (cgi === '/stw-cgi/video.cgi' && q('msubmenu') === 'snapshot') {
      const channel = Number(q('Channel') ?? 0);
      const profile = q('Profile');
      const width = Number(
        this.profiles.match(
          new RegExp(`Channel\\.${channel}\\.Profile\\.${profile ?? 1}\\.Resolution=(\\d+)x`),
        )?.[1] ?? 1920,
      );
      if (profile && !this.profiles.includes(`Channel.${channel}.Profile.${profile}.`)) {
        return this.text(fixture('ng-600.txt'));
      }
      const body = width >= this.largeWidth ? jpegOfSize(200_000) : SMALL_JPEG;
      return { status: 200, headers: { 'content-type': 'image/jpeg' }, body };
    }
    if (cgi === '/stw-cgi/io.cgi' && q('msubmenu') === 'alarmoutput' && q('action') === 'control') {
      const entry = [...url.searchParams].find(([key]) => /^AlarmOutput\.\d+\.State$/.test(key));
      const number = entry?.[0].split('.')[1];
      if (!entry || !this.events.has(`AlarmOutput.${number}`)) {
        return this.text(fixture('ng-600.txt'));
      }
      this.outputCommands.push({ output: Number(number), state: entry[1] });
      this.set(`AlarmOutput.${number}`, entry[1] === 'On');
      return this.text('OK\r\n');
    }
    return this.text(fixture('ng-600.txt'));
  }
}

/** The in-memory transport: origin → fake camera. */
export function network(cameras) {
  return {
    async request(url, { method = 'GET', headers = {} } = {}) {
      const target = new URL(url);
      const camera = cameras[target.origin];
      if (!camera || camera.down) {
        const err = new Error(`connect ECONNREFUSED ${target.host}`);
        err.code = 'ECONNREFUSED';
        throw err;
      }
      await new Promise((resolve) => setImmediate(resolve));
      const lower = Object.fromEntries(
        Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
      );
      return camera.handle({ method, path: `${target.pathname}${target.search}`, headers: lower });
    },
  };
}

/** Serve a fake camera over real HTTP (Docker checks). */
export function serve(camera, port = 80, host = '0.0.0.0') {
  const server = http.createServer((req, res) => {
    const answer = camera.handle({ method: req.method, path: req.url, headers: req.headers });
    res.writeHead(answer.status, answer.headers);
    res.end(answer.body);
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}
