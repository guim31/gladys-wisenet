// -----------------------------------------------------------------------------
// Serves the simulated Wisenet camera of the tests (test/helpers/fakeWisenet.js)
// over real HTTP, to try the integration by hand or in Docker:
//
//   node scripts/fake-camera.mjs [camera|legacy|multisensor] [port]
//
// Account `admin` / `Wisenet-Test-1`. Every 5 seconds the person detection
// switches on or off, so the reads see changes. Not part of the image.
// -----------------------------------------------------------------------------

import { FakeWisenet, serve } from '../test/helpers/fakeWisenet.js';

const name = process.argv[2] ?? 'camera';
const port = Number(process.argv[3] ?? 8080);
const camera = new FakeWisenet({ name });
await serve(camera, port);
console.log(`Fake Wisenet ${name} on port ${port}`);

let on = false;
setInterval(() => {
  on = !on;
  camera.set('Channel.0.ObjectDetection.Person', on);
  camera.set('Channel.0.MotionDetection', on);
}, 5_000);
