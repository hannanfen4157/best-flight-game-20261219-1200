// Deterministic screenshot poses. ?shot=flight|rings|landing|title freezes
// the simulation in a composed scene (fixed time, fixed wind, fixed score)
// so the cover image is identical on every capture.

import { newFlight, say } from './physics.js';

const POSES = {
  // Cover: banking over the fields toward ring 1, lake and hills beyond.
  flight(state) {
    Object.assign(state, {
      mode: 'flying', x: -120, y: 322, z: -1320, heading: 0.10,
      pitch: 0.05, roll: -0.30, speed: 63, throttle: 0.78,
      verticalSpeed: 3.1, ringsDone: 0, nextRing: 0,
      score: 0, combo: 0, elapsed: 24, fuel: 238, time: 24, gearDown: false,
    });
    say(state, 'Follow the gold ring', 'info', 99);
  },
  // Close to a ring with a combo running, village below.
  rings(state) {
    Object.assign(state, {
      mode: 'flying', x: 430, y: 382, z: -140, heading: 0.83,
      pitch: 0.03, roll: 0.38, speed: 66, throttle: 0.82,
      verticalSpeed: 2.0, ringsDone: 1, nextRing: 1, gearDown: false,
      score: 984, combo: 2, bestCombo: 2, elapsed: 58, fuel: 214, time: 58,
    });
    say(state, 'Dead centre! +984', 'good', 99);
  },
  // Final approach: gear and flaps down, runway and PAPI lights ahead.
  landing(state) {
    Object.assign(state, {
      mode: 'flying', x: 44, y: 60, z: -985, heading: -0.07,
      pitch: -0.055, roll: 0.06, speed: 35, throttle: 0.34,
      verticalSpeed: -2.4, ringsDone: 10, nextRing: 10,
      score: 9640, combo: 0, bestCombo: 4, elapsed: 196, fuel: 74, time: 196,
      gearDown: true, flaps: true,
    });
    say(state, 'Final approach — land on the runway', 'info', 99);
  },
  // Title screen over a scenic bank above the lake shore.
  title(state) {
    Object.assign(state, {
      mode: 'title', x: -980, y: 392, z: -1620, heading: 0.62,
      pitch: 0.04, roll: 0.34, speed: 60, throttle: 0.74,
      verticalSpeed: 2.4, elapsed: 12, fuel: 248, time: 12,
    });
  },
};

export function poseForShot(name) {
  const pose = POSES[name];
  if (!pose) return null;
  const state = newFlight({ airborne: true });
  pose(state);
  state.windX = 2.4;
  state.windZ = -1.2;
  state.messageTime = Math.max(state.messageTime, 99);
  return state;
}
