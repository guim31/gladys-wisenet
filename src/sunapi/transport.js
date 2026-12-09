// -----------------------------------------------------------------------------
// The network seam of the SUNAPI client: one HTTP(S) request answered as a
// whole body. The tests replace it by the fake camera
// (test/helpers/fakeWisenet.js), which also serves real HTTP for the Docker
// checks.
//
// node:http rather than fetch: a Wisenet camera served over HTTPS has a
// self-signed certificate that fetch cannot be told to accept without a
// dependency. (From guim31/gladys-axis.)
// -----------------------------------------------------------------------------

import http from 'node:http';
import https from 'node:https';

// A snapshot of a 4K camera is a few hundred kilobytes; anything far larger
// is not an answer of SUNAPI.
export const MAX_BODY_BYTES = 8 * 1024 * 1024;

export class TransportError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'TransportError';
    this.code = code;
  }
}

/**
 * @param {string} url
 * @param {object} [options]
 * @param {string} [options.method]
 * @param {Record<string, string>} [options.headers]
 * @param {number} [options.timeoutMs] idle timeout of the socket
 * @returns {Promise<{ status: number, headers: object, body: Buffer }>}
 */
export function request(url, { method = 'GET', headers = {}, timeoutMs = 8_000 } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const secure = target.protocol === 'https:';
    const req = (secure ? https : http).request(target, {
      method,
      headers: { Connection: 'close', ...headers },
      // Wisenet cameras present a self-signed certificate unless the owner
      // installed another one.
      ...(secure ? { rejectUnauthorized: false } : {}),
    });
    let settled = false;
    const fail = (err) => {
      if (!settled) {
        settled = true;
        reject(err instanceof TransportError ? err : new TransportError(err.message, err.code));
      }
    };
    req.setTimeout(timeoutMs, () => {
      req.destroy(
        new TransportError(`No answer within ${Math.round(timeoutMs / 1000)} s`, 'ETIMEDOUT'),
      );
    });
    req.on('error', fail);
    req.on('response', (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          req.destroy(new TransportError('Answer too large', 'EFBIG'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('error', fail);
      res.on('end', () => {
        if (!settled) {
          settled = true;
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) });
        }
      });
    });
    req.end();
  });
}

export const defaultTransport = { request };
