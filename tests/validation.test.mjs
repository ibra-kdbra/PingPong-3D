/**
 * Engine validation: whole matches on every stage, checked for the things
 * no single rally would show — numbers that blow up, points that never end,
 * and stages nobody could win.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createMatch, makeAI, flyBall, bounceBall, TABLE, BALL_RADIUS, DEPTH, PADDLE_RANGE_X, MAX_SWING, TECH,
} from "../src/game/match.js";
import { STAGES } from "../src/game/stages.js";

const DT = 1 / 120;

function seededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const stageMatch = (stage, seed) =>
  createMatch({ ai: makeAI(stage.ai), winScore: stage.winScore, rng: seededRng(seed), ...stage.physics });

const idle = () => ({
  p1x: 0, p1vx: 0, p1aim: 0, p1spin: 0, p1tech: 0, p1z: DEPTH.HOME,
  p2x: 0, p2vx: 0, p2aim: 0, p2spin: 0, p2tech: 0, p2z: DEPTH.HOME,
});

/** Any number gone bad makes the sum bad. */
const isSane = (b) => Number.isFinite(b.x + b.y + b.z + b.vx + b.vy + b.vz + b.sx + b.ts);

test("wild play on every stage: finite numbers, no tunnelling, and matches that end", () => {
  const events = [];
  STAGES.forEach((stage, index) => {
    for (let seed = 1; seed <= 12; seed++) {
      const match = stageMatch(stage, seed);
      const { ball } = match.state;
      const r = seededRng(seed * 7919 + index);
      const input = idle();
      let steps = 0;
      while (match.state.phase !== "over") {
        if (++steps > 120 * 1200) assert.fail(`${stage.name}: a match ran past 20 minutes`);
        if (r() < 0.03) {
          input.p1vx = (r() * 2 - 1) * MAX_SWING;
          input.p1aim = r() * 2 - 1;
          input.p1spin = r() < 0.4 ? r() * 2 - 1 : 0;
          input.p1tech = Math.floor(r() * 3);
          input.p1z = DEPTH.MIN + r() * (DEPTH.MAX - DEPTH.MIN);
        }
        input.p1x = Math.max(-PADDLE_RANGE_X, Math.min(PADDLE_RANGE_X, ball.x + (r() - 0.5) * 2.4));
        match.step(DT, input);
        match.drainEvents(events);
        // Plain ifs: this runs millions of times, and building a message for
        // an assert that passes is most of the cost.
        if (!isSane(ball)) assert.fail(`${stage.name}: ball at ${JSON.stringify(ball)}`);
        if (
          ball.y < BALL_RADIUS - 0.6 &&
          match.state.phase === "rally" &&
          Math.abs(ball.x) < TABLE.WIDTH / 2 &&
          Math.abs(ball.z) < TABLE.LENGTH / 2
        ) {
          assert.fail(`${stage.name}: the ball went through the table`);
        }
      }
      assert.equal(Math.max(...match.state.scores), stage.winScore);
    }
  });
});

test("every stage can be won by adapting to it", () => {
  // Nobody has to win every match; a steady player who has found the shot
  // the stage asks for has to win some. `aim` is that shot: lob on the Moon
  // and over the raised net, drive flat in the gale.
  const wins = (stage, aim, power) => {
    let won = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const match = stageMatch(stage, seed * 31);
      const { ball } = match.state;
      const r = seededRng(seed * 17);
      const input = { ...idle(), p1aim: aim, p1tech: TECH.DRIVE };
      const events = [];
      let seen = 0;
      let off = 0;
      for (let i = 0; i < 120 * 900 && match.state.phase !== "over"; i++) {
        let target = 0;
        if (match.state.phase === "rally" && ball.vz > 0) {
          if (seen === 0) {
            off = (r() + r() - 1) * 0.9;
            input.p1vx = r() < power ? (r() < 0.5 ? -22 : 22) : 0;
          }
          seen += DT;
          if (seen > 0.2) target = ball.x + ball.vx * Math.max(0, (DEPTH.HOME - ball.z) / ball.vz) + off;
        } else seen = 0;
        const reach = 16 * DT;
        input.p1x += Math.max(-reach, Math.min(reach, target - input.p1x));
        match.step(DT, input);
        match.drainEvents(events);
      }
      if (match.state.winner === 1) won++;
    }
    return won;
  };
  for (const stage of STAGES) {
    const best = Math.max(wins(stage, 0.4, 0), wins(stage, -0.2, 0), wins(stage, -0.6, 0.5));
    assert.ok(best >= 3, `${stage.name}: the best plan won only ${best} of 10`);
  }
});

