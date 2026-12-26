<p align="center"><img src="public/images/icon.svg" width="96" alt="PingPong 3D"></p>

# PingPong 3D

A fast, physics-driven 3D table-tennis game built with **React Three Fiber**.
Four ways to play: a twelve-stage **Adventure** against AI opponents,
**online** against a friend, local **two-player** on one screen, and the
original **Keep-up** survival mode.

<p align="center">
  <a href="https://ibra-kdbra.github.io/PingPong-3D/"><img src="https://img.shields.io/badge/play-in%20your%20browser-4cc8ff?logo=github&logoColor=white" alt="Play in your browser"></a>
  <a href="https://github.com/ibra-kdbra/PingPong-3D/actions/workflows/deploy.yml"><img src="https://github.com/ibra-kdbra/PingPong-3D/actions/workflows/deploy.yml/badge.svg" alt="Test and deploy"></a>
  <a href="https://github.com/ibra-kdbra/PingPong-3D/stargazers"><img src="https://img.shields.io/github/stars/ibra-kdbra/PingPong-3D?style=flat&logo=github" alt="Stars"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
</p>

### [▶ Play now](https://ibra-kdbra.github.io/PingPong-3D/)

<a href="https://ibra-kdbra.github.io/PingPong-3D/"><img src=".github/media/arenas.jpg" alt="Six of the twelve adventure arenas: Neon Hall, Moon Base, Foundry, Deep Freeze, The Machine and Glasshouse" width="100%"></a>

## Game modes

### Adventure
Work through twelve opponents of rising skill — from Botan, a cheerful rookie
who telegraphs every shot, to Unit 09, a machine that almost never misses.
Each stage has its own arena theme, win target, and AI personality (paddle
speed, reaction delay, accuracy, aggression, how much spin it plays and how
well it reads yours). From the rooftop on, stages bend the physics:
crosswinds, one-sixth gravity on the Moon Base, a raised net, a glass table
that bounces like a trampoline, a frozen one that barely bounces at all.
Every win is rated one to three stars (a shutout earns three), opponents
talk back after points, and progress is saved locally.

### Online
Create a room, send the six-letter code to a friend, and play a full match
peer-to-peer over WebRTC — no game server. The host runs the authoritative
physics; the guest sees a mirrored view with its own paddle predicted
locally and the ball smoothed between 30 Hz snapshots. Rematch is a
two-way handshake; a dropped connection ends the match cleanly. Design
notes: [NETPLAY.md](NETPLAY.md).

### Two players
Same screen, same table. Player 1 steers with the mouse (height aims the
shot: high lobs, low drives). Player 2 moves with `A`/`D` and aims with
`W`/`S`. With controllers, the first one connected plays for player 1 and
the second for player 2. First to 7.

### Keep-up
The solo survival mode: keep the ball on your paddle through 8 levels of
rising gravity, wind, and shrinking balls. Combo multipliers, 3 lives,
persistent best score.

## If online play won't connect

Online play is peer-to-peer, so the two browsers must find a network path
to each other. Direct works on most home connections; mobile data, work
or campus Wi-Fi and VPNs commonly block it and need a **relay** (TURN).

Open **Relay server** in the online lobby and press **Test relay** before
you invite anyone. It asks your browser for a relayed address using only
TURN, so it tells you in about a second whether online play will work
from where you are sitting — instead of finding out after a failed join.

The game ships with public relays, but they are free, shared and
best-effort. If the test fails, add one of your own in the same panel. Two
ways to give it to the game:

- **Credentials URL** — a URL the game can `GET` that returns ICE servers
  as JSON. Preferred: the credentials are short-lived and nothing
  long-lived is stored. A free metered.ca account gives you one directly
  (`https://YOUR-APP.metered.live/api/v1/turn/credentials?apiKey=…`).
- **A fixed relay** — address, username and password. Use this for
  providers that mint credentials behind an authenticated request rather
  than a plain URL, Cloudflare among them.

Either can travel in the link you send your friend, so only one of you
has to set it up:

```
https://ibra-kdbra.github.io/PingPong-3D/?ice=https://YOUR-PROVIDER/credentials
https://ibra-kdbra.github.io/PingPong-3D/?turn=turn:HOST:3478&turnuser=USER&turnpass=SECRET
```

