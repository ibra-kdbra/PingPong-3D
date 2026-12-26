/** Phone controllers: pairing, dropping out and back, and how a swipe feels. */
import test from "node:test";
import assert from "node:assert/strict";
import {
  KEYS, VERSION, keyFromHash, linkFor, makeKey, readFromGame, readFromPhone, roomFor,
} from "../src/phone/protocol.js";
import { FIRST_INDEX, PHONE_ID, createPhonePad } from "../src/phone/phonePad.js";
import { createSeats } from "../src/phone/seats.js";
import { createRemote } from "../src/phone/remote.js";
import {
  assignPads, createPadPlayer, drivePadPlayer, isPhone, mergePads, padLabels, readPad,
} from "../src/game/gamepad.js";
import { createSwing } from "../src/game/timing.js";
import { createLoopbackPair, peerIdFor } from "../src/net/transport.js";

const bits = (...names) => names.reduce((mask, name) => mask | (1 << KEYS[name]), 0);
const input = (n, over = {}) => ({ k: "in", n, x: 0, y: 0, d: 0, b: 0, ...over });
const idOf = (letter) => letter.repeat(20);

/** A game with a hand-cranked clock, and phones that speak raw messages. */
function table({ admitting = true } = {}) {
  let t = 0;
  const timers = [];
  const log = { drops: 0, changes: 0 };
  const view = { show: "menu", keepup: false, who: "", muted: false };
  const seats = createSeats({
    now: () => t,
    later: (fn, ms) => timers.push({ at: t + ms, fn }),
    viewFor: () => view,
    onChange: () => log.changes++,
    onDrop: () => log.drops++,
  });
  seats.admit(admitting);
  const wait = (ms) => {
    for (let left = ms; left > 0; left -= 50) {
      t += Math.min(50, left);
      for (const timer of timers.splice(0)) timer.at <= t ? timer.fn() : timers.push(timer);
    }
  };
  const phone = (id, { v = VERSION, hello = true } = {}) => {
    const { a, b, flushAll } = createLoopbackPair();
    const heard = [];
    b.onMessage((m) => heard.push(m));
    seats.accept(a);
    const say = (m) => { b.send(m); flushAll(); };
    if (hello) say({ k: "hello", v, id });
    return { say, heard, line: b, last: (k) => heard.filter((m) => m.k === k).at(-1), flush: flushAll };
  };
  return { seats, log, view, wait, phone, now: () => t };
}

test("the key in the code is long, unambiguous, and survives the link", () => {
  const keys = new Set(Array.from({ length: 500 }, makeKey));
  assert.equal(keys.size, 500);
  const key = [...keys][0];
  assert.match(key, /^[A-HJ-NP-Z2-9]{20}$/);
  const link = linkFor("https://example.com/game/pad.html", key);
  assert.equal(keyFromHash(new URL(link).hash), key);
  // Browsers keep what follows # to themselves; servers must never see it.
  assert.ok(!new URL(link).pathname.includes(key) && !new URL(link).search.includes(key));
  for (const bad of ["", "#", "#ABC", `#${key}x`, `#${key.toLowerCase()}`, `#${"0".repeat(20)}`]) {
    assert.equal(keyFromHash(bad), null);
  }
  // A shape the connection library accepts, and no room code can be typed as.
  assert.match(peerIdFor(roomFor(key)), /^[A-Za-z0-9]+(?:[ _-][A-Za-z0-9]+)*$/);
});

test("only well-formed messages get past the door, in both directions", () => {
  const junk = [
    null, undefined, 7, "in", [], {}, { k: "nope" }, { k: "hello" }, { k: "hello", id: "short" },
    input(-1), input(1.5), input("1"), input(1, { x: NaN }), input(1, { x: Infinity }), input(1, { y: 1e9 }),
    input(1, { x: "2" }), input(1, { x: null }), input(1, { b: -1 }), input(1, { b: 2.5 }), { k: "away", n: NaN },
  ];
  for (const m of junk) assert.equal(readFromPhone(m), null, JSON.stringify(m));
  // Buttons a phone doesn't have are dropped rather than believed.
  assert.equal(readFromPhone(input(1, { b: 0xffffff })).b, Object.values(KEYS).reduce((m, i) => m | (1 << i), 0));
  for (const m of [null, "view", { k: "view", n: -1 }, { k: "buzz", ms: "long" }, { k: "no", why: "<b>" }]) {
    assert.equal(readFromGame(m), null, JSON.stringify(m));
  }
  assert.equal(readFromGame({ k: "buzz", ms: 1e9 }).ms, 400);
  assert.equal(readFromGame({ k: "view", v: 1, n: 0, who: "<img>" }).who, "");
});

