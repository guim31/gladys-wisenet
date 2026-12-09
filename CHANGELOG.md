# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-09

### Added

- Hanwha Vision (Wisenet) cameras and recorders over SUNAPI, locally, with
  HTTP Digest: one Gladys device per channel with its image, online state,
  motion, AI person and vehicle detection, video analytics, sound detection,
  tampering, alarm inputs and alarm outputs (read only), each one only when
  the camera announces it.
- Detections read every 1 to 10 seconds, camera images every 1 to 60 minutes
  and at each detection, sized for Gladys from the camera's video profiles.
- A password the camera refused is never sent again on its own (Wisenet
  cameras lock an account after five failures).
- Scene triggers _Wisenet camera detection_ (with a fresh image) and _Wisenet
  camera offline_; scene actions _Refresh a Wisenet camera image_ and _Drive a
  Wisenet alarm output_ (disabled unless allowed in the configuration).
- Dashboard widget _Wisenet_: cameras online, detections of the last 24 hours
  with their image, state of each camera.
- Configuration actions _Test the connection_ and _Show the video stream
  address_.
- English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-wisenet/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-wisenet/releases/tag/v1.0.0