If you deploy your own copy, set the `ICE_ENDPOINT` repository secret and
every player gets a relay automatically — see [NETPLAY.md](NETPLAY.md).

The lobby footer shows the build date — handy for checking both players
are on the same version after an update.

## Techniques

| Input | Shot |
| --- | --- |
| Mouse height | Lob (high) … drive (low) |
| Fast swing | Smash — shorter, harder flight |
| **Hold left button while swinging sideways** | **Brush**: sidespin, the ball visibly curves past your aim |
| **Right button** | **Loop**: heavy topspin — arcs high, dips late, kicks off the table |
| **Space** | **Chop**: floating backspin that dies on the bounce |

On a phone or tablet, the **Curve**, **Loop** and **Chop** buttons on the
left edge play those strokes. The stroke is decided the instant the paddle
meets the ball, so hold the button through the hit — a tap between shots
does nothing. Curve bends the ball by as much as your steering finger is
swiping across; a swipe with nothing held lands where you aim it,
however fast.

Player 2 on the keyboard: `A`/`D` move, `W`/`S` aim, `R`/`F` step,
`Shift` brush, `E` loop, `Q` chop. Contact quality matters: a ball met at
the edge of your reach is a weaker, wilder shot — for you and for the AI.

### Controllers

Any controller the browser recognises works in every mode, including the
menus. The sticks divide the job the way your body does:

| Controller | Does |
| --- | --- |
| **Left stick** (or D-pad) | Your feet: move sideways; push up to step in, down to step back |
| **Right stick** | Your arm: flick it across to swing (a hard flick smashes); up lobs, down drives |
| **LB / RB** | Curve: hold while swinging |
| **RT** | Loop |
| **LT** | Chop |
| **Start** | Pause / resume |
| **Back** | Mute |
| **D-pad or left stick, A, B** | In menus: move, press, go back |

The paddle stays where the left stick leaves it, the way a mouse does, and
the right stick carries it a little further while you hold it. Mouse and
controller hand over to whichever moved last, without the paddle jumping.
The controller buzzes on your hits, harder on a smash. PlayStation and
Nintendo controllers show their own button names in the game (L1/R1, R2,
L2 and L/R, ZR, ZL). If a controller disconnects mid-point, the game
pauses. In keep-up there's no table to step to, so the left stick moves
the paddle up and down as well.

### Footwork

Step **in** toward the net or **back** from the table with `W`/`S` (or
the arrow keys), or the mouse wheel — the wheel is the one to use in
two-player mode, where the keyboard belongs to player 2. On a phone or
tablet, hold the ▲ ▼ buttons on the left edge with one thumb while you
steer with the other. The camera steps with you. Where you stand is a
real choice, not a view setting:

| | Standing in | Standing back |
| --- | --- | --- |
| Your return arrives | sooner — pressure | later — gives them time |
| Your accuracy | tighter | looser |
| The ball reaches you | early, low off the bounce | late, at the top of the bounce |
| Good against | short balls, before they die | hard drives, backspin that sits up out of reach |

One cost is easy to miss. Your paddle plays any ball that comes within
reach — it can't choose to let one go. A high ball sailing long is out
of reach from where you start, so it lands out and the point is yours.
Stand back and it's in reach, so you play it and give that point away.

Standing where you start plays exactly the game it always did. Later
opponents move their feet too: the flat-footed early ones stay home,
stronger ones step back for a lob or in for a drop shot — but only when
staying put would lose them the ball.

## The match engine

Matches run on a custom, dependency-free table-tennis engine
(`src/game/match.js`) written for speed and testability:

- **Real rules, arcade pacing** — serves alternate every two points; shots
  must clear the net and land on the opponent's half; double bounces,
  nets, and outs are all called with the right point going the right way.
- **Ballistic shot solver** — every stroke solves a real parabolic flight
  to a target point, so net clips and long balls emerge from physics, not
  scripts. Mouse height picks lob vs drive; swing speed adds power (smash)
  and steers placement.
- **Spin** — sidespin curves the flight (Magnus effect). Incidental spin
  from a swing is pre-compensated so the ball lands where aimed; a
  deliberate brush is only partly compensated, so it bends past the aim.
  Topspin dips in flight and kicks low and fast off the table; backspin
  sits up and dies. The AI reads a shot once and commits like a real
  player — stronger opponents anticipate the curve (and use it).
