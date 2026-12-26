/**
 * A phone, dressed as a game controller.
 *
 * It has the shape of a browser Gamepad, so everything that already works
 * with one works with a phone: the menus, both players, online matches,
 * rumble, the pause when it disconnects. The one thing a real controller
 * doesn't have is drag, how far the thumb has slid since the last frame.
 * Pure JS, tested in Node.
 */
import { STICK_DEAD } from "../game/gamepad.js";

export const PHONE_ID = "phone";
/** Clear of the numbers a browser gives real controllers. */
export const FIRST_INDEX = 100;

/**
 * Messages arrive in clumps: none this frame, two the next. Taken as they
 * come, a steady swing would read as standing still on one frame and twice
 * as fast on another, and which one met the ball would be luck. Paying the
 * travel out over a moment evens that out. Nothing is lost, only spread.
 */
const SMOOTH = 0.03;
/** A quick tap can begin and end between two frames; hold it long enough to be seen. */
const MIN_PRESS_MS = 70;
/**
 * Thumbs swing in an arc, so a flat swipe also rises and falls. Loft moves
 * less than the thumb does, and ignores the small stuff.
 */
const LOFT = 0.6;
const LOFT_SETTLE = 0.06;
/** One message can't move the paddle further than the whole reach. */
const MAX_JUMP = 2;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createPhonePad(seat, { now, buzz }) {
  let mask = 0;
  let touching = false;
  let loft = 0;
  let last = null;
  const pending = { x: 0, y: 0 };
  const until = new Float64Array(16);
  const drag = { dx: 0, dy: 0, loft: 0 };

  const buttons = Array.from({ length: 16 }, (_, i) => ({
    get pressed() { return (mask & (1 << i)) !== 0 || now() < until[i]; },
    get value() { return this.pressed ? 1 : 0; },
  }));

  return {
    id: PHONE_ID,
    index: FIRST_INDEX + seat,
    connected: true,
    axes: [0, 0, 0, 0],
    buttons,
    vibrationActuator: {
      playEffect: async (_type, { duration }) => buzz(duration),
    },

    /** A checked "in" message, newer than the one before it. */
    feed({ x, y, d, b }) {
      if (last) {
        pending.x += clamp(x - last.x, -MAX_JUMP, MAX_JUMP);
        pending.y += clamp(y - last.y, -MAX_JUMP, MAX_JUMP);
      }
      last = { x, y };
      touching = d;
      const pressed = b & ~mask;
      for (let i = 0; i < 16; i++) if (pressed & (1 << i)) until[i] = now() + MIN_PRESS_MS;
      mask = b;
    },

    /** This frame's share of the travel. Call once a frame, from play only. */
    takeDrag(dt) {
      const share = 1 - Math.exp(-dt / SMOOTH);
      for (const [from, to] of [["x", "dx"], ["y", "dy"]]) {
        const all = Math.abs(pending[from]) < 1e-4;
        drag[to] = all ? pending[from] : pending[from] * share;
        pending[from] -= drag[to];
      }
      loft = clamp(loft + drag.dy * LOFT, -1, 1);
      if (!touching) loft *= Math.exp(-dt / LOFT_SETTLE);
      const past = Math.abs(loft) - STICK_DEAD;
      drag.loft = past > 0 ? (Math.sign(loft) * past) / (1 - STICK_DEAD) : 0;
      return drag;
    },

    /** Forget any travel still to come: it was made while paused. */
    dropDrag() {
      pending.x = 0;
      pending.y = 0;
      loft = 0;
    },

    /** Let go of everything, and take the next message as a fresh start. */
    rest() {
      mask = 0;
      touching = false;
      last = null;
      until.fill(0);
      this.dropDrag();
    },
  };
}
