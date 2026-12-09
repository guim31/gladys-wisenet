# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration handles:

- **Secrets**: the camera password lives in the Gladys configuration of the
  integration (a `secret` field), is sent to the cameras only through HTTP
  Digest (never in clear, except to a camera that offers Basic only), and is
  never written to the logs, to `/data` or into the stream address shown to
  the user.
- **`/data`**: `wisenet-state.json`, what each camera is (serial number,
  model, firmware, channels, detections, alarm ports, video profiles), keyed
  by its address. Nothing secret.
- **Network**: requests to the camera addresses typed in the configuration
  only (HTTP or HTTPS, the self-signed certificate of the camera accepted), no
  cloud, no listening port.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the cameras and their firmware.
