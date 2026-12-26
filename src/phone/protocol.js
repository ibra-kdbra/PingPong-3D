/**
 * What a phone controller and the game say to each other, and how a phone
 * finds its game. Pure JS, tested in Node.
 *
 * The phone sends where its thumb has travelled in total, not each move,
 * and every button it is holding, not each press. Any one message is then
 * the whole truth: a late one can be dropped and nothing drifts or sticks.
 *
 * Phone to game
 *   { k: "hello", v, id }          who I am; id is the phone's own secret
 *   { k: "in", n, x, y, d, b }     travel, thumb down, buttons held
 *   { k: "away", n }               screen locked or another app opened
 *   { k: "bye" }                   the player left on purpose
 * Game to phone
 *   { k: "view", v, n, show, keepup, who, muted }
 *   { k: "buzz", ms }
 *   { k: "no", why }               see REFUSALS
 */
import { BTN } from "../game/gamepad.js";
import { makeRoomCode } from "../net/transport.js";

/** Bump when a message changes meaning: a cached page then says so. */
export const VERSION = 1;

/** The phone's buttons, by their place on a standard controller. */
export const KEYS = {
  up: BTN.UP, down: BTN.DOWN, ok: BTN.A, back: BTN.B,
  curve: BTN.LB, loop: BTN.RT, chop: BTN.LT,
  pause: BTN.START, mute: BTN.BACK,
};
const ALL_KEYS = Object.values(KEYS).reduce((mask, i) => mask | (1 << i), 0);

export const REFUSALS = ["full", "closed", "version", "removed"];

/**
 * The key in the QR code. Knowing it is what lets a phone in, so unlike a
 * room code it comes from the browser's secure generator and is far too
 * long to guess: 20 characters of 32 is 100 bits.
 */
const KEY_LENGTH = 20;
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
export const makeKey = () => makeRoomCode(secureRandom, KEY_LENGTH);

/** The room a key opens. No typed six-letter code can ever name one. */
export const roomFor = (key) => `PAD-${key}`;

/**
 * The key travels after the #, which browsers keep to themselves: it never
 * reaches the web server, its logs or a Referer header.
 */
export const linkFor = (page, key) => `${page}#${key}`;
export function keyFromHash(hash) {
  const key = String(hash || "").replace(/^#/, "");
  return /^[A-HJ-NP-Z2-9]{20}$/.test(key) ? key : null;
}

const isObject = (m) => m !== null && typeof m === "object" && !Array.isArray(m);
const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
/** Months of play, and still far inside what a float counts exactly. */
const MAX_TRAVEL = 1e6;
const isTravel = (v) => Number.isFinite(v) && Math.abs(v) <= MAX_TRAVEL;

/** A message from a phone, checked field by field, or null. */
export function readFromPhone(m) {
  if (!isObject(m)) return null;
  switch (m.k) {
    case "hello":
      if (typeof m.id !== "string" || !/^[A-Z2-9]{20}$/.test(m.id)) return null;
      return { k: "hello", v: m.v, id: m.id };
    case "in":
      if (!isCount(m.n) || !isTravel(m.x) || !isTravel(m.y) || !isCount(m.b)) return null;
      return { k: "in", n: m.n, x: m.x, y: m.y, d: m.d === 1, b: m.b & ALL_KEYS };
    case "away":
      return isCount(m.n) ? { k: "away", n: m.n } : null;
    case "bye":
      return { k: "bye" };
    default:
      return null;
  }
}

/** A message from the game, checked the same way. */
export function readFromGame(m) {
  if (!isObject(m)) return null;
  switch (m.k) {
    case "view":
      if (!isCount(m.n)) return null;
      return {
        k: "view", v: m.v, n: m.n,
        show: m.show === "play" ? "play" : "menu",
        keepup: m.keepup === true,
        who: m.who === "P1" || m.who === "P2" ? m.who : "",
        muted: m.muted === true,
      };
    case "buzz":
      return Number.isFinite(m.ms) ? { k: "buzz", ms: Math.max(0, Math.min(400, m.ms)) } : null;
    case "no":
      return REFUSALS.includes(m.why) ? { k: "no", why: m.why } : null;
    default:
      return null;
  }
}