test("a phone reads as an ordinary controller", () => {
  let t = 1000;
  const buzzes = [];
  const pad = createPhonePad(1, { now: () => t, buzz: (ms) => buzzes.push(ms) });
  assert.equal(pad.index, FIRST_INDEX + 1);
  assert.ok(isPhone(pad.id) && !isPhone("Xbox 360 Controller"));
  assert.equal(padLabels(PHONE_ID).curve, "Curve");
  pad.feed({ x: 0, y: 0, d: true, b: bits("curve", "up", "pause") });
  const snap = readPad(pad);
  assert.deepEqual([snap.curve, snap.loop, snap.chop, snap.up, snap.start, snap.a], [true, false, false, true, true, false]);
  pad.vibrationActuator.playEffect("dual-rumble", { duration: 60 });
  assert.deepEqual(buzzes, [60]);
});

test("a tap too quick for any frame to see still presses", () => {
  let t = 0;
  const pad = createPhonePad(0, { now: () => t, buzz() {} });
  pad.feed({ x: 0, y: 0, d: false, b: bits("ok") });
  pad.feed({ x: 0, y: 0, d: false, b: 0 });
  t = 33;
  assert.equal(readPad(pad).a, true, "one 30 fps frame later");
  t = 100;
  assert.equal(readPad(pad).a, false, "and then lets go");
});

test("all of a swipe arrives, whatever the frame rate", () => {
  for (const fps of [30, 60, 144, 240]) {
    const pad = createPhonePad(0, { now: () => 0, buzz() {} });
    // The first message is where the thumb already was, not a movement.
    pad.feed({ x: 500, y: -20, d: true, b: 0 });
    pad.feed({ x: 500.9, y: -20.2, d: true, b: 0 });
    let dx = 0, dy = 0;
    for (let i = 0; i < fps; i++) {
      const drag = pad.takeDrag(1 / fps);
      dx += drag.dx;
      dy += drag.dy;
    }
    assert.ok(Math.abs(dx - 0.9) < 1e-9 && Math.abs(dy + 0.2) < 1e-9, `${fps} fps: ${dx}, ${dy}`);
  }
});

/** Play a steady swipe over bad Wi-Fi and measure the swing the match would see. */
function swipeOverWifi({ fps, jitterMs, sendHz = 60, speed = 3 }) {
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pad = createPhonePad(0, { now: () => 0, buzz() {} });
  const packets = [];
  for (let n = 0; n < sendHz; n++) {
    packets.push({ n, at: n / sendHz + (rng() * jitterMs) / 1000, x: (n / sendHz) * speed });
  }
  packets.sort((a, b) => a.at - b.at);
  const swing = createSwing();
  const seen = [];
  let x = 0, newest = -1;
  for (let frame = 1; frame < fps * 0.9; frame++) {
    const t = frame / fps;
    while (packets.length && packets[0].at <= t) {
      const p = packets.shift();
      if (p.n <= newest) continue;
      newest = p.n;
      pad.feed({ x: p.x, y: 0, d: true, b: 0 });
    }
    x += pad.takeDrag(1 / fps).dx;
    const v = swing.push(x, 1 / fps);
    if (t > 0.3) seen.push(v / speed);
  }
  return { low: Math.min(...seen), high: Math.max(...seen) };
}

test("a steady swipe reads as a steady swing, even over jittery Wi-Fi", () => {
  for (const fps of [60, 144, 240]) {
    const { low, high } = swipeOverWifi({ fps, jitterMs: 15 });
    assert.ok(low > 0.45 && high < 1.8, `${fps} fps: ${low.toFixed(2)} to ${high.toFixed(2)} of the real speed`);
  }
});

