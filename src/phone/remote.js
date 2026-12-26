/**
 * The phone's side: holds the connection to the game, finds its way back
 * when that drops, and reports the thumb and the buttons. The page draws
 * what this says. Pure JS, tested in Node.
 */
import { KEYS, VERSION, readFromGame } from "./protocol.js";

export const TICK_MS = 50;
/** Speak at least this often, so silence means something. */
const KEEPALIVE_MS = 250;
/** The game speaks once a second. */
const SILENCE_MS = 4000;
/** Straight after coming back to the page there is less reason to wait. */
const SILENCE_ON_RETURN_MS = 1500;
const RETRY_MS = [300, 1000, 2000, 4000, 4000, 4000];
/** Bytes waiting to leave. Past this the link is stuck, and old positions only add to it. */
const BACKLOG = 2048;

export function createRemote({ connect, id, now = () => performance.now(), onChange = () => {}, onBuzz = () => {} }) {
  /** status: "connecting" | "on" | "lost" | "ended"; why says what ended it. */
  const state = { status: "connecting", why: "", view: null };
  let transport = null;
  let attempt = 0;
  let tries = 0;
  let retryAt = 0;
  let everOn = false;
  let hidden = false;
  let heardAt = 0;
  let sentAt = -Infinity;
  let dirty = false;
  let seq = 0;
  let viewSeq = -1;
  let mask = 0;
  let touching = false;
  let x = 0;
  let y = 0;

  const set = (patch) => {
    Object.assign(state, patch);
    onChange(state);
  };
  const round = (v) => Math.round(v * 1e4) / 1e4;

  function report(urgent) {
    dirty = true;
    if (hidden || !transport?.isOpen) return;
    if (!urgent && (transport.backlog ?? 0) > BACKLOG) return;
    transport.send({ k: "in", n: seq++, x: round(x), y: round(y), d: touching ? 1 : 0, b: mask });
    dirty = false;
    sentAt = now();
  }

  function letGo() {
    mask = 0;
    touching = false;
  }

  function hangUp() {
    const t = transport;
    transport = null;
    attempt++;
    t?.close();
  }

  function lose(error) {
    if (state.status === "ended") return;
    hangUp();
    letGo();
    // On the first try no answer means an old code, not a bad connection.
    const nobody = error?.cause?.type === "peer-unavailable";
    if ((nobody && !everOn) || tries >= (everOn ? RETRY_MS.length : 1)) {
      return set({ status: "ended", why: nobody ? "expired" : error?.message || "gone" });
    }
    retryAt = now() + RETRY_MS[tries++];
    set({ status: everOn ? "lost" : "connecting" });
  }

  function onMessage(raw) {
    const m = readFromGame(raw);
    if (!m) return;
    if (m.k === "no") {
      hangUp();
      letGo();
      return set({ status: "ended", why: m.why });
    }
    heardAt = now();
    if (m.k === "buzz") return onBuzz(m.ms);
    if (m.v !== VERSION) {
      hangUp();
      return set({ status: "ended", why: "version" });
    }
    if (m.n <= viewSeq) return;
    viewSeq = m.n;
    const before = state.view;
    everOn = true;
    tries = 0;
    // Different buttons are on show now: nothing can still be held down.
    if (before && (before.show !== m.show || before.keepup !== m.keepup)) {
      letGo();
      report(true);
    }
    const same = before && state.status === "on" &&
      ["show", "keepup", "who", "muted"].every((key) => before[key] === m[key]);
    if (!same) set({ status: "on", why: "", view: m });
  }

  async function join() {
    const mine = ++attempt;
    retryAt = Infinity;
    try {
      const t = await connect();
      if (mine !== attempt) return t.close();
      transport = t;
      heardAt = now();
      // Each connection numbers its messages from the start.
      viewSeq = -1;
      t.onMessage((raw) => { if (transport === t) onMessage(raw); });
      t.onClose(() => { if (transport === t) lose(); });
      t.send({ k: "hello", v: VERSION, id });
      report(true);
    } catch (error) {
      if (mine === attempt) lose(error);
    }
  }

  return {
    state,
    /** Connect, or try again after giving up. */
    start() {
      tries = 0;
      set({ status: everOn ? "lost" : "connecting", why: "" });
      return join();
    },
    /** The thumb slid this far, in paddle units, up being positive. */
    move(dx, dy) {
      x += dx;
      y += dy;
      report(false);
    },
    touch(on) {
      touching = on;
      report(true);
    },
    press(key, on) {
      const bit = 1 << KEYS[key];
      mask = on ? mask | bit : mask & ~bit;
      report(true);
    },
    /** The page was hidden or shown: a locked phone must not keep playing. */
    hide(on) {
      if (hidden === on) return;
      if (on) {
        letGo();
        if (transport?.isOpen) transport.send({ k: "away", n: seq++ });
        hidden = true;
        return;
      }
      hidden = false;
      heardAt = now() - (SILENCE_MS - SILENCE_ON_RETURN_MS);
      report(true);
    },
    leave() {
      if (transport?.isOpen) transport.send({ k: "bye" });
      const t = transport;
      transport = null;
      attempt++;
      letGo();
      // The seat is given up, so coming back is a first visit again.
      everOn = false;
      // Let the goodbye out before the line goes.
      setTimeout(() => t?.close(), 200);
      set({ status: "ended", why: "left" });
    },
    /** Call every TICK_MS. */
    tick() {
      const t = now();
      if (hidden || state.status === "ended") return;
      if (transport) {
        if (t - heardAt > SILENCE_MS) return lose();
        if (dirty || t - sentAt >= KEEPALIVE_MS) report(false);
      } else if (t >= retryAt) join();
    },
  };
}
