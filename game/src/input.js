// Keyboard and mouse controls. Held keys are tracked in a set; one-shot
// actions (pause, camera, gear...) are queued for the main loop to consume.

import { clamp } from './rng.js';

export class Controls {
  constructor(canvas) {
    this.keys = new Set();
    this.actions = [];
    this.mouseX = 0;      // -1..1 from screen centre, only while mouse-steering
    this.mouseY = 0;
    this.mouseSteer = false;
    this.wheelThrottle = 0;

    window.addEventListener('keydown', (event) => {
      const code = event.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) event.preventDefault();
      if (!event.repeat) {
        const action = {
          KeyP: 'pause', Escape: 'pause', KeyC: 'camera', KeyG: 'gear',
          KeyF: 'flaps', KeyM: 'mute', KeyR: 'restart', Enter: 'confirm',
          Space: 'confirm', KeyT: 'takeoff-start',
        }[code];
        if (action) this.actions.push(action);
      }
      this.keys.add(code);
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('mousemove', (event) => {
      const rect = canvas.getBoundingClientRect();
      this.mouseX = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      this.mouseY = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
    });
    canvas.addEventListener('mousedown', () => { this.mouseSteer = true; });
    window.addEventListener('mouseup', () => { this.mouseSteer = false; });
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.wheelThrottle += event.deltaY < 0 ? 0.09 : -0.09;
    }, { passive: false });
  }

  takeActions() {
    const taken = this.actions;
    this.actions = [];
    return taken;
  }

  // Smoothed control axes for one physics step.
  axes() {
    const k = this.keys;
    let pitch = 0, roll = 0, rudder = 0, throttleDelta = 0;
    if (k.has('ArrowUp') || k.has('KeyW')) pitch += 1;        // W / Up: climb
    if (k.has('ArrowDown') || k.has('KeyS')) pitch -= 1;
    if (k.has('ArrowLeft') || k.has('KeyA')) roll -= 1;
    if (k.has('ArrowRight') || k.has('KeyD')) roll += 1;
    if (k.has('KeyQ')) rudder -= 1;
    if (k.has('KeyE')) rudder += 1;
    if (k.has('ShiftLeft') || k.has('ShiftRight')) throttleDelta += 0.55;
    if (k.has('ControlLeft') || k.has('ControlRight')) throttleDelta -= 0.55;

    // Hold the mouse button and move to steer: the aeroplane banks and
    // pitches toward the cursor, like holding a stick.
    if (this.mouseSteer) {
      roll = clamp(this.mouseX * 1.6, -1, 1);
      pitch = clamp(-this.mouseY * 1.5, -1, 1);
    }
    const wheel = this.wheelThrottle;
    this.wheelThrottle = 0;
    return {
      pitch, roll, rudder,
      throttleDelta: throttleDelta + wheel * 6,
      braking: k.has('KeyB') || k.has('Space'),
    };
  }
}
