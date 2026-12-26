import { test } from "node:test";
import assert from "node:assert/strict";
import { createSwing, ease } from "../src/game/timing.js";
import { LEVELS, windPush } from "../src/game/levels.js";

const SCREENS = [30, 60, 75, 120, 144, 240];
const near = (a, b, tolerance, what) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} is not within ${tolerance} of ${b}`);

test("an ease covers the same ground in the same time on every screen", () => {
  const after = (fps, seconds) => {
    let left = 1;
    for (let i = 0; i < fps * seconds; i++) left *= 1 - ease(0.04, 1 / fps);
    return 1 - left;
  };
  for (const fps of SCREENS) near(after(fps, 1), after(60, 1), 1e-9, `${fps} fps`);
  near(ease(0.04, 1 / 60), 0.04, 1e-12, "unchanged at 60 fps");
});

/** Sweep a mouse at `speed`, seen through its report rate and a screen. */
function sweep({ fps, reports, speed, seconds = 1 }) {
  const swing = createSwing();
  const read = [];
  for (let i = 1; i <= fps * seconds; i++) {
    const seen = Math.floor((i / fps) * reports + 1e-9) / reports;
    read.push(swing.push(speed * seen, 1 / fps));
  }
  return read.slice(Math.ceil(fps / 20)); // skip the first reports arriving
}

test("a steady swing is never read as standing still, whatever the screen", () => {
  for (const fps of SCREENS) {
    for (const reports of [125, 1000]) {
      const read = sweep({ fps, reports, speed: 20 });
      const what = `${fps} fps, ${reports} Hz mouse`;
      assert.ok(Math.min(...read) > 13, `${what}: slowest reading ${Math.min(...read)}`);
      assert.ok(Math.max(...read) < 30, `${what}: fastest reading ${Math.max(...read)}`);
      near(read.reduce((a, b) => a + b) / read.length, 20, 1, `${what}: average`);
    }
  }
});

test("at 60 fps a swing is exactly this frame's movement", () => {
  const swing = createSwing();
  swing.push(1, 1 / 60);
  near(swing.push(1.5, 1 / 60), 30, 1e-9, "one frame");
  assert.equal(swing.push(1.5, 1 / 60), 0, "and stopping stops it at once");
});

test("a slow device does not turn a swing into a faster one", () => {
  const swing = createSwing();
  swing.push(1, 1 / 20);
  near(swing.push(2, 1 / 20), 20, 1e-9, "20 fps");
});

test("picking the paddle up again after a pause is not a swing", () => {
  const swing = createSwing();
  swing.push(0, 1 / 60);
  swing.reset(5);
  assert.equal(swing.push(5, 1 / 60), 0);
  assert.equal(swing.push(5, 0), 0, "nor is a frame that took no time");
});

test("wind pushes the keep-up ball equally hard on every screen", () => {
  const { wind } = LEVELS.at(-1);
  const push = (fps) => {
    let total = 0;
    for (let i = 1; i <= fps; i++) total += windPush(wind, i / fps, 1 / fps);
    return total;
  };
  for (const fps of SCREENS) near(push(fps), push(60), push(60) * 0.03, `${fps} fps`);
});

test("wind does not save up while the tab is away", () => {
  assert.equal(windPush(10, 1, 60), windPush(10, 1, 10 / 60));
});
