import { useFrame } from "@react-three/fiber";
import { Trail } from "@react-three/drei";
import { useEffect, useMemo, useRef } from "react";
import { createMatch, makeAI, TABLE, BALL_RADIUS, TECH, DEPTH } from "../game/match.js";
import { STAGES, VERSUS_THEME } from "../game/stages.js";
import { useStore } from "../game/store.js";
import { audio } from "../game/audio.js";
import { fx, kick } from "../game/fx.js";
import { touchHeld, releaseTouch } from "../game/touchControls.js";
import { padPlayers, rumble } from "../game/gamepad.js";
import { net } from "../net/current.js";

const NO_KEYS = {};
const HALF_W = TABLE.WIDTH / 2;
const HALF_L = TABLE.LENGTH / 2;
/** How far the mouse drives the player paddle sideways. */
const P1_RANGE = 6.5;
const P2_SPEED = 15;
/** Impact ring lifetime in seconds. */
const RING_LIFE = 0.32;
/** Fixed simulation step (also what online play synchronises on). */
const STEP = 1 / 120;
const MAX_STEPS_PER_FRAME = 8;
/**
 * Paddle colours follow ownership, not player number: your own blade is
 * always the red one and your opponent's the dark one, so the guest — who
 * is engine player 2 — doesn't end up playing with a near-invisible
 * paddle against the dark arena.
 */
const OWN_PADDLE = "#c8452f";
const RIVAL_PADDLE = "#4a5578";
/** Paddle height range driven by pointer height. */
const PADDLE_Y_MIN = 0.8;
const PADDLE_Y_MAX = 2.8;

/**
 * Stepping in and back. Keys walk the wanted depth at DEPTH_WALK units/s;
 * each wheel notch jumps it by DEPTH_NOTCH. The paddle then glides there
 * no faster than DEPTH_GLIDE, so a wheel flick reads as a step rather
 * than a teleport, while held keys (slower than the glide) feel direct.
 */
const DEPTH_WALK = 6;
const DEPTH_NOTCH = 0.6;
const DEPTH_GLIDE = 9;
const clampDepth = (v) => Math.max(DEPTH.MIN, Math.min(DEPTH.MAX, v));
const glide = (from, to, max) => (Math.abs(to - from) <= max ? to : from + Math.sign(to - from) * max);