test("sliding up lobs, a flat swipe's arc doesn't, and lifting settles", () => {
  const pad = createPhonePad(0, { now: () => 0, buzz() {} });
  const settle = (seconds) => {
    let drag;
    for (let i = 0; i < seconds * 60; i++) drag = pad.takeDrag(1 / 60);
    return drag.loft;
  };
  pad.feed({ x: 0, y: 0, d: true, b: 0 });
  pad.feed({ x: 1.5, y: 0.25, d: true, b: 0 });
  assert.equal(settle(0.3), 0, "20 px of rise in a wide swipe is only a thumb's arc");
  pad.feed({ x: 1.5, y: 2, d: true, b: 0 });
  assert.equal(settle(0.5), 1);
  pad.feed({ x: 1.5, y: 2, d: false, b: 0 });
  assert.equal(settle(0.5), 0);
});

test("the phone takes over from the mouse where the paddle is, and stops at the edge", () => {
  const p = createPadPlayer();
  const still = { ...readPad({ index: 100, id: PHONE_ID }), drag: { dx: 0, dy: 0, loft: 0 } };
  const slide = (dx, dy = 0) => ({ ...still, drag: { dx, dy, loft: 0.5 } });
  drivePadPlayer(p, still, 1 / 60, { from: { x: 0.4, y: 0 } });
  assert.equal(p.active, false, "resting on the phone doesn't take the paddle");
  drivePadPlayer(p, slide(0.1), 1 / 60, { from: { x: 0.4, y: 0 } });
  assert.ok(p.active && Math.abs(p.x - 0.5) < 1e-9);
  assert.equal(p.y, 0.5);
  drivePadPlayer(p, slide(5), 1 / 60);
  assert.equal(p.x, 1);
  // Like a touchpad: turning back moves at once, with no overshoot to undo.
  drivePadPlayer(p, slide(-0.1), 1 / 60);
  assert.ok(Math.abs(p.x - 0.9) < 1e-9);
  const k = createPadPlayer();
  drivePadPlayer(k, slide(0.2, 0.3), 1 / 60, { keepup: true });
  assert.ok(Math.abs(k.x - 0.2) < 1e-9 && Math.abs(k.y - 0.3) < 1e-9);
});

test("a phone and a controller share the one-player paddle, and split two players", () => {
  const pad = readPad({ index: 0, id: "Xbox", axes: [0, 0, 0, 0], buttons: [] });
  const phone = { ...readPad({ index: 100, id: PHONE_ID }), drag: { dx: 0.05, dy: 0, loft: 0 } };
  const both = mergePads([pad, phone]);
  assert.equal(both.drag.dx, 0.05);
  assert.equal(both.index, 100, "the one being used is the one that buzzes");
  const [one, two] = assignPads([pad, phone], true);
  assert.equal(one.id, "Xbox");
  assert.equal(two.id, PHONE_ID);
});

test("two phones pair; a third, an old page and a closed door are told why", () => {
  const { seats, phone, wait } = table();
  const a = phone(idOf("A"));
  assert.equal(a.last("view").show, "menu");
  phone(idOf("B"));
  assert.deepEqual(seats.status(), ["on", "on"]);
  const c = phone(idOf("C"));
  assert.equal(c.last("no").why, "full");
  assert.equal(c.line.isOpen, true, "the reason needs a moment to arrive");
  wait(500);
  assert.equal(c.line.isOpen, false);
  assert.equal(phone(idOf("D"), { v: VERSION + 1 }).last("no").why, "version");
  assert.deepEqual(seats.pads().map((p) => p.index), [FIRST_INDEX, FIRST_INDEX + 1]);
});

test("once pairing closes the code is no use to a stranger, but a paired phone can return", () => {
  const { seats, phone } = table();
  const a = phone(idOf("A"));
  seats.admit(false);
  assert.equal(phone(idOf("Z")).last("no").why, "closed");
  assert.deepEqual(seats.status(), ["on", "free"]);
  a.line.close();
  assert.deepEqual(seats.status(), ["off", "free"]);
  const back = phone(idOf("A"));
  assert.ok(back.last("view"));
  assert.deepEqual(seats.status(), ["on", "free"]);
});