test("junk input never reaches the ball", () => {
  for (const junk of [NaN, Infinity, -Infinity, undefined]) {
    const match = createMatch({ rng: seededRng(3) });
    const input = idle();
    for (const key of Object.keys(input)) input[key] = junk;
    const events = [];
    let struck = 0;
    for (let i = 0; i < 120 * 30; i++) {
      match.step(DT, input);
      const n = match.drainEvents(events);
      for (let j = 0; j < n; j++) if (events[j].type === "hit" || events[j].type === "point") struck++;
      assert.ok(isSane(match.state.ball), `${junk}: ${JSON.stringify(match.state.ball)}`);
    }
    assert.ok(struck > 0, `${junk}: play went on`);
  }
});

test("the shared flight is the rally's flight, step for step", () => {
  // The online guest and the AI fly the ball with these two functions, so
  // a serve they follow has to land exactly where the rally puts it.
  const match = createMatch({ rng: seededRng(5), wind: 2.5 });
  const input = { ...idle(), p2x: 50 };
  while (match.state.phase !== "rally") match.step(DT, input);
  const copy = { ...match.state.ball };
  const { gravity, wind, restitution } = match.state.config;
  let bounced = 0;
  while (match.state.phase === "rally" && bounced < 1) {
    match.step(DT, input);
    flyBall(copy, DT, gravity, wind);
    if (bounceBall(copy, restitution)) bounced++;
    assert.deepEqual(copy, { ...match.state.ball });
  }
  assert.equal(bounced, 1);
});

test("no arena favours an end: two equal players split the points", () => {
  // Online, two people meet in these arenas from opposite ends, and the wind
  // blows one player's right and the other's left. Both ends are played by
  // the same steady, slightly clumsy player; only the end differs.
  const player = (end, r) => {
    let seen = 0;
    let off = 0;
    let x = 0;
    return (ball, live) => {
      const vz = ball.vz * end;
      let target = 0;
      if (live && vz > 0) {
        if (seen === 0) off = (r() + r() - 1) * 1.8;
        seen += DT;
        if (seen > 0.2) target = ball.x + ball.vx * Math.max(0, (DEPTH.HOME - ball.z * end) / vz) + off;
      } else seen = 0;
      x += Math.max(-16 * DT, Math.min(16 * DT, target - x));
      return x;
    };
  };
  const twists = STAGES.filter((stage, i) => i === 0 || stage.physics);
  for (const stage of twists) {
    const points = [0, 0];
    for (let seed = 1; seed <= 40; seed++) {
      const match = createMatch({ winScore: 7, rng: seededRng(seed * 31), ...stage.physics });
      const ends = [player(1, seededRng(seed * 17 + 1)), player(-1, seededRng(seed * 29 + 5))];
      const input = { ...idle(), p1vx: 0, p2vx: 0 };
      const events = [];
      while (match.state.phase !== "over") {
        const live = match.state.phase === "rally";
        input.p1x = ends[0](match.state.ball, live);
        input.p2x = ends[1](match.state.ball, live);
        match.step(DT, input);
        match.drainEvents(events);
      }
      points[0] += match.state.scores[0];
      points[1] += match.state.scores[1];
    }
    const share = points[0] / (points[0] + points[1]);
    assert.ok(Math.abs(share - 0.5) < 0.1, `${stage.name}: the near end took ${(share * 100).toFixed(0)}% of the points`);
  }
});