- **Fixed 120 Hz step** — identical physics at any frame rate, and the
  basis for online play.
- **Net cord** — a ball that clips the top of the net loses its pace and
  trickles over, still in play; below the cord it's a fault.
- **Depth** — each player's distance from the net is an input. A return's
  flight time scales with how far it has to travel, and its scatter with
  the square root of that distance, both exactly 1 at the starting
  position. No volleying over the table: a ball above your own half must
  bounce there first. Opponents with footwork fly a copy of the incoming
  ball forward through the same physics and step to the nearest spot
  where it is legally playable — home, whenever home works.
- **Stage physics** — gravity, wind, net height and table bounce are all
  per-match parameters the campaign plays with.
- **Rally pressure** — shot error grows as a rally drags on, so points
  always resolve and long rallies get tense.
- **Zero allocations in the hot path** — the engine mutates one state
  object and reuses event buffers; React renders only on point changes.
- **Unit-tested in Node** — `npm test` simulates thousands of engine steps:
  serve legality, fault attribution, service rotation, match completion,
  long AI-vs-bot matches, Magnus curves, net cords, spin bounces, gravity
  and net-height modifiers, spin-reading AI — all headless with a seeded
  RNG.

## Feel

Ball shadow on the table so you can read where it lands, a spin-twisted
rolling ball, impact rings on every hit and bounce, camera shake on smashes
and points, a live rally counter, match-point calls, and a one-liner from
your opponent after each point.

## Performance

- Adaptive quality: a performance monitor watches the real frame rate and
  permanently degrades cost (shadows, particles, resolution cap) the
  moment a device can't hold the target — no oscillating quality.
- Device pixel ratio capped at 1.75, `high-performance` GPU preference.
- All per-frame game state lives in refs and mutated objects; the React
  tree re-renders only on scores, phases, and banners.

## Controls

