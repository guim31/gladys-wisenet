# Hanwha Wisenet

Brings **Hanwha Vision (Wisenet) cameras** into Gladys, **locally**, through
their SUNAPI interface: camera images, motion, persons and vehicles seen by the
AI cameras, the video analytics rules (line crossing, intrusion, loitering…),
sound detection, tampering, the alarm inputs and outputs. No cloud account,
nothing leaves your network.

> **Developed without the hardware: feedback welcome.** This integration was
> written from the SUNAPI conventions published by Hanwha Vision and by open
> source SUNAPI clients, and tested against a simulated camera, without a
> Wisenet camera at hand. If something does not work as described, please open
> an issue on
> [github.com/guim31/gladys-wisenet/issues](https://github.com/guim31/gladys-wisenet/issues)
> with the integration logs (`LOG_LEVEL=debug`).
>
> This integration is not affiliated with Hanwha Vision. Wisenet is a
> trademark of Hanwha Vision Co., Ltd.

What it adds to the generic **ONVIF** integration: the AI detections (person,
vehicle) and the video analytics rules as separate sensors, sound detection,
the alarm inputs and outputs, and snapshots sized for Gladys by the camera
itself, all from the native interface of the camera.

## What you need

- A Wisenet camera (X, Q, P, T or L series, and the older Samsung SNx
  models) or recorder reachable from Gladys on your network, its web page
  working (port 80, or 443 in HTTPS).
- A **local account** of the camera. The first account is `admin`; creating a
  dedicated **user** account for Gladys is better. Give it the right to see
  the video and, if a scene must drive the outputs, the alarm output right.
- Gladys **5.1 or later**.

## Set up

### Settings

In Gladys, open the integration, then its **Configuration** tab:

- **Camera addresses**: one or several addresses, separated by commas:
  `192.168.1.90`, `192.168.1.91:8080`, `https://192.168.1.92`. Never put the
  password in the address.
- **User name** and **Password**: the same account on every camera.
- **Detections read every**: 1, 2 (default), 5 or 10 seconds. The integration
  reads the event status of each camera at this pace.
- **Camera image refreshed every**: 1, 5 (default), 15 or 60 minutes, or
  **Only on a detection**.
- **Allow scenes to drive the alarm outputs**: off by default. An output can
  open a gate or sound a siren: switch it on only if a scene needs it.
- **Language of the device names**: English, French (default), German or
  Spanish. Names are set when a device is added to Gladys.

A Wisenet camera **locks an account after five wrong passwords**. So a
password the camera refused once is never tried again on its own: fix it in
the configuration (or wait for the camera to unlock), then click **Test the
connection**.

### Configuration actions

- **Test the connection**: reads every camera again and says, for each one,
  its model and its number of channels, or what went wrong.
- **Show the video stream address**: the RTSP address of a camera, for the
  "RTSP camera" integration of Gladys if you want the live video. The password
  is never shown: replace `PASSWORD` yourself.

Then open the **Discover** tab and add the cameras you want.

## The devices

One Gladys device per **channel**: a camera has one, a multi-sensor camera
(PNM series) or a recorder has several (`Wisenet PNM-9084RQZ camera 2`). Each
device has, **only when the camera announces it**:

- **Image**: the camera image (see "Refresh and limits");
- **Online**: on while the camera answers;
- **Motion**: motion detection;
- **Person** and **Vehicle**: the AI object detection of the AI cameras;
- **Video analytics**: on while one of the video analytics rules of the camera
  is active (line crossing, intrusion, entering, exiting, appearing,
  disappearing, loitering);
- **Sound detection**: the sound level detection, and the sound classification
  of the AI cameras (scream, gunshot, explosion, glass break);
- **Tampering**: the camera was moved, covered or blinded;
- **Alarm input 1**, **Alarm input 2**…: the alarm inputs of the camera (on
  the first channel);
- **Alarm output 1**…: the state of the alarm outputs, read only (on the first
  channel).

A detection switched on later on the camera (an AI rule, a new analytics rule)
appears after the next read: click **Update** in the Discover tab.

## Dashboard

The **Wisenet** widget shows the cameras online, the number of detections of
the last 24 hours, the last detections with the image taken at that moment,
and the state of each camera. Its settings: one camera or all, and two
switches to hide the list of detections or the states. The list holds persons,
vehicles, video analytics, tampering and alarm inputs; motion only for the
cameras that detect neither persons nor vehicles; never sound. It starts empty
when the integration restarts.

The camera box of Gladys shows the **Image** of a camera.

## Scenes

### Triggers

- **Wisenet camera detection**: a camera detected something. Filters: the
  camera (empty: any) and the detections (motion, person, vehicle, video
  analytics, sound detection, tampering, alarm input). Variables: the camera
  name, the detection, and the alarm input number. For motion, persons,
  vehicles, analytics and tampering, the camera image is refreshed before the
  scene starts: a "send a camera image" action sends what the camera saw. One
  trigger per camera and detection every 10 seconds at most.
- **Wisenet camera offline**: a camera stopped answering (two reads in a row).

The sensors of the devices work in scenes too ("Person" goes on), without the
fresh image.

### Actions

- **Refresh a Wisenet camera image**: a fresh image now, for example before
  "send a camera image".
- **Drive a Wisenet alarm output**: output 1 to 4, on for 1 second (default),
  on for 5 seconds, on, or off. **Refused unless allowed** in the
  configuration. The command is sent once, never repeated.

### Scene ideas

- A person in front of the gate camera at night: send its image on Telegram.
- A vehicle in the driveway: switch the outdoor light on.
- Tampering or a camera offline while the alarm is armed: notify everyone.
- An alarm input (a door contact wired to the camera): start the siren with
  **Drive a Wisenet alarm output**.

## Live video

Gladys shows images, not video. For the live stream, add the camera to the
"RTSP camera" integration of Gladys with the address given by **Show the video
stream address** (profile 2, port 554; a multi-sensor camera has one address
per channel).

## Refresh and limits

- Detections: every 1 to 10 seconds (setting), one small request per camera.
  A detection shorter than the interval can be missed: choose 1 second for
  short events.
- Images: at the chosen pace, at each detection that refreshes the image, on a
  scene action and when Gladys asks; 12 images a minute per camera at most.
  The camera takes the snapshot at the resolution of a video profile: the
  integration picks the smallest profile at least 480 pixels wide (often
  "MOBILE"), then the smallest one, so the image fits the 150 KB Gladys takes.
- Values are sent only when they change, and every 6 hours anyway.
- Gladys never polls the devices: the integration reads the cameras itself.

## Troubleshooting

- **"Password refused"**: check the user name and the password, then **Test
  the connection**. Five wrong passwords lock the account on the camera for a
  while: wait, then test again.
- **"This address does not answer like a Wisenet camera"**: the address is not
  a Wisenet camera, or a proxy answers in its place.
- **No image**: add a small video profile (640×360, for example) on the camera;
  a 4K snapshot is too large for Gladys.
- **A detection is missing**: switch it on in the camera (Event setup), then
  click **Update** in the Discover tab.
- Logs: `LOG_LEVEL=debug` shows every read. The password is never written.

## Limits

- Developed and tested without a real camera: the names of the event keys of
  some firmwares (recorders, older Samsung models, newest AI models) may
  differ; please report them.
- The events are read at intervals, not streamed: a very short detection can be
  missed.
- The alarm output command (`io.cgi`) follows the SUNAPI convention and could
  not be checked on a real camera.
- No PTZ control, no recordings, no discovery of the cameras on the network:
  type their address.
- Recorders: channels are read like a multi-sensor camera, untested.
