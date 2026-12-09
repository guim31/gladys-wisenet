// -----------------------------------------------------------------------------
// Reading SUNAPI answers. Without `ResponseType=JSON`, every CGI answers lines
// of `Key=Value` (CRLF), which every firmware since the Samsung Techwin days
// understands, so the integration asks for that format only:
//
//   system.cgi deviceinfo      Model=XNV-8080R / SerialNumber=… / FirmwareVersion=…
//   eventstatus.cgi check      Channel.0.MotionDetection=False / AlarmInput.1=False
//   media.cgi videoprofile     Channel.0.Profile.1.Resolution=1920x1080 …
//
// A refused request answers `NG`, then `Error Code: 600`, then
// `Error Details:` and its text on the next line.
// -----------------------------------------------------------------------------

/** The `Key=Value` lines of an answer, in order (blank and `#` lines skipped). */
export function parseKeyValues(text) {
  const values = new Map();
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const at = line.indexOf('=');
    if (at <= 0) {
      continue;
    }
    values.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
  }
  return values;
}

/**
 * The error of an `NG` answer, or null when the answer is not one.
 * @returns {{ code: string|null, details: string|null } | null}
 */
export function parseNg(text) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines[0] !== 'NG') {
    return null;
  }
  let code = null;
  let details = null;
  lines.forEach((line, index) => {
    const codeMatch = line.match(/^Error Code\s*:\s*(\S*)/i);
    if (codeMatch) {
      code = codeMatch[1] || null;
    }
    const detailsMatch = line.match(/^Error Details\s*:\s*(.*)$/i);
    if (detailsMatch) {
      details = detailsMatch[1] || lines[index + 1] || null;
    }
  });
  return { code, details };
}

/** The kinds of detection a channel can report. */
export const KINDS = Object.freeze({
  MOTION: 'motion',
  PERSON: 'person',
  VEHICLE: 'vehicle',
  ANALYTICS: 'analytics',
  AUDIO: 'audio',
  TAMPER: 'tamper',
});

const PERSON_WORDS = /^(Person|Human|People)$/i;
const VEHICLE_WORDS = /^(Vehicle|Car|Bus|Truck|Motorcycle|Bicycle)$/i;
// Objects of the AI cameras that are neither a person nor a vehicle (a face, a
// plate): not a feature of their own, they come with a person or a vehicle.
const IGNORED_OBJECTS = /^(Face|LicensePlate|Plate|Animal)$/i;

/**
 * What one key of a channel (after `Channel.<n>.`) means, or null when the
 * integration does not follow it (region and level details, defocus, fog…).
 */
export function kindOfKey(rest) {
  if (rest === 'MotionDetection') {
    return KINDS.MOTION;
  }
  if (/^Tamper(ing)?(Detection)?$/.test(rest)) {
    return KINDS.TAMPER;
  }
  if (rest === 'AudioDetection' || /^AudioAnalytics\.[A-Za-z]+$/.test(rest)) {
    return KINDS.AUDIO;
  }
  // AI object detection: `ObjectDetection.Person`, also seen nested under
  // `VideoAnalytics` or with an `ObjectType` level on newer firmwares.
  const object = rest.match(
    /^(?:ObjectDetection|VideoAnalytics(?:\.ObjectDetection)?|AIObjectDetection)\.(?:ObjectType\.)?([A-Za-z]+)$/,
  );
  if (object) {
    const word = object[1];
    if (PERSON_WORDS.test(word)) {
      return KINDS.PERSON;
    }
    if (VEHICLE_WORDS.test(word)) {
      return KINDS.VEHICLE;
    }
    if (IGNORED_OBJECTS.test(word) || rest.startsWith('ObjectDetection')) {
      return null;
    }
    // The IVA rules: Passing (line), Intrusion, Entering, Exiting,
    // Appearing, Disappearing, Loitering…
    return KINDS.ANALYTICS;
  }
  return null;
}

const asBoolean = (value) => {
  if (/^true$/i.test(value)) {
    return true;
  }
  if (/^false$/i.test(value)) {
    return false;
  }
  return null;
};

/**
 * The event status of a camera (`eventstatus.cgi?msubmenu=eventstatus&action=check`).
 * A key listed is a detection the camera has, whether it is on or off: this
 * is what the camera "announces".
 * @returns {{ channels: Map<number, Map<string, boolean>>, inputs: Map<number, boolean>,
 *   outputs: Map<number, boolean> }}
 */
export function parseEventStatus(text) {
  const channels = new Map();
  const inputs = new Map();
  const outputs = new Map();
  for (const [key, raw] of parseKeyValues(text)) {
    const value = asBoolean(raw);
    if (value === null) {
      continue;
    }
    const channel = key.match(/^Channel\.(\d+)\.(.+)$/);
    if (channel) {
      const kind = kindOfKey(channel[2]);
      const index = Number(channel[1]);
      const kinds = channels.get(index) ?? new Map();
      channels.set(index, kinds);
      if (kind) {
        // A kind fed by several keys (the IVA rules) is on when one of them is.
        kinds.set(kind, (kinds.get(kind) ?? false) || value);
      }
      continue;
    }
    const port = key.match(/^Alarm(Input|Output)\.(\d+)$/);
    if (port) {
      (port[1] === 'Input' ? inputs : outputs).set(Number(port[2]), value);
    }
  }
  return { channels, inputs, outputs };
}

/**
 * The video profiles of every channel (`media.cgi?msubmenu=videoprofile&action=view`).
 * @returns {Map<number, Array<{ number: number, name: string|null, encoding: string|null,
 *   width: number|null, height: number|null }>>}
 */
export function parseVideoProfiles(text) {
  const byChannel = new Map();
  for (const [key, value] of parseKeyValues(text)) {
    const match = key.match(/^Channel\.(\d+)\.Profile\.(\d+)\.([A-Za-z]+)$/);
    if (!match) {
      continue;
    }
    const channel = Number(match[1]);
    const number = Number(match[2]);
    const profiles = byChannel.get(channel) ?? new Map();
    byChannel.set(channel, profiles);
    const profile = profiles.get(number) ?? {
      number,
      name: null,
      encoding: null,
      width: null,
      height: null,
    };
    profiles.set(number, profile);
    if (match[3] === 'Name') {
      profile.name = value || null;
    } else if (match[3] === 'EncodingType') {
      profile.encoding = value || null;
    } else if (match[3] === 'Resolution') {
      const size = value.match(/^(\d+)x(\d+)$/);
      if (size) {
        profile.width = Number(size[1]);
        profile.height = Number(size[2]);
      }
    }
  }
  return new Map(
    [...byChannel].map(([channel, profiles]) => [
      channel,
      [...profiles.values()].sort((a, b) => a.number - b.number),
    ]),
  );
}

// The smallest width worth a dashboard tile; the core takes 150 KB per image.
const GOOD_WIDTH = 480;

/**
 * The profiles to take a snapshot from, best first: the smallest one at least
 * 480 pixels wide (a "mobile" profile), then the smallest of all. Null in the
 * list: the camera's default profile.
 * @returns {Array<number|null>}
 */
export function snapshotProfiles(profiles = []) {
  const sized = profiles.filter((profile) => profile.width);
  if (sized.length === 0) {
    return [null];
  }
  const byWidth = [...sized].sort((a, b) => a.width - b.width || a.number - b.number);
  const good = byWidth.find((profile) => profile.width >= GOOD_WIDTH) ?? byWidth.at(-1);
  const smallest = byWidth[0];
  return good.number === smallest.number ? [good.number] : [good.number, smallest.number];
}
