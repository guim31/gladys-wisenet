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
    const output = OUTPUTS.includes(String(fields.output)) ? Number(fields.output) : 1;
    const mode = OUTPUT_MODES.includes(fields.mode) ? fields.mode : DEFAULT_OUTPUT_MODE;
    await hub.setOutput(fields.device, output, mode);
  },
};