test("a phone that drops keeps its player, and the game hears about it once", () => {
  const { seats, phone, log } = table();
  const a = phone(idOf("A"));
  phone(idOf("B"));
  const [first] = seats.pads();
  a.say(input(0, { b: bits("curve"), d: 1 }));
  a.line.close();
  assert.equal(log.drops, 1);
  assert.equal(readPad(first).curve, false, "nothing stays held");
  // Player 2 must not become player 1 because player 1's phone went to sleep.
  assert.equal(seats.pads()[1].index, FIRST_INDEX + 1);
  phone(idOf("A"));
  assert.equal(seats.pads()[0], first);
  assert.deepEqual(seats.status(), ["on", "on"]);
});

test("a reload while still connected swaps lines without a pause", () => {
  const { seats, phone, log } = table();
  const old = phone(idOf("A"));
  const fresh = phone(idOf("A"));
  assert.equal(log.drops, 0);
  assert.equal(old.line.isOpen, false);
  assert.ok(fresh.last("view"));
  assert.deepEqual(seats.status(), ["on", "free"]);
});

test("a silent phone is noticed, but not because the game itself froze", () => {
  const { seats, phone, wait, log } = table();
  const a = phone(idOf("A"));
  for (let i = 0; i < 5; i++) {
    a.say(input(i));
    wait(1000);
    seats.beat();
  }
  assert.equal(log.drops, 0);
  // Loading a stage can block the page for seconds, with messages queued.
  wait(4000);
  seats.beat();
  assert.equal(log.drops, 0, "nobody could have been heard");
  a.say(input(6));
  for (let i = 0; i < 4; i++) { wait(1000); seats.beat(); }
  assert.equal(log.drops, 1);
  assert.deepEqual(seats.status(), ["off", "free"]);
  a.say(input(7));
  assert.deepEqual(seats.status(), ["on", "free"], "and back as soon as it speaks");
});

test("late messages are ignored, a locked phone lets go, leaving frees the seat", () => {
  const { seats, phone, log } = table();
  const a = phone(idOf("A"));
  const [pad] = seats.pads();
  a.say(input(5, { b: bits("loop") }));
  a.say(input(4, { b: 0 }));
  assert.equal(readPad(pad).loop, true);
  a.say({ k: "away", n: 6 });
  assert.equal(readPad(pad).loop, false);
  assert.equal(log.drops, 1);
  a.say(input(5, { b: bits("loop") }));
  assert.deepEqual(seats.status(), ["off", "free"], "one sent before locking can't wake it");
  a.say({ k: "bye" });
  assert.deepEqual(seats.status(), ["free", "free"]);
});

test("a connection that never says hello is hung up on, and can't play meanwhile", () => {
  const { seats, phone, wait } = table();
  const lurker = phone("", { hello: false });
  lurker.say(input(0, { b: bits("ok") }));
  lurker.say({ k: "bye" });
  for (let i = 0; i < 6; i++) { wait(1000); seats.beat(); }
  assert.equal(lurker.line.isOpen, false);
  assert.deepEqual(seats.status(), ["free", "free"]);
});

test("removing a phone tells it so", () => {
  const { seats, phone, wait } = table();
  const a = phone(idOf("A"));
  seats.remove(0);
  a.flush();
  assert.equal(a.last("no").why, "removed");
  wait(500);
  assert.equal(a.line.isOpen, false);
  assert.deepEqual(seats.status(), ["free", "free"]);
});

/** The real phone code against the real game code, over a line the test controls. */
function pair() {
  const game = table();
  const buzzes = [];
  let line = null;
  let refuse = null;
  let calls = 0;
  const remote = createRemote({
    id: idOf("A"),
    now: game.now,
    onBuzz: (ms) => buzzes.push(ms),
    connect: async () => {
      calls++;
      if (refuse) throw Object.assign(new Error("no"), { cause: { type: refuse } });
      line = createLoopbackPair();
      game.seats.accept(line.a);
      return line.b;
    },
  });
  const run = async (ms) => {
    for (let i = 0; i < ms; i += 50) {
      game.wait(50);
      remote.tick();
      await new Promise((r) => setImmediate(r));
      line?.flushAll();
      if (game.now() % 1000 === 0) game.seats.beat();
      line?.flushAll();
    }
  };
  return { ...game, remote, buzzes, run, line: () => line, refuse: (type) => { refuse = type; }, calls: () => calls };
}

