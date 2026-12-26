/**
 * Tiny shared channel for per-frame visual effects that don't belong in
 * React state: written by whoever triggers them, read by the camera rig
 * and scene each frame. No subscriptions, no re-renders.
 */
export const fx = {
  /** Camera shake energy, decays every frame. */
  shake: 0,
  /** How far the local player stands behind home (negative = stepped in).
   *  The camera eases after it. */
  depth: 0,
};

/** The camera stays still for anyone who has asked their system for less
 *  motion. Read on each kick, so changing the setting takes effect at once. */
function prefersStill() {
  return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export function kick(amount) {
  if (prefersStill()) return;
  fx.shake = Math.min(1, fx.shake + amount);
}
