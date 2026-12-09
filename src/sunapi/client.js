// -----------------------------------------------------------------------------
// SUNAPI client of one Wisenet camera (or recorder): HTTP Digest, one request
// at a time, and the few CGIs the integration needs.
//
// Passwords: a Wisenet device locks an account after five failed logins in a
// row (HTTP 490 then, for a while). A password refused once is therefore never
// sent again on its own: the client stays `blocked` until the configuration
// changes or the user runs "Test the connection" (unblock()).
//
// Digest: the challenge of the last 401 is kept and answered again with a
// growing `nc`, so a poll every second costs one request, not two. An expired
// nonce (401 to a reused challenge) is answered once with the new challenge;
// only a 401 to a fresh challenge is a refused password.
// -----------------------------------------------------------------------------

import { authorization, basicAuthorization, parseChallenges } from './digest.js';
import { parseEventStatus, parseKeyValues, parseNg, parseVideoProfiles } from './parse.js';
import { defaultTransport } from './transport.js';

export const ERROR_KINDS = Object.freeze({
  AUTH: 'auth',
  BLOCKED: 'blocked',
  UNREACHABLE: 'unreachable',
  TIMEOUT: 'timeout',
  NOT_SUNAPI: 'not_sunapi',
  UNSUPPORTED: 'unsupported',
  HTTP: 'http',
});

