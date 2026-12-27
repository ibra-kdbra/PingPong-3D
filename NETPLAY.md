# Online play — design

Goal: two people on different machines play a full match with the same
rules, physics and feel as local play, from a **statically hosted** game
(GitHub Pages) with no game server to run.

## Architecture: host-authoritative over WebRTC

```
  Player A (host)                          Player B (guest)
  ┌──────────────────────┐   inputs 60 Hz   ┌──────────────────────┐
  │ match engine (truth) │◄────────────────│ local input sampling  │
  │ step at fixed 120 Hz │   snapshots 30Hz │ shadow ball integrator│
  │ renders own view     │────────────────►│ renders mirrored view │
  └──────────────────────┘   + events       └──────────────────────┘
            ▲  signalling (once, to exchange SDP)  ▲
            └───────── PeerJS cloud ───────────────┘
```

- **One engine instance** — the host's — is the single source of truth.
  The guest never simulates rules; it only sends inputs and draws what
  the host says happened. No divergence, no reconciliation of rules.
- **Transport**: a WebRTC DataChannel (unreliable-ish, low latency) set
  up via [PeerJS](https://peerjs.com). PeerJS' free public signalling
  server brokers the connection; after that traffic is peer-to-peer.
  A room code *is* the host's peer id. Self-hosting a PeerServer is one
  command if the public one ever becomes unreliable.
- **Why not lockstep?** Deterministic lockstep needs identical floating
  point on both machines and stalls on any lost packet. Host-authority
  tolerates jitter and loss; table tennis has one ball and two paddles,
  so a snapshot is ~20 numbers — bandwidth is a non-issue.

## Protocol (JSON over the DataChannel)

| msg | from | rate | payload |
| --- | --- | --- | --- |
| `hello` | guest | once | `{ name, version }` |
| `welcome` | host | once | `{ name, version, cfg, arena }` — version mismatch aborts; `cfg` is the match physics, `arena` an id from `game/stages.js` |
| `restart` | host | rematch | `{ n, cfg, arena }` — a fresh match, here or somewhere else |
| `arena` | host | on choosing | `{ id }` — where a rematch would be, so the guest knows before agreeing |
| `input` | guest | every frame | `{ seq, x, vx, aim, spin, tech }` (guest's paddle) |
| `snap` | host | 30 Hz | `{ t, ball:[x,y,z,vx,vy,vz,sx,ts], p:[x1,vx1,x2,vx2], phase, srv, sc:[a,b], rally }` |
| `ev` | host | on event | `{ list:[[type,a,b,c]…] }` — hits, bounces, points, net cords, over |
| `ctl` | both | on demand | `{ op:'rematch'|'leave'|'ping'|'pong', t }` |

The guest's paddle is applied on the host from the latest `input`; the
guest also renders its own paddle from local input immediately (client
prediction for the one thing latency would make feel bad).

## Time and smoothing

- The engine steps at a **fixed 120 Hz** with an accumulator on the host
  (also used offline now — same feel everywhere, deterministic tests).
- The guest keeps a **shadow ball**: it integrates gravity/velocity/spin
  locally every frame from the last snapshot, and eases toward each new
  snapshot over ~80 ms. At 30 Hz snapshots a 60–120 ms link gives a
  ball that moves smoothly and lands where the host says.
- Events are authoritative and drive audio, banners and score — never
  inferred from snapshots, so both players hear the same point.

## Perspective

Each player sees the table from *their* end. The guest's scene group is
rotated 180° and its pointer x is mirrored before sending, so "move
right" is right on both screens. HUD labels are "You / Them" on both
sides; scores are shown from each player's own perspective.

## Arenas

The host picks one before opening the room, while waiting, or before a
rematch. Its physics go to the guest as numbers in `cfg`, because the guest
flies its shadow ball by them; the `arena` id only decides the name and the
colours. Both are checked on arrival: an unknown id is the plain table, and
the numbers are kept within limits.

That split is why arenas needed no new protocol version. A guest from before
them still plays the right physics, in the old colours, and a host from
before them sends no id, which reads as the plain table.

Wind blows along the table's own axis, so one player's right is the other's
left. The arrow in the HUD is drawn for whoever is looking at it, and
`validation.test.mjs` plays every arena from both ends to check that neither
has the better of it.

## Lifecycle and failure

- **Create room** → host gets a 6-char code (readable alphabet, no 0/O/1/I),
  shows it, waits. **Join** → guest enters code → `hello`/`welcome` →
  both go to the match; the host serves first.
- **Rematch**: either side sends `rematch`; the host restarts its engine
  when both have agreed (a two-way handshake, like a rematch button that
  lights up when the other side pressed it).
- **Disconnect / close**: a clean DataChannel close ends the match with a
  "connection lost" screen. A peer that simply vanishes — closed laptop,
  killed tab, dead network — never sends one, and WebRTC itself can take
  30 s or more to notice, so both sides also watch for silence: traffic
  runs constantly (snapshots one way, inputs the other, pings every 2 s),
  and five seconds without a single message ends the match. No hanging
  states either way.
- **Heartbeat**: snapshots and inputs are sent from the render loop, which
  is silent while paused, on the result screen and in a hidden tab. Each
  side therefore also runs `session.heartbeat()` on a one-second timer,
  which keeps the pings going and watches for silence. A pause can last as
  long as you like, and someone who leaves during one is still noticed.
- **Pause** is host-only and mirrored to the guest as a phase in `snap`.

## Getting a connection (ICE)

WebRTC only carries data once ICE finds a network path between the two
browsers. Three outcomes, in order of preference:

1. **Direct, same network** — host candidates, always works.
2. **Direct across the internet** — STUN discovers each side's public
   address and they punch through their NATs. Works for most home
   connections.
3. **Relayed** — when NAT is symmetric (common on mobile data and
   corporate Wi-Fi) or UDP is blocked, traffic must go through a TURN
   relay. Without a working relay ICE fails, which PeerJS reports as
   *"Negotiation of connection to … failed"*.

Roughly one connection in five needs case 3. That is not an edge case,
so the relay is treated as part of the product rather than a fallback.

### Where a relay comes from

`src/net/ice.js` assembles the ICE list from four sources, best first:

| Order | Source | Set by |
| --- | --- | --- |
| 1 | The player's own relay | **Relay server** in the lobby, or `?turn=…&turnuser=…&turnpass=…` in the shared link |
| 2 | A credentials endpoint | **Credentials URL** in the lobby, `?ice=…` in the link, or `VITE_ICE_ENDPOINT` |
| 3 | A relay compiled into the build | `VITE_TURN_URLS` / `VITE_TURN_USERNAME` / `VITE_TURN_CREDENTIAL` |
| 4 | Public relays | Built in, best-effort |

A credentials endpoint is the best option for a deployment: it is a URL
that mints short-lived credentials on request, so nothing secret is
baked into the bundle. The game fetches it with a plain `GET` and no
headers, and accepts three response shapes — a bare array (metered.ca),
`{ iceServers: [...] }`, and `{ iceServers: {...} }` for a single server.
If the provider is slow or down the game degrades to the next source
rather than failing to connect.

That plain `GET` is the constraint worth knowing. metered.ca hands you a
URL that satisfies it. Providers that mint credentials behind an
authenticated `POST` — Cloudflare works this way — cannot be used here
directly: either put a small proxy in front that turns the request into
a `GET`, or generate credentials and set them as a fixed relay instead.
Baking a provider API token into the bundle would defeat the point,
since anyone can read it.

### Giving the published game a relay

The Pages workflow passes four optional repository secrets into the
build (`ICE_ENDPOINT`, `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`).
Set `ICE_ENDPOINT` to a credentials URL — a free metered.ca account
gives you one in a couple of minutes — and every player gets a working
relay without configuring anything. Or set `TURN_URLS` / `TURN_USERNAME`
/ `TURN_CREDENTIAL` for a fixed relay. Leave them unset and the game still
builds; it just falls back to the public relays.

### Why the public relays cannot be relied on

They are free, shared and rate-limited, and they come and go: the TURN
hosts PeerJS used to ship (`eu-0.turn.peerjs.com`, `us-0.turn.peerjs.com`)
no longer resolve at all. A hostname that fails to resolve is not merely
useless — the browser waits on it during every gathering pass — so the
list is kept to hosts that answer, with `turns:` on 443 first because TLS
on the HTTPS port is what survives locked-down networks.

### Knowing before you play

**Test relay** in the lobby runs a real ICE gathering pass with
`iceTransportPolicy: "relay"`, so a candidate can only come from TURN.
One arriving proves the relay works end to end, on that player's own
network and firewall. It reports the round-trip time on success, and on
failure distinguishes "the relay rejected these credentials" (a 401
during gathering) from "nothing answered". That turns a 30-second failed
join into a two-second answer.

## Security posture

The host can cheat (it runs the engine). For a casual friend-to-friend
game this is acceptable and stated. Everything the guest receives is
treated as data (no code, no HTML). Room codes are unguessable enough
for a game; no personal data is exchanged beyond a display name.

## Phones as controllers

A phone used as a controller connects over the same PeerJS transport, but
to its own peer on the game's page, separate from any online match. The
code lives in `src/phone/`, and both can run at once.

**A phone is a gamepad.** `phonePad.js` presents a paired phone as an
ordinary `Gamepad` object in the list `getPads()` returns, so menus, the
match, keep-up, two players, online play, rumble and pausing on disconnect
work without knowing phones exist. The one addition is `drag`: how far the
thumb slid since the last frame, which moves the paddle the way a mouse does.

| msg | from | when | payload |
| --- | --- | --- | --- |
| `hello` | phone | once | `{ v, id }` — protocol version, the phone's own secret id |
| `in` | phone | on change, 20 Hz for drags held back by a slow link, 4 Hz when idle | `{ n, x, y, d, b }` — number, total distance slid, thumb down, buttons |
| `away` / `bye` | phone | page hidden / leaving | `{ n }` / – |
| `view` | game | on change, 1 Hz | `{ v, n, show, keepup, who, muted }` — what the phone should display |
| `buzz` | game | on a hit | `{ ms }` |
| `no` | game | refused or removed | `{ why }` |

- **The channel is unordered** here, unlike a match: one lost packet must
  not hold up the thumb positions behind it. So every `in` carries the whole
  state (the *total* distance and every button), and anything overtaken is
  dropped. Losing one costs nothing; the next says it all again.
- **Movement is smoothed over about 30 ms.** Wi-Fi delivers packets in
  clumps, and swing speed decides how hard a shot is, so an even swipe has
  to arrive as an even swing. All of the distance is always delivered.
- **Silence** for 2.5 s puts a phone offline and pauses the game. Its seat is
  kept, so whoever was player 1 comes back as player 1.

**Who can connect.** The key in the QR code is 100 random bits, new for
every room, and sits after the `#`, which browsers never send to a server.
New phones are let in only while the pairing screen is open. A phone that
is already paired can return with the id it introduced itself with. Every
message is checked for shape and range before use, and all a phone can do
is press controller buttons. When the last phone leaves, the room closes.

## Testing

`src/net/session.js` (host/guest logic, serialisation, smoothing) is
pure JS with a pluggable transport and an injectable clock. `createLoopbackPair()` connects a
host and a guest in one process with an optional simulated latency and
loss, so the whole online flow — handshake, inputs, snapshots, events,
rematch, disconnect, heartbeat timeout — runs under `node --test` with
no network.

The real client is covered too: point the game at a local signalling
server with `configureSignalling({ host, port, path, secure })`, run
`peerjs-server`, and drive two browser pages against it. That exercises
the actual PeerJS client, RTCPeerConnection and DataChannel end to end —
create a room, join by code, play a full match, rematch, disconnect —
without touching the public server.

A sixty-second two-session soak is the test that catches what unit tests
cannot: score and phase agreement sampled once a second, ball divergence
between the host's engine and the guest's shadow, latency drift, heap
growth and frame times. It is also how the ordering bug below was
confirmed fixed — the harness hooks `RTCPeerConnection.createDataChannel`
and asserts the channel really is created ordered.

## Two failures worth remembering

**The channel was unordered.** PeerJS creates the data channel as
`{ ordered: !!options.reliable }`, and `reliable` is not passed by
default. Snapshots carry the score and the phase, so a snapshot
overtaking a newer one visibly rewound the game. The channel now asks
for `reliable: true`, *and* every snapshot is numbered so the guest can
drop stale ones — a protocol that only works because the transport is
polite is a protocol waiting to break.

**A closed tab took five seconds to notice.** Nothing sent a goodbye, so
the peer waited out the full heartbeat timeout. Closing the connection
on `pagehide` cut that to about 130 ms, measured.
