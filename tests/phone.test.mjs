import { test } from "node:test";
import assert from "node:assert/strict";
import { atTable, phoneMenu, phoneView, readPhone } from "../src/game/phone.js";

function frame(x, y, ...held) {
  return { axes: [x, y], buttons: Array.from({ length: 16 }, (_, i) => Number(held.includes(i))) };
}

test("both paddles use screen X and upward loft, independent of footwork", () => {
  const one = readPhone(frame(-0.4, -0.7, 0, 1, 4));
  const two = readPhone(frame(0.6, 0.4, 2, 5));
  assert.deepEqual([one.x, one.y, one.step], [-0.4, 0.7, -1]);
  assert.deepEqual([two.x, two.y, two.step], [0.6, -0.4, 1]);
  assert.ok(one.curve && one.loop && !one.chop);
  assert.ok(!two.curve && !two.loop && two.chop);
  const rest = readPhone(frame(0, 0));
  assert.ok(rest.active && !rest.x && !rest.y && !rest.step);
  assert.ok(!rest.curve && !rest.chop && !rest.loop && !rest.pause && !rest.mute);
});

const game = { phase: "playing", mode: "versus", api: {} };
const choices = (state, seat) => phoneMenu(state, seat).keys.map((key) => key.label);

test("Keep-up keeps two axes, pause and mute but drops match buttons and the far seat", () => {
  const state = { ...game, mode: "keepup" };
  const pad = readPhone(frame(0.3, -0.6, 1, 4, 8, 9), true);
  assert.ok(pad.pause && pad.mute && !pad.loop && !pad.step);
  assert.deepEqual([pad.x, pad.y], [0.3, 0.6]);
  assert.equal(phoneView(state, 0).parts.right, "none");
  assert.equal(atTable(state, 1), false);
  assert.deepEqual(choices({ ...state, phase: "gameover" }, 0), ["Play again", "Main menu", "Disconnect"]);
});

test("the far phone can start a local match but cannot replace the CPU or pick a stage", () => {
  const menu = { ...game, phase: "menu" };
  assert.deepEqual(choices(menu, 0), ["Adventure", "Two players", "Keep-up", "Disconnect"]);
  assert.deepEqual(choices(menu, 1), ["Two players", "Disconnect"]);
  let stage;
  const map = { phase: "map", mode: "adventure", unlocked: 0, api: { startStage: (i) => { stage = i; } } };
  assert.deepEqual(choices(map, 1), ["Disconnect"]);
  assert.deepEqual(choices(map, 0), ["1 · Backyard", "Main menu", "Disconnect"]);
  phoneMenu(map, 0).keys[0].run();
  assert.equal(stage, 0);
  assert.equal(atTable(map, 1), false);
});

test("pause and result views retain seat identities and carry the current revision", () => {
  const paused = { ...game, phase: "paused" };
  const one = phoneView(game, 0);
  const two = phoneView(paused, 1, phoneMenu(paused, 1), 7);
  assert.notEqual(one.playerColor, two.playerColor);
  assert.equal(two.playerLabel, phoneView(game, 1).playerLabel);
  assert.deepEqual(two.surface.root.children[1].keys[0].payload, { revision: 7, index: 0 });
  assert.deepEqual(choices(paused, 1), ["Resume", "Main menu", "Disconnect"]);
  const result = { ...game, phase: "matchover", matchWinner: 1, match: { p1: 7, p2: 3 } };
  assert.deepEqual(choices(result, 1), ["Rematch", "Main menu", "Disconnect"]);
  assert.ok(choices({ ...result, mode: "adventure", stage: 0 }, 0).includes("Next stage"));
});

test("no phone actions in the online lobby or in an online match", () => {
  for (const phase of ["online", "playing", "paused", "matchover"]) {
    const state = { ...game, phase, mode: "online" };
    for (const seat of [0, 1]) {
      assert.equal(atTable(state, seat), false);
      assert.equal(phoneMenu(state, seat), null);
    }
  }
});
