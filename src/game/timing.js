/**
 * Frame-rate independence for the things that run once per rendered frame.
 *
 * The match engine steps at a fixed 120 Hz, but what surrounds it — reading
 * a swing, easing the camera, pushing the keep-up ball with wind — runs once
 * a frame, and a frame is 33 ms on one screen and 4 ms on another. These
 * keep the game the same on both. Pure JS, so it is tested in Node.
 */

/** The frame the game was tuned at; both helpers are neutral at 60 fps. */
const TUNED_FRAME = 1 / 60;

/**
 * How far to ease this frame, for an ease written as "this much of the way
 * every frame at 60 fps". Use it where `lerp(a, b, k)` would otherwise move
 * four times as fast at 240 fps as at 60.
 */
export function ease(k, dt) {
  return 1 - (1 - k) ** (dt / TUNED_FRAME);
}

/** Enough samples to span the window at well over 1000 fps. */
const SAMPLES = 32;

/**
 * Measures how fast something the player moves is moving.
 *
 * Dividing one frame's movement by that frame's length only works while the
 * mouse reports at least once a frame. An ordinary 125 Hz mouse on a 240 Hz
 * screen has nothing new to say on half the frames, so half the time a hard
 * swing measured as zero, and whether it smashed or curved came down to
 * which frame the ball arrived on. Measuring back over at least one 60 fps
 * frame reads the same swing on every screen.
 *
 * Reuses its buffers: nothing is allocated per frame.
 */
export function createSwing() {
  const xs = new Float64Array(SAMPLES);
  const dts = new Float64Array(SAMPLES);
  let head = 0;
  let count = 0;
  let last = 0;

  return {
    /** Start again from `x` at rest: after a pause, or a change of hands. */
    reset(x) {
      count = 0;
      last = x;
    },
    /** The paddle is at `x`, `dt` seconds after the last call; how fast? */
    push(x, dt) {
      if (!(dt > 0)) return 0;
      // Each sample is where a frame started and how long it lasted.
      head = (head + 1) % SAMPLES;
      xs[head] = last;
      dts[head] = dt;
      if (count < SAMPLES) count++;
      last = x;
      let span = 0;
      let from = x;
      for (let i = 0; i < count; i++) {
        const at = (head - i + SAMPLES) % SAMPLES;
        span += dts[at];
        from = xs[at];
        // A little short still counts, or timer jitter would make a 60 fps
        // game measure over one frame now and two the next.
        if (span >= TUNED_FRAME * 0.9) break;
      }
      return (x - from) / span;
    },
  };
}
