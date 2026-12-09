// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+).
//
//   - refresh_snapshot: a fresh image of a camera, sent to Gladys, so the next
//     action ("send the camera image" in a message) sends what it sees now;
//   - set_output: drive an alarm output (relay) of a Wisenet camera. An output
//     opens a gate or sounds a siren: disabled by default, it only works once
//     allowed in the configuration, it is never a switch of a device (no voice
//     assistant, no dashboard toggle can trigger it by mistake), and the
//     command is sent once, never retried. The default mode is a 1-second
//     pulse: nothing stays on by mistake.
// A failure throws (shown in red, logged by the scene, which carries on).
// -----------------------------------------------------------------------------

import { ACTION_TEXT, ActionFailure } from './texts.js';

// The outputs offered, by the number the camera gives them.
export const OUTPUTS = Object.freeze(['1', '2', '3', '4']);
export const DEFAULT_OUTPUT = '1';
export const OUTPUT_MODES = Object.freeze(['pulse_1', 'pulse_5', 'on', 'off']);
export const DEFAULT_OUTPUT_MODE = 'pulse_1';

export const SCENE_ACTIONS = {
  async refresh_snapshot(hub, { fields = {} }) {
    await hub.refreshSnapshot(fields.camera);
  },

  async set_output(hub, { fields = {} }) {
    // Gladys applies the defaults; anything else is refused, never guessed:
    // this action may open a gate.
    const output = String(fields.output ?? DEFAULT_OUTPUT);
    const mode = String(fields.mode ?? DEFAULT_OUTPUT_MODE);
    if (!OUTPUTS.includes(output) || !OUTPUT_MODES.includes(mode)) {
      throw new ActionFailure(ACTION_TEXT.badCommand);
    }
    await hub.setOutput(fields.device, Number(output), mode);
  },
};