function Table({ theme, netHeight }) {
  return (
    <group>
      {/* Top */}
      <mesh position={[0, -0.16, 0]} receiveShadow>
        <boxGeometry args={[TABLE.WIDTH, 0.3, TABLE.LENGTH]} />
        <meshStandardMaterial color={theme.table} roughness={0.85} />
      </mesh>
      {/* Boundary + centre lines */}
      {[
        { pos: [-HALF_W + 0.08, 0.001, 0], size: [0.12, 0.01, TABLE.LENGTH] },
        { pos: [HALF_W - 0.08, 0.001, 0], size: [0.12, 0.01, TABLE.LENGTH] },
        { pos: [0, 0.001, -HALF_L + 0.08], size: [TABLE.WIDTH, 0.01, 0.12] },
        { pos: [0, 0.001, HALF_L - 0.08], size: [TABLE.WIDTH, 0.01, 0.12] },
        { pos: [0, 0.001, 0], size: [0.06, 0.01, TABLE.LENGTH] },
      ].map((line, i) => (
        <mesh key={i} position={line.pos}>
          <boxGeometry args={line.size} />
          <meshBasicMaterial color="#e8ecf8" />
        </mesh>
      ))}
      {/* Net */}
      <mesh position={[0, netHeight / 2, 0]}>
        <boxGeometry args={[TABLE.WIDTH + 0.6, netHeight, 0.04]} />
        <meshStandardMaterial color="#10131f" transparent opacity={0.72} />
      </mesh>
      <mesh position={[0, netHeight - 0.03, 0]}>
        <boxGeometry args={[TABLE.WIDTH + 0.6, 0.07, 0.06]} />
        <meshBasicMaterial color="#e8ecf8" />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (HALF_W + 0.35), netHeight / 2, 0]}>
          <cylinderGeometry args={[0.06, 0.06, netHeight, 8]} />
          <meshStandardMaterial color="#39415f" />
        </mesh>
      ))}
      {/* Legs */}
      {[
        [-HALF_W + 0.6, -HALF_L + 1],
        [HALF_W - 0.6, -HALF_L + 1],
        [-HALF_W + 0.6, HALF_L - 1],
        [HALF_W - 0.6, HALF_L - 1],
      ].map(([x, z], i) => (
        <mesh key={i} position={[x, -2.6, z]}>
          <boxGeometry args={[0.25, 4.9, 0.25]} />
          <meshStandardMaterial color="#232a44" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

function PaddleMesh({ color }) {
  return (
    <group rotation={[Math.PI / 2.08, 0, 0]} scale={[0.85, 0.85, 0.85]}>
      <mesh castShadow>
        <cylinderGeometry args={[0.95, 0.95, 0.14, 24]} />
        <meshStandardMaterial color={color} roughness={0.6} />
      </mesh>
      <mesh position={[0, -1.25, 0]} castShadow>
        <boxGeometry args={[0.34, 0.9, 0.16]} />
        <meshStandardMaterial color="#b98a4e" roughness={0.8} />
      </mesh>
    </group>
  );
}

/**
 * Runs the whole match: reads inputs, steps the engine, writes transforms
 * to the meshes, and forwards engine events to store + audio. All hot-path
 * data lives in refs; React re-renders only on phase/point changes.
 */
export default function MatchScene() {
  const mode = useStore((state) => state.mode);
  const stageIndex = useStore((state) => state.stage);
  const { matchPoint, matchOver, rallyTick, flash, setOnline } = useStore(
    (state) => state.api
  );
  const stage = mode === "adventure" ? STAGES[stageIndex] : null;
  const theme = stage ? stage.theme : VERSUS_THEME;
  const physics = stage?.physics ?? {};
  const online = mode === "online";
  const isGuest = online && net.role === "guest";
  const isHost = online && net.role === "host";
  const session = online ? net.session : null;
  /** Which engine player index is "me" (0 or 1). */
  const me = isGuest ? 1 : 0;

  const match = useMemo(
    () =>
      isGuest
        ? null
        : isHost
          ? net.match
          : createMatch({
              ai: stage ? makeAI(stage.ai) : null,
              winScore: stage ? stage.winScore : 7,
              ...physics,
            }),
    // A new engine per mount; MatchScene is keyed by matchKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  // Dev builds only, like window.__game: lets a browser test read the
  // engine it is playing against. Stripped from production.
  if (import.meta.env.DEV) window.__match = match;
  const netHeight = match ? match.state.config.netHeight : session.state.cfg.netHeight;
  const guestRally = useRef(0);
  const latencySync = useRef(0);

  const ballRef = useRef();
  const shadowRef = useRef();
  const ringRef = useRef();
  const p1Ref = useRef();
  const p2Ref = useRef();
  const events = useRef(new Array(16)).current;
  const input = useRef({
    p1x: 0, p1vx: 0, p1aim: 0, p1spin: 0, p1tech: TECH.DRIVE,
    p2x: 0, p2vx: 0, p2aim: 0.1, p2spin: 0, p2tech: TECH.DRIVE,
  }).current;
  // Dev only, after the declaration it reads: what the paddle will play.
  if (import.meta.env.DEV) window.__input = input;
  const keys = useRef({
    left: false, right: false, up: false, down: false,
    p2brush: false, p2loop: false, p2chop: false,
    space: false, lmb: false, rmb: false,
    fwd: false, back: false, p2fwd: false, p2back: false,
  });
  /** Where each player stands (distance from the net) and wants to. */
  const depth = useRef({
    p1: DEPTH.HOME, p1Want: DEPTH.HOME,
    p2: DEPTH.HOME, p2Want: DEPTH.HOME,
  });
  const prevP1 = useRef(0);
  const ringAge = useRef(RING_LIFE);
  const accumulator = useRef(0);
  /** Swing lunge energy per paddle, decays each frame. */
  const lunge = useRef([0, 0]);
  const p2y = useRef(1.1);

  // Input: pointer buttons (P1 techniques), keyboard (P1 chop, P2 in versus).
  useEffect(() => {
    const k = keys.current;
    const setKey = (e, v) => {
      const key = e.key.toLowerCase();
      if (key === " ") {
        k.space = v;
        if (useStore.getState().phase === "playing") e.preventDefault();
      }
      // Solo modes: the keyboard is free, so W/S (or the arrows) step you
      // in and back. In versus those keys belong to player 2.
      if (mode !== "versus") {
        if (key === "w" || key === "arrowup") k.fwd = v;
        if (key === "s" || key === "arrowdown") k.back = v;
        return;
      }
      if (key === "r") k.p2fwd = v;
      if (key === "f") k.p2back = v;
      if (key === "a" || key === "arrowleft") k.left = v;
      if (key === "d" || key === "arrowright") k.right = v;
      if (key === "w" || key === "arrowup") k.up = v;
      if (key === "s" || key === "arrowdown") k.down = v;
      if (key === "shift") k.p2brush = v;
      if (key === "e") k.p2loop = v;
      if (key === "q") k.p2chop = v;
    };
    const down = (e) => setKey(e, true);
    const up = (e) => setKey(e, false);
    // Mouse buttons only. A finger or a stylus has to be down just to
    // steer, and it reports itself as the left button, so reading it here
    // would put curve on every swipe; touch screens curve with the on-screen
    // Curve button instead. Ignoring their lifts too means a tap can't
    // cancel a curve a mouse is holding on a touchscreen laptop.
    const pointerDown = (e) => {
      if (e.pointerType !== "mouse") return;
      if (e.button === 0) k.lmb = true;
      if (e.button === 2) k.rmb = true;
    };
    const pointerUp = (e) => {
      if (e.pointerType !== "mouse") return;
      if (e.button === 0) k.lmb = false;
      if (e.button === 2) k.rmb = false;
    };
    const noMenu = (e) => {
      if (useStore.getState().phase === "playing") e.preventDefault();
    };
    // The wheel steps the mouse player in (scroll up, toward the net) and
    // back — the one depth control that needs no second hand, so it works
    // in versus too, where the keyboard belongs to player 2.
    const wheel = (e) => {
      const game = useStore.getState();
      if (game.phase !== "playing" || game.phones[0] || (mode === "versus" && game.keyboardP1)) return;
      e.preventDefault();
      const d = depth.current;
      d.p1Want = clampDepth(d.p1Want + Math.sign(e.deltaY) * DEPTH_NOTCH);
    };
    // Don't let a focused menu button eat Space/Enter during play.
    document.activeElement?.blur?.();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("pointerdown", pointerDown);
    window.addEventListener("pointerup", pointerUp);
    window.addEventListener("contextmenu", noMenu);
    // Not passive: without preventDefault the wheel would scroll the page.
    window.addEventListener("wheel", wheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("pointerdown", pointerDown);
      window.removeEventListener("pointerup", pointerUp);
      window.removeEventListener("contextmenu", noMenu);
      window.removeEventListener("wheel", wheel);
    };
  }, [mode, keys]);

  // Leaving a match must hand the camera back at its normal distance.
  useEffect(() => () => {
    fx.depth = 0;
    // A thumb still on a touch button when the match ends must not carry
    // into the next match, stepping or holding a stroke.
    releaseTouch();
  }, []);

  const ring = (x, y, z) => {
    if (!ringRef.current) return;
    ringRef.current.position.set(x, y, z);
    ringAge.current = 0;
  };

  useFrame((state, rawDelta) => {
    const game = useStore.getState();
    // Player 1 aims with the mouse (or a finger), or with a controller
    // while it has the paddle; PadInput has already read it this frame.
    const dt = Math.min(rawDelta, 1 / 30);
    const keyboard = mode === "versus" && game.keyboardP1;
    if (keyboard && game.phase === "playing") {
      // P2 explicitly freed the keys. Use the same speeds and buttons
      // as the far paddle, with height in pointer units for the camera.
      const k = keys.current;
      const clamp = (v) => Math.max(-1, Math.min(1, v));
      keyboard.active = true;
      keyboard.x = clamp(keyboard.x + (k.right - k.left) * P2_SPEED * dt / P1_RANGE);
      keyboard.y = clamp(keyboard.y + (k.up - k.down) * 2 * dt / 1.4);
      keyboard.step = k.p2back - k.p2fwd;
      keyboard.curve = k.p2brush;
      keyboard.loop = k.p2loop;
      keyboard.chop = k.p2chop;
    }
    const pad1 = keyboard || game.phones[0]?.pad || padPlayers[0];
    const pointer = pad1.active ? pad1 : state.pointer;
    const targetX = pointer.x * P1_RANGE;
    if (game.phase !== "playing") {
      // Track the paddle even while paused so the first resumed frame
      // doesn't see a huge position delta as swing velocity.
      prevP1.current = targetX;
      if (game.phones[1] && mode === "versus") input.p2x = 0;
      accumulator.current = 0;
      return;
    }
    const k = game.phones[0] || keyboard ? NO_KEYS : keys.current;
    const touch = game.phones[0] || keyboard ? NO_KEYS : touchHeld;

    // Player 1: mouse. x position, swing velocity, loft from mouse height;
    // hold the left button (or the Curve button) while swinging to brush,
    // right button to loop, Space to chop. A controller plays the same
    // inputs: its sticks move the pointer, its shoulders are the buttons.
    input.p1vx =
      dt > 0
        ? Math.max(-40, Math.min(40, (targetX - prevP1.current) / dt))
        : 0;
    prevP1.current = targetX;
    input.p1x = targetX;
    input.p1aim = Math.max(-1, Math.min(1, pointer.y * 1.4));
    input.p1spin = k.lmb || touch.curve || pad1.curve
      ? Math.sign(input.p1vx) * Math.min(Math.abs(input.p1vx) / 22, 1)
      : 0;
    // Mouse and keyboard, or the touch buttons; loop wins if both are held,
    // as it does with the right button and Space.
    input.p1tech = k.rmb || touch.loop || pad1.loop
      ? TECH.LOOP
      : k.space || touch.chop || pad1.chop ? TECH.CHOP : TECH.DRIVE;

    // Depth: keys walk where you want to stand, the wheel jumps it, and
    // the paddle glides there. The camera follows, so stepping back is
    // felt as a step back rather than seen as a paddle shrinking.
    const d = depth.current;
    // Keys, the on-screen step buttons or the controller, whichever is held.
    const fwd = k.fwd || touch.fwd;
    const back = k.back || touch.back;
    const walk = Math.max(-1, Math.min(1, (back ? 1 : 0) - (fwd ? 1 : 0) + pad1.step));
    d.p1Want = clampDepth(d.p1Want + walk * DEPTH_WALK * dt);
    d.p1 = glide(d.p1, d.p1Want, DEPTH_GLIDE * dt);
    input.p1z = d.p1;
    fx.depth = d.p1 - DEPTH.HOME;

    // Player 2 (versus): keyboard. Shift while moving brushes, E loops,
    // Q chops, R/F step in and back — or the second controller, which
    // plays exactly like player 1's. Whichever was used last has the paddle.
    if (mode === "versus") {
      const k = game.phones[1] ? NO_KEYS : keys.current;
      const pad2 = game.phones[1]?.pad ?? padPlayers[1];
      if (k.left || k.right || k.up || k.down) pad2.active = false;
      if (pad2.active) {
        const x = pad2.x * P1_RANGE;
        input.p2vx = dt > 0 ? Math.max(-40, Math.min(40, (x - input.p2x) / dt)) : 0;
        input.p2x = x;
        input.p2aim = Math.max(-1, Math.min(1, pad2.y * 1.4));
        input.p2spin = k.p2brush || pad2.curve
          ? Math.sign(input.p2vx) * Math.min(Math.abs(input.p2vx) / 22, 1)
          : 0;
      } else {
        const vx = (k.right ? P2_SPEED : 0) - (k.left ? P2_SPEED : 0);
        input.p2x = Math.max(-P1_RANGE, Math.min(P1_RANGE, input.p2x + vx * dt));
        input.p2vx = vx;
        input.p2aim = Math.max(
          -1,
          Math.min(1, input.p2aim + ((k.up ? 1 : 0) - (k.down ? 1 : 0)) * dt * 2)
        );
        input.p2spin = k.p2brush && vx !== 0 ? Math.sign(vx) : 0;
        // A controller picked up next takes over from here, not from centre.
        pad2.x = input.p2x / P1_RANGE;
      }
      input.p2tech = k.p2loop || pad2.loop ? TECH.LOOP : k.p2chop || pad2.chop ? TECH.CHOP : TECH.DRIVE;
      const walk2 = Math.max(-1, Math.min(1, (k.p2back ? 1 : 0) - (k.p2fwd ? 1 : 0) + pad2.step));
      d.p2Want = clampDepth(d.p2Want + walk2 * DEPTH_WALK * dt);
      d.p2 = glide(d.p2, d.p2Want, DEPTH_GLIDE * dt);
      input.p2z = d.p2;
    }

    let ball;
    let paddles;
    let n = 0;

    if (isGuest) {
      // Guest: mirror the pointer into world space, send it, advance the
      // shadow, and take events from the host.
      const wx = -input.p1x;
      const wvx = -input.p1vx;
      const wspin = -input.p1spin;
      // Depth is a distance from the net, the same on both sides, so it
      // crosses the mirror unchanged.
      session.sendInput(wx, wvx, input.p1aim, wspin, input.p1tech, input.p1z);
      session.update(dt);
      ball = session.shadow.ball;
      paddles = session.shadow.paddles;
      // Own paddle is predicted locally: no waiting for the round trip.
      paddles[1].x = wx;
      paddles[1].vx = wvx;
      paddles[1].z = -input.p1z;
      n = session.drainEvents(events);
      if (session.state.rally > guestRally.current) guestRally.current = session.state.rally;
    } else {
      if (isHost) session.applyRemoteInput(input);
      // Fixed-step simulation: identical physics at any frame rate.
      accumulator.current += dt;
      let steps = 0;
      while (accumulator.current >= STEP && steps < MAX_STEPS_PER_FRAME) {
        match.step(STEP, input);
        accumulator.current -= STEP;
        steps++;
      }
      if (steps === MAX_STEPS_PER_FRAME) accumulator.current = 0;
      ball = match.state.ball;
      paddles = match.state.paddles;
      n = match.drainEvents(events);
      if (isHost) session.afterStep(events, n);
    }

    if (online) {
      latencySync.current += dt;
      if (latencySync.current > 1) {
        latencySync.current = 0;
        const lat = session.state.latency;
        if (Math.abs(lat - useStore.getState().online.latency) > 0.004) setOnline({ latency: lat });
      }
    }
    const scores = match ? match.state.scores : session.state.scores;
    const server = match ? match.state.server : session.state.server;
    const rallyHits = match ? match.state.rallyHits : session.state.rally;
    const bestRally = match ? match.state.bestRally : guestRally.current;
    const myPlayer = me + 1;

    for (let i = 0; i < n; i++) {
      const e = events[i];
      if (e.type === "hit") {
        audio.ping(6 + e.b * 0.25);
        ring(ball.x, ball.y, ball.z);
        rallyTick(rallyHits);
        lunge.current[e.a - 1] = 1;
        // The hitter's controller feels it: a tap, or a thump for a smash.
        const hitter = e.a === myPlayer ? padPlayers[0] : mode === "versus" ? padPlayers[1] : null;
        const phone = mode === "versus" || e.a === 1 ? game.phones[e.a - 1] : null;
        if (phone) phone.rumble(0.2, 0.6, e.b > 34 ? 140 : 60);
        else if (hitter?.active && !(keyboard && e.a === 1)) {
          if (e.b > 34) rumble(hitter.index, 0.8, 1, 140);
          else rumble(hitter.index, 0.2, 0.6, 60);
        }
        if (e.b > 34) {
          audio.smash();
          kick(0.35);
          if (e.a === myPlayer) flash("Smash");
        } else if (e.a === myPlayer && e.c === TECH.LOOP) flash("Loop");
        else if (e.a === myPlayer && e.c === TECH.CHOP) flash("Chop");
        else if (e.a === myPlayer && Math.abs(ball.sx) > 0.6) flash("Curve");
      } else if (e.type === "bounce") {
        audio.ping(2 + e.b * 0.12);
        ring(ball.x, 0.02, ball.z);
      } else if (e.type === "serve") audio.serve();
      else if (e.type === "net") {
        audio.net();
        kick(0.2);
      } else if (e.type === "netcord") {
        audio.netCord();
        flash("Net cord", "Still in play");
      } else if (e.type === "point") {
        kick(0.5);
        matchPoint(e.a, e.b, scores, server);
      } else if (e.type === "over") matchOver(e.a, bestRally);
    }

    // Write transforms.
    if (ballRef.current) {
      const m = ballRef.current;
      m.position.set(ball.x, ball.y, ball.z);
      // Roll with the flight, plus a visible twist from sidespin.
      m.rotation.x -= ball.vz * dt * 1.6;
      m.rotation.z += (ball.vx * 0.6 + ball.sx * 18) * dt;
    }
    if (shadowRef.current) {
      // Blob shadow on the table: reads where the ball will land.
      const s = shadowRef.current;
      const over =
        Math.abs(ball.x) < HALF_W + 0.3 && Math.abs(ball.z) < HALF_L + 0.3;
      s.visible = over && ball.y > 0;
      s.position.set(ball.x, 0.012, ball.z);
      const k = Math.max(0.35, 1 - ball.y * 0.09);
      s.scale.set(k, k, 1);
      s.material.opacity = 0.18 + 0.32 * Math.max(0, 1 - ball.y * 0.12);
    }
    if (ringRef.current) {
      ringAge.current += dt;
      const t = Math.min(ringAge.current / RING_LIFE, 1);
      const r = ringRef.current;
      r.visible = t < 1;
      const k = 0.4 + t * 1.6;
      r.scale.set(k, k, 1);
      r.material.opacity = (1 - t) * 0.7;
    }
    // Paddles: height follows the pointer (P2: the ball), the face opens
    // for lobs/chops and closes for drives/loops, the blade twists for a
    // brush, and each hit lunges the paddle toward the net.
    const decay = Math.max(0, 1 - dt * 7);
    lunge.current[0] *= decay;
    lunge.current[1] *= decay;
    const refs = [p1Ref.current, p2Ref.current];
    const own = refs[me];
    const other = refs[1 - me];
    const dirs = [-1, 1]; // toward the net for player 1 / player 2
    if (own) {
      const y = PADDLE_Y_MIN + ((pointer.y + 1) / 2) * (PADDLE_Y_MAX - PADDLE_Y_MIN);
      const sign = me === 0 ? 1 : -1;
      const face =
        sign * (input.p1aim * 0.35 + (input.p1tech === TECH.CHOP ? 0.45 : input.p1tech === TECH.LOOP ? -0.3 : 0));
      own.position.set(paddles[me].x, y, paddles[me].z + dirs[me] * lunge.current[me] * 0.9);
      own.rotation.set(face, -input.p1spin * 0.7 * sign, -paddles[me].vx * 0.012 * sign);
      const sc = 1 + lunge.current[me] * 0.12;
      own.scale.set(sc, sc, sc);
    }
    if (other) {
      const o = 1 - me;
      const sideSign = o === 1 ? -1 : 1;
      const near = sideSign * ball.z < 0 ? Math.max(0, Math.min(1, (sideSign * -ball.z - 2) / 4)) : 0;
      let wantY = near > 0 ? Math.max(PADDLE_Y_MIN, Math.min(PADDLE_Y_MAX, ball.y)) : 1.1;
      let face2 = 0;
      let twist = 0;
      if (mode === "versus") {
        wantY = PADDLE_Y_MIN + ((input.p2aim + 1) / 2) * (PADDLE_Y_MAX - PADDLE_Y_MIN) * 0.6 + 0.3;
        face2 = -input.p2aim * 0.35 + (input.p2tech === TECH.CHOP ? -0.45 : input.p2tech === TECH.LOOP ? 0.3 : 0);
        twist = input.p2spin * 0.7;
      }
      p2y.current += (wantY - p2y.current) * Math.min(1, dt * 8);
      other.position.set(paddles[o].x, p2y.current, paddles[o].z + dirs[o] * lunge.current[o] * 0.9);
      other.rotation.set(face2, twist, paddles[o].vx * 0.012 * (o === 1 ? 1 : -1));
      const sc = 1 + lunge.current[o] * 0.12;
      other.scale.set(sc, sc, sc);
    }
  });

  return (
    <group>
      <Table theme={theme} netHeight={netHeight} />
      <group ref={p1Ref} position={[0, 1.1, TABLE.PADDLE_Z]}>
        <PaddleMesh color={me === 0 ? OWN_PADDLE : RIVAL_PADDLE} />
      </group>
      <group ref={p2Ref} position={[0, 1.1, -TABLE.PADDLE_Z]}>
        <PaddleMesh color={me === 1 ? OWN_PADDLE : RIVAL_PADDLE} />
      </group>
      <Trail
        width={1.1}
        length={5}
        color={theme.accent}
        attenuation={(t) => t * t}
        decay={2.5}
      >
        <mesh ref={ballRef} castShadow position={[0, 2, TABLE.PADDLE_Z]}>
          <sphereGeometry args={[BALL_RADIUS, 24, 24]} />
          <meshStandardMaterial color="#f6f2e8" roughness={0.35} />
        </mesh>
      </Trail>
      {/* Landing shadow */}
      <mesh ref={shadowRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <circleGeometry args={[BALL_RADIUS * 1.4, 20]} />
        <meshBasicMaterial color="#05070f" transparent opacity={0.4} depthWrite={false} />
      </mesh>
      {/* Impact ring */}
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.32, 0.42, 28]} />
        <meshBasicMaterial color={theme.accent} transparent opacity={0.6} depthWrite={false} />
      </mesh>
      {/* Grounding: faint floor far below the table */}
      <mesh position={[0, -5.2, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[160, 160]} />
        <meshStandardMaterial color={theme.bg} roughness={1} />
      </mesh>
      <gridHelper
        args={[60, 40, theme.grid[0], theme.grid[1]]}
        position={[0, -5.15, 0]}
      />
    </group>
  );
}
