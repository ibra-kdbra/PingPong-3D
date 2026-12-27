/**
 * Online session logic (pure JS, transport-agnostic, unit-tested).
 *
 * Host-authoritative: the host runs the real match engine, applies the
 * guest's inputs to player 2, and streams snapshots (30 Hz) plus events.
 * The guest keeps a "shadow" of the ball and paddles that it integrates
 * locally between snapshots and eases toward each new one, so the ball
 * moves smoothly even on a jittery link. Events (hits, points, game over)
 * are authoritative and reach both sides identically.
 *
 * All positions on the wire are world coordinates. The guest mirrors its
 * own pointer before sending (its right is world -x) and renders the
 * scene rotated 180°, so both players see themselves at the bottom.
 */
import {
  GRAVITY, TABLE, DEPTH, PADDLE_RANGE_X, MAX_SWING, flyBall, bounceBall,
} from "../game/match.js";
import { arenaById } from "../game/stages.js";

export const PROTOCOL_VERSION = 4;
const SNAPSHOT_INTERVAL = 1 / 30;
const PING_INTERVAL = 2;
/**
 * If nothing arrives for this long the peer is gone: a closed laptop, a
 * killed tab or a dead network never sends a clean close, and WebRTC itself
 * can take 30 s or more to notice.
 *
 * Silence only means that if both sides always have something to say. During
 * a rally they do — snapshots one way, inputs the other — but a paused game,
 * the result screen and a hidden tab draw no frames of play and send
 * nothing, so the caller also runs heartbeat() on a timer (HEARTBEAT_MS)
 * for as long as the session lives.
 */
const PEER_TIMEOUT = 5;
export const HEARTBEAT_MS = 1000;

/** A number off the wire, kept in range; junk reads as zero. */
const within = (v, limit) => Math.max(-limit, Math.min(limit, +v || 0));

/**
 * The match settings a host sends, checked: the guest flies the ball and
 * builds the net from these. The limits are well outside any arena's.
 */
const CFG = {
  gravity: { fallback: GRAVITY, min: -100, max: -1 },
  netHeight: { fallback: TABLE.NET_HEIGHT, min: 0, max: 5 },
  wind: { fallback: 0, min: -30, max: 30 },
  restitution: { fallback: 0.82, min: 0, max: 1 },
  winScore: { fallback: 7, min: 1, max: 99 },
};
const readCfg = (cfg) =>
  Object.fromEntries(
    Object.entries(CFG).map(([key, { fallback, min, max }]) => {
      const v = cfg?.[key];
      return [key, Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback];
    })
  );

const EVENT_TYPES = ["serve", "hit", "bounce", "net", "netcord", "point", "over"];
const evIndex = (t) => EVENT_TYPES.indexOf(t);

