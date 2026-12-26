import { STAGES } from "./stages.js";

export const labels = ["P1 Phone A", "P2 Phone B"];
export const colors = ["#ff886d", "#80bcff"];

// A stick is an absolute pointer, in the same screen space on both ends
// of the table. Height is loft, never footwork.
export function readPhone({ axes, buttons }, keepup) {
  const held = (i) => buttons[i] > 0.35;
  return {
    active: true, index: -1,
    x: axes[0], y: -axes[1],
    curve: !keepup && held(0),
    loop: !keepup && held(1),
    chop: !keepup && held(2),
    step: keepup ? 0 : Number(held(5)) - Number(held(4)),
    pause: held(9) || (!keepup && held(3)),
    mute: held(8),
  };
}

export function atTable({ mode, phase }, seat) {
  return phase !== "online" && mode !== "online" && (!seat || mode === "versus");
}

// The menu doubles as the host's allowlist. Never call an API method
// named by a client or accept a stage number from the wire.
export function phoneMenu(game, seat, leave) {
  const { phase, mode, api, match, matchWinner, stage, unlocked } = game;
  if (phase === "online" || (mode === "online" && phase !== "menu")) return null;
  const keys = [];
  const add = (label, run) => keys.push({ label, run });
  let text = "PingPong 3D";
  let sub = seat ? "Far paddle · Two players" : "Near paddle · Solo or two players";
  if (phase === "menu") {
    if (!seat) add("Adventure", api.toMap);
    add("Two players", api.startVersus);
    if (!seat) add("Keep-up", api.startKeepUp);
  } else if (seat && mode !== "versus") {
    text = "Waiting for two players";
    sub = "P1 is playing solo";
  } else if (phase === "map") {
    text = "Adventure";
    sub = "Choose a stage";
    STAGES.slice(0, unlocked + 1).forEach((s, i) =>
      add(`${i + 1} · ${s.name}`, () => api.startStage(i))
    );
    add("Main menu", api.toMenu);
  } else if (phase === "paused") {
    text = "Paused";
    add("Resume", api.togglePause);
    add("Main menu", api.toMenu);
  } else if (phase === "gameover") {
    text = `Keep-up · ${game.score} points`;
    add("Play again", api.startKeepUp);
    add("Main menu", api.toMenu);
  } else if (phase === "matchover") {
    text = mode === "versus" ? `P${matchWinner} wins` : matchWinner === 1 ? "Victory" : "Defeat";
    sub = `${match.p1} : ${match.p2}`;
    add("Rematch", api.retryMatch);
    if (mode === "adventure") {
      if (matchWinner === 1 && stage + 1 < STAGES.length) add("Next stage", api.nextStage);
      add("Stage map", api.toMap);
    }
    add("Main menu", api.toMenu);
  }
  add("Disconnect", leave);
  return { text, sub, keys };
}

export function phoneView(game, seat, menu, revision) {
  const playerLabel = labels[seat];
  const playerColor = colors[seat];
  if (game.phase === "playing" && atTable(game, seat)) {
    const keepup = game.mode === "keepup";
    return {
      kind: "gamepad", title: "PingPong 3D", modes: ["gamepad"], playerLabel, playerColor,
      parts: { left: "stick", right: keepup ? "none" : "buttons-4", shoulders: keepup ? "none" : "lr" },
      faceLabels: {
        "face.south": "CURVE", "face.east": "LOOP", "face.west": "CHOP", "face.north": "PAUSE",
      },
      captions: {
        "stick.left": "PADDLE", "shoulder.left": "STEP IN", "shoulder.right": "STEP OUT",
        "menu.select": "MUTE", "menu.start": "PAUSE",
      },
      instruments: { lcd: [playerLabel, "PINGPONG 3D", keepup ? "MOVE X / Y" : "UP LOB / DOWN DRIVE"] },
    };
  }
  const keys = menu.keys.map(({ label }, index) => ({
    id: "key-" + index, label, color: label === "Disconnect" ? "#a3adcf" : playerColor,
    event: "select", payload: { revision, index },
  }));
  return {
    kind: "surface", playerLabel, playerColor,
    surface: {
      v: 1, id: "screen-" + revision, accent: playerColor,
      root: { type: "column", children: [
        { type: "lcd", title: playerLabel, text: menu.text, sub: menu.sub, size: keys.length > 6 ? 105 : 164 },
        { type: "keys", keys, columns: keys.length > 6 ? 4 : 2, shape: "tile" },
      ] },
    },
  };
}