export class SunapiError extends Error {
  constructor(message, kind, { status = null, code = null } = {}) {
    super(message);
    this.name = 'SunapiError';
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

// What a Wisenet device answers once an account is locked.
const LOCKED_STATUS = 490;

const PATHS = {
  deviceInfo: '/stw-cgi/system.cgi?msubmenu=deviceinfo&action=view',
  eventStatus: '/stw-cgi/eventstatus.cgi?msubmenu=eventstatus&action=check',
  videoProfiles: '/stw-cgi/media.cgi?msubmenu=videoprofile&action=view',
};

const transportKind = (err) =>
  err?.code === 'ETIMEDOUT' ? ERROR_KINDS.TIMEOUT : ERROR_KINDS.UNREACHABLE;

export class SunapiClient {
  /**
   * @param {object} options
   * @param {string} options.origin `http://192.0.2.10`, `https://camera.lan:8443`
   * @param {string} options.username
   * @param {string} options.password
   * @param {object} [options.transport] { request }
   * @param {number} [options.timeoutMs]
   */
  constructor({
    origin,
    username,
    password,
    transport = defaultTransport,
    timeoutMs = 8_000,
    now = Date.now,
    lockRetryMs = 10 * 60_000,
  }) {
    this.origin = origin;
    this.username = username;
    this.password = password;
    this.transport = transport;
    this.timeoutMs = timeoutMs;
    this.challenge = null;
    this.nc = 0;
    this.basic = false;
    this.blocked = null; // the SunapiError that blocked the client
    this.blockedAt = 0;
    this.pending = []; // { path, options, priority, resolve, reject }
    this.running = false;
    this.now = now;
    this.lockRetryMs = lockRetryMs;
    // Expired nonces seen in a row: a firmware that refuses every reused
    // nonce would turn each read into a failed login, so after a few the
    // client stops reusing them (one challenge per request).
    this.staleInRow = 0;
    this.reuseNonce = true;
  }

  /** A refused password may be tried once more (configuration action). */
  unblock() {
    this.blocked = null;
  }

  /**
   * One request at a time per device: the digest state (nonce, counter) is
   * shared, and some firmwares keep one nonce only. A priority request (an
   * output command) goes before the waiting reads, never beside them.
   */
  get(path, options = {}, priority = false) {
    return new Promise((resolve, reject) => {
      const task = { path, options, priority, resolve, reject };
      if (priority) {
        const at = this.pending.findIndex((entry) => !entry.priority);
        this.pending.splice(at === -1 ? this.pending.length : at, 0, task);
      } else {
        this.pending.push(task);
      }
      this.pump();
    });
  }

  async pump() {
    if (this.running) {
      return;
    }
    this.running = true;
    while (this.pending.length > 0) {
      const task = this.pending.shift();
      try {
        task.resolve(await this.send(task.path, task.options));
      } catch (err) {
        task.reject(err);
      }
    }
    this.running = false;
  }

  async send(path, { binary = false } = {}) {
    if (this.blocked) {
      // A lock (490) may come from another client: tried again once in a
      // while, the lock is checked before the password. A refused password
      // (AUTH) waits for the user.
      const retry =
        this.blocked.kind === ERROR_KINDS.BLOCKED &&
        this.now() - this.blockedAt >= this.lockRetryMs;
      if (!retry) {
        throw this.blocked;
      }
      this.blocked = null;
    }
    if (!this.reuseNonce) {
      this.challenge = null;
    }
    const reused = Boolean(this.challenge);
    let response = await this.attempt(path);
    if (response.status === 401 && reused) {
      this.staleInRow += 1;
      if (this.staleInRow >= 3) {
        this.reuseNonce = false;
      }
    } else if (response.status !== 401) {
      this.staleInRow = 0;
    }
    if (response.status === 401) {
      // First contact, or an expired nonce: answer the new challenge once.
      const { digest, basic } = parseChallenges(response.headers['www-authenticate']);
      if (!digest && !basic) {
        throw new SunapiError('401 without an authentication challenge', ERROR_KINDS.HTTP, {
          status: 401,
        });
      }
      this.challenge = digest;
      this.basic = !digest && basic;
      this.nc = 0;
      response = await this.attempt(path);
      if (response.status === 401) {
        throw this.block(
          new SunapiError('The camera refused the user name or the password', ERROR_KINDS.AUTH, {
            status: 401,
          }),
        );
      }
    }
    if (response.status === LOCKED_STATUS) {
      throw this.block(
        new SunapiError('The camera locked the account after failed logins', ERROR_KINDS.BLOCKED, {
          status: LOCKED_STATUS,
        }),
      );
    }
    if (response.status === 404) {
      throw new SunapiError(`Not found: ${path.split('?')[0]}`, ERROR_KINDS.UNSUPPORTED, {
        status: 404,
      });
    }
    const text = binary ? null : response.body.toString('utf8');
    const ng = parseNg(text ?? (isText(response) ? response.body.toString('utf8') : ''));
    if (ng) {
      throw new SunapiError(
        `SUNAPI error ${ng.code ?? '?'}${ng.details ? `: ${ng.details}` : ''}`,
        ERROR_KINDS.UNSUPPORTED,
        { status: response.status, code: ng.code },
      );
    }
    if (response.status < 200 || response.status >= 300) {
      throw new SunapiError(`HTTP ${response.status}`, ERROR_KINDS.HTTP, {
        status: response.status,
      });
    }
    return binary ? response : text;
  }

  async attempt(path) {
    const headers = {};
    if (this.challenge) {
      this.nc += 1;
      headers.Authorization = authorization({
        challenge: this.challenge,
        username: this.username,
        password: this.password,
        method: 'GET',
        uri: path,
        nc: this.nc,
      });
    } else if (this.basic) {
      headers.Authorization = basicAuthorization(this.username, this.password);
    }
    try {
      return await this.transport.request(`${this.origin}${path}`, {
        headers,
        timeoutMs: this.timeoutMs,
      });
    } catch (err) {
      throw new SunapiError(err.message, transportKind(err));
    }
  }

  block(error) {
    this.blocked = error;
    this.blockedAt = this.now();
    this.challenge = null;
    this.basic = false;
    return error;
  }

  /** Model, serial number, firmware… (`system.cgi deviceinfo`). */
  async deviceInfo() {
    let values;
    try {
      values = parseKeyValues(await this.get(PATHS.deviceInfo));
    } catch (err) {
      if (err.kind === ERROR_KINDS.UNSUPPORTED) {
        throw new SunapiError('No SUNAPI at this address', ERROR_KINDS.NOT_SUNAPI, err);
      }
      throw err;
    }
    const info = {
      model: values.get('Model') || null,
      serial: values.get('SerialNumber') || null,
      mac: values.get('ConnectedMACAddress') || values.get('MACAddress') || null,
      firmware: values.get('FirmwareVersion') || null,
      deviceType: values.get('DeviceType') || null,
      deviceName: values.get('DeviceName') || null,
    };
    if (!info.model && !info.serial && !info.mac) {
      throw new SunapiError('No SUNAPI at this address', ERROR_KINDS.NOT_SUNAPI);
    }
    return info;
  }

  /** The current state of every event the camera has. */
  async eventStatus() {
    return parseEventStatus(await this.get(PATHS.eventStatus));
  }

  async videoProfiles() {
    return parseVideoProfiles(await this.get(PATHS.videoProfiles));
  }

  /**
   * A JPEG snapshot of a channel, at the resolution of a video profile.
   * @param {number} channel 0-based
   * @param {number|null} profile null: the default profile
   */
  async snapshot(channel, profile = null) {
    const query = [
      'msubmenu=snapshot',
      'action=view',
      `Channel=${channel}`,
      ...(profile === null ? [] : [`Profile=${profile}`]),
    ].join('&');
    const response = await this.get(`/stw-cgi/video.cgi?${query}`, { binary: true });
    return response.body;
  }

  /**
   * Drive an alarm output (relay).
   * @param {number} output 1-based, as the camera numbers them
   * @param {boolean} on
   */
  async setOutput(output, on) {
    // Ahead of the waiting reads and snapshots: a pulse stays a pulse.
    await this.get(
      `/stw-cgi/io.cgi?msubmenu=alarmoutput&action=control&AlarmOutput.${output}.State=${on ? 'On' : 'Off'}`,
      {},
      true,
    );
  }
}

function isText(response) {
  const type = String(response.headers?.['content-type'] ?? '');
  return !type || /^text\//i.test(type);
}