export function createHost({ transport, match, arena, name = "Host", now = () => performance.now() / 1000 }) {
  const state = {
    connected: false,
    /** Id of the arena this match is in (game/stages.js). */
    arena: arenaById(arena).id,
    peerName: "",
    latency: 0,
    rematch: { me: false, them: false },
    error: null,
  };
  const listeners = [];
  const emit = (type, data) => listeners.forEach((cb) => cb(type, data));
  const remote = { x: 0, vx: 0, aim: 0, spin: 0, tech: 0, z: DEPTH.HOME, seq: -1, at: 0 };
  let nextSnap = 0;
  let nextPing = 0;
  /**
   * Snapshots carry the score and the phase, so one arriving out of order
   * rewinds the game in front of the player. The channel is ordered, but a
   * protocol that only works because the transport is polite is a protocol
   * waiting to break: number every snapshot and let the guest drop stale
   * ones. The counter never resets, so a snapshot from before a rematch
   * can't be mistaken for a fresh one.
   */
  let snapSeq = 0;
  let current = match;
  let lastSeen = now();
  let lost = false;

  /** Give up on a peer that has stopped talking. */
  const checkAlive = (t) => {
    if (lost || !state.connected || t - lastSeen <= PEER_TIMEOUT) return false;
    lost = true;
    state.connected = false;
    emit("closed", "timeout");
    try {
      transport.close("timeout");
    } catch {
      /* already gone */
    }
    return true;
  };

  const pingIfDue = (t) => {
    if (t < nextPing) return;
    nextPing = t + PING_INTERVAL;
    transport.send({ t: "ping", ts: t });
  };

  /** Keep the link proven while nobody is playing; see PEER_TIMEOUT. */
  const heartbeat = () => {
    const t = now();
    if (state.connected && !checkAlive(t)) pingIfDue(t);
  };

  transport.onMessage((m) => {
    lastSeen = now();
    switch (m.t) {
      case "hello":
        if (m.v !== PROTOCOL_VERSION) {
          transport.send({ t: "bye", why: "version" });
          state.error = "Your friend is running a different version of the game.";
          emit("error", state.error);
          transport.close("version");
          return;
        }
        state.connected = true;
        state.peerName = String(m.name || "Guest").slice(0, 16);
        transport.send({
          t: "welcome",
          v: PROTOCOL_VERSION,
          name,
          cfg: current.state.config,
          arena: state.arena,
        });
        emit("joined", state.peerName);
        break;
      case "input":
        if (m.seq > remote.seq) {
          remote.seq = m.seq;
          remote.x = within(m.x, PADDLE_RANGE_X);
          remote.vx = within(m.vx, MAX_SWING);
          remote.aim = within(m.aim, 1);
          remote.spin = within(m.spin, 1);
          remote.tech = m.tech | 0;
          // Depth is untrusted input like the rest: keep it on the court.
          // A missing or junk value means home, never a paddle at NaN.
          // (null is junk too: +null would be 0, "all the way in".)
          const z = m.z == null ? NaN : +m.z;
          remote.z = Number.isFinite(z) ? Math.max(DEPTH.MIN, Math.min(DEPTH.MAX, z)) : DEPTH.HOME;
          remote.at = now();
        }
        break;
      case "ping":
        transport.send({ t: "pong", ts: m.ts });
        break;
      case "pong":
        state.latency = Math.max(0, (now() - m.ts) / 2);
        break;
      case "rematch":
        state.rematch.them = true;
        emit("rematch", state.rematch);
        break;
      case "leave":
        transport.close("peer-left");
        break;
    }
  });
  transport.onClose((why) => {
    state.connected = false;
    if (!lost) emit("closed", why);
  });

  return {
    state,
    on(cb) { listeners.push(cb); },
    /** Copy the guest's latest input into the engine input for player 2. */
    applyRemoteInput(input) {
      input.p2x = remote.x;
      input.p2vx = remote.vx;
      input.p2aim = remote.aim;
      input.p2spin = remote.spin;
      input.p2tech = remote.tech;
      input.p2z = remote.z;
    },
    /** Called every frame after stepping: streams snapshots, events, pings. */
    afterStep(events, count) {
      const t = now();
      if (checkAlive(t)) return;
      if (count > 0) {
        const list = [];
        for (let i = 0; i < count; i++) {
          const e = events[i];
          list.push([evIndex(e.type), e.a, e.b, e.c || 0]);
        }
        transport.send({ t: "ev", list });
      }
      if (t >= nextSnap) {
        nextSnap = t + SNAPSHOT_INTERVAL;
        const s = current.state;
        const b = s.ball;
        transport.send({
          t: "snap",
          n: ++snapSeq,
          ts: t,
          ball: [b.x, b.y, b.z, b.vx, b.vy, b.vz, b.sx, b.ts],
          p: [
            s.paddles[0].x, s.paddles[0].vx, s.paddles[1].x, s.paddles[1].vx,
            Math.abs(s.paddles[0].z), Math.abs(s.paddles[1].z),
          ],
          ph: s.phase,
          srv: s.server,
          sc: [s.scores[0], s.scores[1]],
          rally: s.rallyHits,
        });
      }
      pingIfDue(t);
    },
    heartbeat,
    /** Swap in a fresh engine (rematch), here or elsewhere, and tell the guest. */
    restart(newMatch, arena = state.arena) {
      current = newMatch;
      state.arena = arenaById(arena).id;
      state.rematch.me = false;
      state.rematch.them = false;
      transport.send({ t: "restart", n: snapSeq, cfg: current.state.config, arena: state.arena });
    },
    /** Tell the guest where a rematch would be, before they agree to one. */
    announceArena(id) {
      if (state.connected) transport.send({ t: "arena", id });
    },
    requestRematch() {
      state.rematch.me = true;
      transport.send({ t: "rematch" });
      emit("rematch", state.rematch);
    },
    /** Send the pause state so the guest freezes too. */
    setPaused(paused) {
      transport.send({ t: "pause", on: !!paused });
    },
    leave() {
      transport.send({ t: "leave" });
      transport.close("left");
    },
  };
}

