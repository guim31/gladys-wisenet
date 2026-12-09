// -----------------------------------------------------------------------------
// Camera snapshots, made to fit Gladys: an `image/jpg;base64,…` string of
// 150 KB at most (the whole string, SDK MAX_CAMERA_IMAGE_SIZE).
//
// No image decoding in the container: a SUNAPI snapshot comes at the
// resolution of a video profile, so the integration asks for the profile that
// suits a dashboard (the smallest one at least 480 pixels wide, often the
// "MOBILE" one), then for the smallest profile if that image is still too
// large (src/sunapi/parse.js, snapshotProfiles).
// -----------------------------------------------------------------------------

export const CAMERA_PREFIX = 'image/jpg;base64,';
export const MAX_CAMERA_IMAGE = 150 * 1024; // the full string, prefix included

/** The `image/jpg;base64,…` string of JPEG bytes. */
export const asCameraImage = (bytes) => `${CAMERA_PREFIX}${Buffer.from(bytes).toString('base64')}`;

export const fitsCamera = (bytes) =>
  CAMERA_PREFIX.length + Math.ceil(bytes.length / 3) * 4 <= MAX_CAMERA_IMAGE;

export const isJpeg = (bytes) =>
  Buffer.isBuffer(bytes) && bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;

/**
 * A snapshot that fits Gladys.
 * @param {(profile: number|null) => Promise<Buffer>} take
 * @param {Array<number|null>} profiles the profiles to try, best first
 * @returns {Promise<string>} the camera image string
 */
export async function fittedSnapshot(take, profiles) {
  let tooLarge = false;
  for (const profile of profiles.length > 0 ? profiles : [null]) {
    const bytes = await take(profile);
    if (!isJpeg(bytes)) {
      throw new Error('The snapshot is not a JPEG image');
    }
    if (fitsCamera(bytes)) {
      return asCameraImage(bytes);
    }
    tooLarge = true;
  }
  throw new Error(
    tooLarge
      ? 'The snapshot stays larger than the 150 KB Gladys takes: add a smaller video profile'
      : 'No snapshot',
  );
}