| Input | Action |
| --- | --- |
| Mouse / touch | Move paddle · mouse height aims lob/drive (match modes) |
| Left button + swing / right button / `Space` | Brush (curve) / loop / chop |
| `W` `S`, arrow keys, or mouse wheel | Step in / back (wheel only, in two-player) |
| Controller | Left stick move and step · right stick swing and loft · LB/RB curve · RT loop · LT chop — see [Controllers](#controllers) |
| ▲ ▼ buttons (touch screens) | Hold to step in / back |
| Curve / Loop / Chop buttons (touch screens) | Hold through the hit to curve (while swiping across) / loop / chop |
| `A` `D` / `W` `S` / `R` `F` / `Shift` `E` `Q` | Player 2 move / aim / step / brush, loop, chop |
| `P`, `Esc`, or Start | Pause / resume |
| `M` or Back | Mute / unmute |

## Setup

Download [Node.js](https://nodejs.org/en/download/), then:

```bash
npm install     # first time only
npm run dev     # local dev server
npm test        # match-engine unit tests
npm run build   # production build (outputs to docs/)
npm run preview # preview the production build
```

### Optional phone controls on local Wi-Fi

Use Node 24 and Git. After installing the game, keep the Controller+ SDK
in a separate checkout next to this one. Run these commands from the game directory.

```bash
git clone --depth 1 --branch v0.40.5 https://github.com/controller-plus/sdk.git ../sdk
git -C ../sdk rev-parse HEAD  # 35e3a4132e9a8eced61333e1b179463ba9e55c09
npm --prefix ../sdk ci --omit=dev --ignore-scripts --no-fund --no-audit
npm run dev:phones -- 192.168.1.20
```

Replace the example address with this computer's private Wi-Fi IPv4 address.
Omit it for a loopback-only test. Open `http://127.0.0.1:4173/` on the
computer. In the main menu or on pause choose **Phone controls**, then
**Pair** for a free paddle. On the same trusted Wi-Fi, scan the QR with
the phone camera and open it in a browser. Tap **Skip** or use a nickname
and tap **Play**. No account or app is needed.

- **P1 Phone A** takes the near paddle in Adventure, Two players and Keep-up.
  **P2 Phone B** takes the far paddle in Two players. Pair each separately.
  The other player keeps the normal mouse / pad 1 or keyboard / pad 2.
  With only B paired you can switch **P1 keyboard** on for Two players.
- Start from the phone. Move the stick across to swing, up to lob and down
  to drive. Hold Curve, Loop or Chop through the hit. Use Step In / Out
  for depth. In Keep-up the stick moves the paddle in both directions.
- If a phone drops, return to the same tab within five minutes and tap
  **Resume**. **Disconnect** releases that seat. Cancel an unused invitation
  or close the game tab to stop its listener. Online play closes both.

Only **Pair** opens a phone port (4174 for A, 4175 for B). Anyone with the
QR can claim the offered seat. HTTP and WebSocket traffic is unencrypted.
Keep the QR private and never expose these ports to the internet. The SDK's
`adapters/node-host.mjs` serves its web controller and handles input and
reconnection locally. The phone receives its menus, results and hit feedback.
The game receives axes, buttons and menu commands. There is no public relay,
short-code service or analytics request. The local server supplies a no-op
for the controller's telemetry import.

Keep the [SDK license and notices](https://github.com/controller-plus/sdk/blob/35e3a4132e9a8eced61333e1b179463ba9e55c09/LICENSE.md)
with the SDK. Its integration license is also served at `/sdk/LICENSE.md` on
each phone port. Stop the standalone build with Ctrl+C. Normal `npm run dev`,
`build` and `build:single` work without the SDK or phone server.

## Project structure

```
src/
├── game/
│   ├── match.js      # table-tennis engine: physics, spin, rules, AI (pure JS)
│   ├── stages.js     # adventure opponents, physics twists, themes, star rating
│   ├── fx.js         # frame-level effect channel (camera shake)
│   ├── gamepad.js    # controllers: sticks, buttons, players, rumble (pure JS)
│   ├── touchControls.js # on-screen touch buttons' shared state
│   ├── store.js      # zustand state machine for all modes
│   ├── levels.js     # keep-up level definitions
│   ├── collision.js  # cannon collision filter groups (keep-up)
│   └── audio.js      # pooled hit sounds + WebAudio synth cues
├── components/
│   ├── Scene.jsx       # mode routing, environment, adaptive quality
│   ├── MatchScene.jsx  # table, net, paddles, engine loop
│   ├── PadInput.jsx    # reads the controllers once a frame, before play
│   ├── Paddle.jsx      # keep-up glove paddle (cannon kinematic body)
│   ├── Ball.jsx        # keep-up ball: trail, wind, stall detection
│   ├── Arena.jsx       # keep-up bounds + themed floor
│   └── Text.jsx        # 3D score digits on the keep-up paddle
├── net/
│   ├── transport.js  # PeerJS (WebRTC) transport + in-process loopback
│   ├── session.js    # host-authoritative session: inputs, snapshots, events
│   └── current.js    # the live connection (outside React state)
├── ui/
│   ├── HUD.jsx       # mode-aware HUD: scoreboard, lives, combo, banners
│   ├── Screens.jsx   # menu, adventure map, online lobby, pause, endings
│   ├── Logo.jsx      # the mark, inline SVG
│   ├── icons.jsx     # inline SVG icons
│   └── usePad.js     # controller menus, Start / Back, connect notices
└── Experience.jsx    # canvas + UI shell + keyboard and controller shortcuts
tests/
├── match.test.mjs      # rules: serves, faults, rotation, match flow
├── physics.test.mjs    # spin, net cord, bounces, modifiers, AI spin-reading
├── techniques.test.mjs # brush curve, loop, chop, compensation
├── depth.test.mjs      # footwork: depth, reach, the volley rule, AI stepping
├── gamepad.test.mjs    # controllers: deadzones, sticks, stepping, players
└── net.test.mjs        # online: handshake, inputs, snapshots, smoothing, rematch
```

Deploys: every push to `main` (and the preview branch) builds, tests and
publishes to GitHub Pages via `.github/workflows/deploy.yml`.

## Roadmap

- [ ] Online: choose a stage/physics twist for the room; spectators
- [ ] Tournament mode: best-of-3 sets, seeded brackets
- [ ] Replays of match points
- [x] Gamepad support

## License

[MIT](LICENSE) © ibra-kdbra. If you enjoy the game, a ⭐ helps other people find it.