export function createGuest({ transport, name = "Guest", now = () => performance.now() / 1000 }) {
  const state = {
    connected: false,
    peerName: "",
    latency: 0,
    phase: "serve",
    server: 1,
    scores: [0, 0],
    rally: 0,
    paused: false,
    cfg: readCfg(null),
    arena: arenaById(null).id,
    rematch: { me: false, them: false },
    error: null,
  };
  /** What the guest renders; eased toward the host's truth. */
  const shadow = {
    ball: { x: 0, y: 2, z: TABLE.PADDLE_Z, vx: 0, vy: 0, vz: 0, sx: 0, ts: 0 },
    paddles: [
      { x: 0, z: TABLE.PADDLE_Z, vx: 0 },
      { x: 0, z: -TABLE.PADDLE_Z, vx: 0 },
    ],
  };
  const target = {
    ball: { ...shadow.ball },
    paddles: [
      { x: 0, vx: 0, z: DEPTH.HOME },
      { x: 0, vx: 0, z: DEPTH.HOME },
    ],
    has: false,
  };
  const events = [];
  const listeners = [];
  const emit = (type, data) => listeners.forEach((cb) => cb(type, data));
  let seq = 0;
  let nextPing = 0;
  /** Highest snapshot number applied; anything older is discarded. */
  let lastSnap = -1;
  let lastSeen = now();
  let lost = false;

  /** Give up on a host that has stopped talking. */
  const checkAlive = (t) => {
    if (lost || !state.connected || t - lastSeen <= PEER_TIMEOUT) return false;
    lost = true;
    state.connected = false;
    emit("closed", "timeout");
    try {
      transport.close("timeout");
    } catch {
      /* already gone */
    }
    return true;
  };

  const pingIfDue = (t) => {
    if (t < nextPing) return;
    nextPing = t + PING_INTERVAL;
    transport.send({ t: "ping", ts: t });
  };

  /** Keep the link proven while nobody is playing; see PEER_TIMEOUT. */
  const heartbeat = () => {
    const t = now();
    if (state.connected && !checkAlive(t)) pingIfDue(t);
  };

  transport.onMessage((m) => {
    lastSeen = now();
    switch (m.t) {
      case "welcome":
        state.connected = true;
        state.peerName = String(m.name || "Host").slice(0, 16);
        state.cfg = readCfg(m.cfg);
        state.arena = arenaById(m.arena).id;
        emit("joined", state.peerName);
        break;
      case "bye":
        state.error = m.why === "version" ? "Your friend is running a different version of the game." : "The host ended the game.";
        emit("error", state.error);
        break;
      case "snap": {
        if (m.n !== undefined) {
          if (m.n <= lastSnap) break;
          lastSnap = m.n;
        }
        const b = m.ball;
        Object.assign(target.ball, { x: b[0], y: b[1], z: b[2], vx: b[3], vy: b[4], vz: b[5], sx: b[6], ts: b[7] });
        target.paddles[0].x = m.p[0];
        target.paddles[0].vx = m.p[1];
        target.paddles[1].x = m.p[2];
        target.paddles[1].vx = m.p[3];
        // Distances from the net; v3 hosts sent none, which reads as home.
        if (m.p.length >= 6) {
          target.paddles[0].z = m.p[4];
          target.paddles[1].z = m.p[5];
        }
        if (!target.has) {
          Object.assign(shadow.ball, target.ball);
          target.has = true;
        }
        state.phase = m.ph;
        state.server = m.srv;
        state.scores[0] = m.sc[0];
        state.scores[1] = m.sc[1];
        state.rally = m.rally;
        break;
      }
      case "ev":
        for (const [ti, a, b, c] of m.list) {
          const type = EVENT_TYPES[ti];
          if (type) events.push({ type, a, b, c });
        }
        break;
      case "ping":
        transport.send({ t: "pong", ts: m.ts });
        break;
      case "pong":
        state.latency = Math.max(0, (now() - m.ts) / 2);
        break;
      case "rematch":
        state.rematch.them = true;
        emit("rematch", state.rematch);
        break;
      case "restart":
        // Ignore every snapshot the host sent before the rematch.
        if (m.n !== undefined) lastSnap = m.n;
        state.rematch.me = false;
        state.rematch.them = false;
        state.scores[0] = 0;
        state.scores[1] = 0;
        state.phase = "serve";
        state.rally = 0;
        state.cfg = readCfg(m.cfg);
        state.arena = arenaById(m.arena).id;
        target.has = false;
        emit("restart");
        break;
      case "arena":
        emit("arena", arenaById(m.id).id);
        break;
      case "pause":
        state.paused = !!m.on;
        emit("pause", state.paused);
        break;
      case "leave":
        transport.close("peer-left");
        break;
    }
  });
  transport.onClose((why) => {
    state.connected = false;
    if (!lost) emit("closed", why);
  });

  transport.send({ t: "hello", v: PROTOCOL_VERSION, name });

  const integrate = (b, dt) => {
    if (state.phase !== "rally" || state.paused) return;
    // The engine's own flight and bounce, so the shadow never dives through
    // the table, or bends another way, while waiting for the next snapshot.
    flyBall(b, dt, state.cfg.gravity, state.cfg.wind);
    bounceBall(b, state.cfg.restitution);
  };

  return {
    state,
    shadow,
    on(cb) { listeners.push(cb); },
    /** Send this frame's input (world coordinates). */
    sendInput(x, vx, aim, spin, tech, z = DEPTH.HOME) {
      transport.send({ t: "input", seq: seq++, x, vx, aim, spin, tech, z });
      pingIfDue(now());
    },
    heartbeat,
    /** Advance the shadow: integrate locally, ease toward the host. */
    update(dt) {
      if (checkAlive(now())) return;
      if (!target.has) return;
      integrate(target.ball, dt);
      integrate(shadow.ball, dt);
      const k = Math.min(1, dt * 14);
      const s = shadow.ball;
      const tb = target.ball;
      // Big jumps (serve reset, point) snap; small drift eases.
      const far = Math.hypot(tb.x - s.x, tb.y - s.y, tb.z - s.z) > 2.5;
      const w = far ? 1 : k;
      s.x += (tb.x - s.x) * w;
      s.y += (tb.y - s.y) * w;
      s.z += (tb.z - s.z) * w;
      s.vx = tb.vx;
      s.vy = tb.vy;
      s.vz = tb.vz;
      s.sx = tb.sx;
      s.ts = tb.ts;
      for (let i = 0; i < 2; i++) {
        const p = shadow.paddles[i];
        const tp = target.paddles[i];
        p.x += (tp.x - p.x) * Math.min(1, dt * 18);
        p.vx = tp.vx;
        const wantZ = (i === 0 ? 1 : -1) * tp.z;
        p.z += (wantZ - p.z) * Math.min(1, dt * 18);
      }
    },
    drainEvents(out) {
      const n = events.length;
      for (let i = 0; i < n; i++) out[i] = events[i];
      events.length = 0;
      return n;
    },
    requestRematch() {
      state.rematch.me = true;
      transport.send({ t: "rematch" });
      emit("rematch", state.rematch);
    },
    leave() {
      transport.send({ t: "leave" });
      transport.close("left");
    },
  };
}
