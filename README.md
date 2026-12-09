# Hanwha Wisenet for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) integration for **Hanwha
Vision (Wisenet)** network cameras, **locally**, through their SUNAPI
interface with digest authentication. No cloud account, nothing leaves your
network.

> **Developed without the hardware: feedback welcome.** No Wisenet camera was
> available to write this integration: it was built from the SUNAPI
> conventions (the answer formats quoted by Hanwha Vision and by open source
> SUNAPI clients) and is covered by tests against a simulated camera that
> checks the digest authentication. Please report what works and what does not
> in the [issues](https://github.com/guim31/gladys-wisenet/issues).

## Features

- **One Gladys device per channel** (a multi-sensor camera or a recorder has
  several): image (refreshed on a timer, at each detection and on demand),
  online, motion, **person** and **vehicle** (AI cameras), **video
  analytics** (line crossing, intrusion, loitering…), **sound detection**
  (level and AI sound classification), **tampering**, each **alarm input**,
  and the state of each **alarm output** — each one only when the camera
  announces it in its event status.
- **Alarm outputs** are never a switch: they open gates and sound sirens, so
  they are a scene action only, **disabled by default**.
- **Scene triggers**: _Wisenet camera detection_ (filtered by camera and by
  detection; the camera image is refreshed before the scene starts) and
  _Wisenet camera offline_.
- **Scene actions**: _Refresh a Wisenet camera image_, _Drive a Wisenet alarm
  output_ (a 1-second pulse by default; refused unless allowed).
- **Dashboard widget** _Wisenet_: cameras online, detections of the last 24
  hours with their image, the state of each camera.
- **Configuration actions**: _Test the connection_, _Show the video stream
  address_ (the RTSP address for the "RTSP camera" integration of Gladys,
  never with the password).
- Four languages: English, French, German, Spanish.

What it adds to [gladys-onvif](https://github.com/guim31/gladys-onvif) for
these cameras: the AI person and vehicle detections and the video analytics
as separate sensors, sound detection, the alarm inputs and outputs, and
snapshots sized for Gladys by the camera, without ffmpeg.

## Requirements

- A Wisenet camera or recorder reachable from Gladys, and a local account of
  it (a dedicated user is better than `admin`).
- Gladys Assistant **5.1.0 or later**.

## Installation

1. In Gladys, open **Integrations** → **Install from GitHub** and enter the
   address of this repository: `https://github.com/guim31/gladys-wisenet` (or
   install **Hanwha Wisenet** from the catalog once it is listed).
2. In **Configuration**, enter the addresses of your cameras, the user name
   and the password, save, then click **Test the connection**.
3. Open the **Discover** tab and add the cameras.

The user guide is in [`docs/en.md`](docs/en.md) (also in
[French](docs/fr.md), [German](docs/de.md) and [Spanish](docs/es.md)); Gladys
links it from the Configuration screen.

## How it works

- **API**: SUNAPI, `Key=Value` answers. `system.cgi?msubmenu=deviceinfo`
  (identity), `eventstatus.cgi?msubmenu=eventstatus&action=check` (every event
  the camera has, on or off: this is what it "announces"),
  `media.cgi?msubmenu=videoprofile` (profiles and their resolution),
  `video.cgi?msubmenu=snapshot` (images), `io.cgi?msubmenu=alarmoutput`
  (outputs). HTTP digest (MD5, SHA-256) with node:http/https only, no
  dependency besides the SDK.
- **Events**: the event status is read every 1 to 10 seconds (setting); a
  detection going from off to on fires the scene trigger. The first read after
  a start or an outage only sets the baseline.
- **Passwords**: Wisenet cameras lock an account after five failed logins, so
  a password refused once is never tried again on its own: the camera is left
  alone until the configuration changes or the user tests the connection (a
  locked account, maybe locked by another client, is tried again every 10
  minutes). The digest nonce is kept, so a read costs one request.
- **Refresh**: devices are published with `should_poll: false`; the container
  reads the cameras itself (GladysAssistant/Gladys#3198). States go through
  `publishChangedStates`: only the changes, plus a heartbeat every 6 hours.
- **Images**: Gladys takes 150 KB per camera image; the snapshot is taken from
  the smallest video profile at least 480 pixels wide, then from the smallest
  one. No image decoding in the container.
- **Persistence**: `/data/wisenet-state.json` keeps what each camera is, so a
  camera off at start keeps its devices. Nothing secret.
- **Logs**: the lifecycle only at info level; a repeated failure is logged
  once, and once when it clears; `LOG_LEVEL=debug` shows the rest. Never a
  password.

## What could not be checked

No Wisenet camera and no Gladys instance were available: the tests run against
the SDK's fake Gladys and a simulated SUNAPI camera
(`test/helpers/fakeWisenet.js`, built from the answer formats in
`test/fixtures/sunapi/`), and the Docker image was run with the Gladys sandbox
constraints against that simulated camera served over HTTP. Not checked for
real:

- the exact event keys of every firmware: AI object keys
  (`ObjectDetection.Person`, `.Vehicle`), video analytics
  (`VideoAnalytics.*`), sound classification (`AudioAnalytics.*`), and the
  recorders (NVR), read like a multi-sensor camera;
- the alarm output command
  (`io.cgi?msubmenu=alarmoutput&action=control&AlarmOutput.<n>.State=On|Off`);
- the lockout answer (HTTP 490) and the realm of the digest challenge;
- the RTSP address given for the "RTSP camera" integration
  (`/profile2/media.smp`, `/<channel>/profile2/media.smp`, and
  `/LiveChannel/<channel>/media.smp` on port 558 on a recorder);
- how firmwares treat a reused digest nonce (the client stops reusing them
  after three refusals in a row).

## Limits

- Events are read at intervals (1 s at best), not streamed: a very short
  detection can be missed.
- No PTZ, no recordings, no network discovery: addresses are typed.
- One account for every camera.

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests use the fake Gladys of the SDK (`@gladysassistant/integration-sdk/testing`)
and the simulated camera (`test/helpers/fakeWisenet.js`). `node
scripts/fake-camera.mjs` serves it over HTTP (port 8080, `admin` /
`Wisenet-Test-1`) to try the integration by hand. See [`CLAUDE.md`](CLAUDE.md)
for the project rules.

### Releasing

Describe each change under `## [Unreleased]` in
[`CHANGELOG.md`](CHANGELOG.md), then **Actions → Release → Run workflow**
(`patch`, `minor` or `major`): the workflow bumps the version everywhere, moves
the changelog section, tags, builds the multi-arch image to `ghcr.io` and
publishes the GitHub Release.

> A hand-pushed tag (`git tag v1.2.3 && git push --tags`) triggers the same
> build and Release, but does **not** bump anything: update `version` in
> `package.json` and in `gladys-assistant-integration.json` (with the
> `docker_image` tag) and commit it before tagging.

## Credits

- [hemla-com/hanwha-mcp](https://github.com/hemla-com/hanwha-mcp) (GPL-3.0)
  and [VEDA-NoC/RPI-Server](https://github.com/VEDA-NoC/RPI-Server): read for
  the SUNAPI request and answer formats (`Key=Value`, `NG` errors, event and
  profile keys). No code was copied.
- The architecture, the conformity tests and the quiet logs follow
  [gladys-axis](https://github.com/guim31/gladys-axis) and
  [gladys-wled](https://github.com/guim31/gladys-wled); the digest
  authentication comes from gladys-axis, after
  [gladys-fritzbox](https://github.com/guim31/gladys-fritzbox).
- Cover: the official Hanwha Vision logo, from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hanwha_Vision_Logo.svg)
  (public domain as a simple logo, source hanwhavision.com), a trademark of
  Hanwha Vision Co., Ltd., used to identify the cameras the integration works
  with.

## Disclaimer

This project is not affiliated with, endorsed or sponsored by Hanwha Vision.
Wisenet and Hanwha Vision are trademarks of Hanwha Vision Co., Ltd.

## License

Apache-2.0 — see [`LICENSE`](LICENSE).