test("phone and game: connect, play, change screens, buzz", async () => {
  const { remote, seats, view, run, line, buzzes } = pair();
  await remote.start();
  await run(100);
  assert.equal(remote.state.status, "on");
  const [pad] = seats.pads();
  pad.takeDrag(1);
  remote.touch(true);
  remote.move(0.25, 0);
  remote.move(0.25, 0);
  remote.press("curve", true);
  line().flushAll();
  assert.equal(readPad(pad).curve, true);
  assert.ok(Math.abs(pad.takeDrag(10).dx - 0.5) < 1e-6);
  pad.vibrationActuator.playEffect("dual-rumble", { duration: 140 });
  line().flushAll();
  assert.deepEqual(buzzes, [140]);
  // The match starts: the buttons on the phone change under the thumb.
  view.show = "play";
  seats.refresh();
  await run(150);
  assert.equal(remote.state.view.show, "play");
  assert.equal(readPad(pad).curve, false);
  await run(20000);
  assert.deepEqual(seats.status(), ["on", "free"], "an idle phone stays connected");
});

test("phone and game: a dropped line comes back as the same player", async () => {
  const { remote, seats, run, line, log, calls } = pair();
  await remote.start();
  await run(100);
  const [pad] = seats.pads();
  seats.admit(false);
  line().a.close();
  assert.equal(remote.state.status, "lost");
  assert.equal(log.drops, 1);
  await run(1000);
  assert.equal(remote.state.status, "on");
  assert.equal(calls(), 2);
  assert.equal(seats.pads()[0], pad);
  assert.ok(Math.abs(pad.takeDrag(10).dx) < 1e-9, "without the paddle jumping");
});

test("phone and game: hiding the page lets go and pauses, showing it carries on", async () => {
  const { remote, seats, run, line, log } = pair();
  await remote.start();
  await run(100);
  remote.press("loop", true);
  remote.hide(true);
  line().flushAll();
  assert.equal(log.drops, 1);
  assert.equal(readPad(seats.pads()[0]).loop, false);
  remote.press("loop", true);
  line().flushAll();
  assert.deepEqual(seats.status(), ["off", "free"], "a hidden phone says nothing");
  remote.hide(false);
  await run(100);
  assert.deepEqual(seats.status(), ["on", "free"]);
});

test("phone and game: an old code says so at once, a lost game after trying", async () => {
  const old = pair();
  old.refuse("peer-unavailable");
  await old.remote.start();
  assert.deepEqual([old.remote.state.status, old.remote.state.why], ["ended", "expired"]);

  const gone = pair();
  await gone.remote.start();
  await gone.run(100);
  gone.refuse("network");
  gone.line().a.close();
  await gone.run(5000);
  assert.equal(gone.remote.state.status, "lost", "still trying");
  await gone.run(20000);
  assert.equal(gone.remote.state.status, "ended");
  assert.ok(gone.calls() <= 8);
  gone.refuse(null);
  await gone.remote.start();
  await gone.run(100);
  assert.equal(gone.remote.state.status, "on", "and can still be asked to try again");
});

test("phone and game: being refused is final, with no knocking", async () => {
  const { remote, seats, run, calls } = pair();
  seats.admit(false);
  await remote.start();
  await run(10000);
  assert.deepEqual([remote.state.status, remote.state.why], ["ended", "closed"]);
  assert.equal(calls(), 1);
});

test("phone and game: leaving and connecting again starts afresh", async () => {
  const { remote, seats, run } = pair();
  await remote.start();
  await run(20000);
  remote.leave();
  await run(500);
  assert.deepEqual(seats.status(), ["free", "free"]);
  await remote.start();
  await run(200);
  assert.equal(remote.state.status, "on");
  assert.deepEqual(seats.status(), ["on", "free"]);
});
