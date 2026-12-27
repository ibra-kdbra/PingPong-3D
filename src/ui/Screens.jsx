import { LEVELS } from "../game/levels.js";
import { STAGES, arenaById, arenaLabel } from "../game/stages.js";
import { useStore } from "../game/store.js";
import { Suspense, lazy, useState } from "react";
import { LockIcon, BackIcon, StarIcon } from "./icons.jsx";
import { usePadStatus } from "./usePad.js";
import { isPhone, padName } from "../game/gamepad.js";
import { showPairing, usePhones } from "../phone/status.js";
import ArenaPicker, { ArenaButton } from "./ArenaPicker.jsx";
import Logo from "./Logo.jsx";

const MAX_STARS = STAGES.length * 3;

/** Brings the QR code generator with it, so it loads when it is asked for. */
const PhoneScreen = lazy(() => import("./PhoneScreen.jsx"));

function PhoneButton() {
  const paired = usePhones((state) => state.seats.filter((s) => s !== "free").length);
  return (
    <button className="btn btn-ghost btn-phone" onClick={() => showPairing(true)}>
      {paired === 0 ? "Use your phone as a controller" : paired === 1 ? "1 phone connected" : `${paired} phones connected`}
    </button>
  );
}

function Stars({ count, size = "" }) {
  return (
    <span className={`stars ${size}`} aria-label={`${count} of 3 stars`}>
      {[0, 1, 2].map((i) => (
        <span key={i} className={i < count ? "star on" : "star"}>
          <StarIcon />
        </span>
      ))}
    </span>
  );
}

/** "Phone vs keyboard": what each side would be playing with. */
function versusLine(pads) {
  const line = `${pads[0] ? padName(pads[0]) : "mouse"} vs ${pads[1] ? padName(pads[1]) : "keyboard"}`;
  return line[0].toUpperCase() + line.slice(1);
}

function MenuScreen() {
  const best = useStore((state) => state.best);
  const unlocked = useStore((state) => state.unlocked);
  const stars = useStore((state) => state.stars);
  const { startKeepUp, toMap, startVersus, openOnline } = useStore((state) => state.api);
  const pads = usePadStatus((state) => state.ids);
  const beatenAll = unlocked >= STAGES.length;
  const totalStars = Object.values(stars).reduce((a, b) => a + b, 0);
  return (
    <div className="screen">
      <div className="panel panel-menu">
        <h1 className="title">
          <Logo size={44} />
          PingPong <span className="title-3d">3D</span>
        </h1>
        <p className="tagline">Table tennis with real physics</p>

        <div className="mode-list">
          <button className="btn btn-primary" onClick={toMap}>
            <span className="mode-name">Adventure</span>
            <span className="mode-desc">
              {beatenAll
                ? `Complete · ${totalStars}/${MAX_STARS} stars`
                : totalStars > 0
                  ? `Stage ${Math.min(unlocked, STAGES.length - 1) + 1} of ${STAGES.length} · ${totalStars}/${MAX_STARS} stars`
                  : `${STAGES.length} opponents, ${STAGES.length} arenas`}
            </span>
          </button>
          <button className="btn btn-mode" onClick={openOnline}>
            <span className="mode-name">Play online</span>
            <span className="mode-desc">A friend, a room code</span>
          </button>
          <button className="btn btn-mode" onClick={startVersus}>
            <span className="mode-name">Two players</span>
            <span className="mode-desc">
              {versusLine(pads)}
            </span>
          </button>
          <button className="btn btn-mode" onClick={startKeepUp}>
            <span className="mode-name">Keep-up</span>
            <span className="mode-desc">
              {best > 0 ? `Solo survival · best ${best}` : "Solo survival"}
            </span>
          </button>
        </div>

        <PhoneButton />

        {isPhone(pads[0]) ? (
          <p className="howto">
            Drag on your phone to move, swipe fast to smash. Hold Curve, Loop
            or Chop through the hit.
          </p>
        ) : pads.length > 0 ? (
          <p className="howto">
            Left stick moves, right stick swings: flick it across to smash,
            push it up to lob.
          </p>
        ) : (
          <p className="howto">
            Move with the mouse. Swing fast to smash, hold click while swinging
            to curve.
          </p>
        )}
      </div>
    </div>
  );
}

function MapScreen() {
  const unlocked = useStore((state) => state.unlocked);
  const stars = useStore((state) => state.stars);
  const { startStage, toMenu } = useStore((state) => state.api);
  return (
    <div className="screen">
      <div className="panel panel-map">
        <div className="map-head">
          <button className="icon-btn" onClick={toMenu} aria-label="Back to menu" data-pad-back>
            <BackIcon />
          </button>
          <h2 className="subtitle">Adventure</h2>
        </div>
        <ol className="stage-list">
          {STAGES.map((stage, i) => {
            const locked = i > unlocked;
            const beaten = i < unlocked;
            return (
              <li key={stage.name}>
                <button
                  className={locked ? "stage locked" : "stage"}
                  disabled={locked}
                  onClick={() => startStage(i)}
                  data-pad-default={i === Math.min(unlocked, STAGES.length - 1) || undefined}
                  style={locked ? undefined : { "--stage-accent": stage.theme.accent }}
                >
                  <span className="stage-num">{i + 1}</span>
                  <span className="stage-info">
                    <span className="stage-name">
                      {stage.name} · vs {stage.opponent}
                      {stage.modifier && !locked && (
                        <span className="tag">{stage.modifier}</span>
                      )}
                    </span>
                    <span className="stage-tag">
                      {locked ? "Beat the previous stage to unlock" : stage.tagline}
                    </span>
                  </span>
                  <span className="stage-status">
                    {locked ? (
                      <LockIcon />
                    ) : beaten ? (
                      <Stars count={stars[i] || 0} />
                    ) : (
                      `to ${stage.winScore}`
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}


function RelaySettings() {
  const { turn, endpoint, relay, testing } = useStore((state) => state.online);
  const { setTurn, setIceEndpoint, testRelay } = useStore((state) => state.api);
  const [urls, setUrls] = useState(turn?.urls || "");
  const [username, setUsername] = useState(turn?.username || "");
  const [credential, setCredential] = useState(turn?.credential || "");
  const [api, setApi] = useState(endpoint || "");
  const [saved, setSaved] = useState(false);

  const apply = (e) => {
    e.preventDefault();
    setTurn(urls.trim() ? { urls, username, credential } : null);
    setIceEndpoint(api);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const configured = Boolean(turn || endpoint);

  return (
    <details className="advanced">
      <summary>
        Relay server
        {configured && <span className="tag">in use</span>}
      </summary>
      <p className="field-note">
        Most connections go straight between the two of you. When a network
        forbids that — mobile data, office or campus Wi-Fi, a VPN — a relay
        has to forward the traffic instead. Test yours before you invite
        anyone.
      </p>

      <button className="btn btn-mode" onClick={testRelay} disabled={testing}>
        {testing ? "Testing…" : "Test relay"}
      </button>
      {relay && (
        <p className={relay.ok ? "relay-ok" : "error"} aria-live="polite">
          {relay.text}
        </p>
      )}

      <form className="relay-form" onSubmit={apply}>
        <span className="field-label">Credentials URL</span>
        <input
          className="input"
          placeholder="https://…/turn/credentials?apiKey=…"
          value={api}
          onChange={(e) => setApi(e.target.value)}
        />
        <span className="field-label">…or a fixed relay</span>
        <input
          className="input"
          placeholder="turn:relay.example.com:3478"
          value={urls}
          onChange={(e) => setUrls(e.target.value)}
        />
        <div className="join">
          <input
            className="input"
            placeholder="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <input
            className="input"
            placeholder="password"
            value={credential}
            onChange={(e) => setCredential(e.target.value)}
          />
        </div>
        <button className="btn btn-mode" type="submit">
          {saved ? "Saved" : "Save"}
        </button>
      </form>
      <p className="field-note">
        A free metered.ca account gives you a credentials URL in a couple of
        minutes. Providers that hand out credentials behind a login, like
        Cloudflare, go in the fixed-relay fields instead. Share a link with{" "}
        <code>?ice=…</code> (or <code>?turn=…&amp;turnuser=…&amp;turnpass=…</code>)
        and your friend gets the same relay without typing anything.
      </p>
    </details>
  );
}

function OnlineScreen() {
  const online = useStore((state) => state.online);
  const { hostRoom, joinRoom, leaveOnline, setPlayerName, retryOnline } = useStore(
    (state) => state.api
  );
  const [code, setCode] = useState("");
  const [picker, setPicker] = useState("unopened"); // then "open" or "closed"
  const busy = online.status === "creating" || online.status === "joining" || online.status === "waiting";

  if (picker === "open") {
    return (
      <div className="screen">
        <ArenaPicker onClose={() => setPicker("closed")} />
      </div>
    );
  }
  const arenaButton = (
    <ArenaButton
      label="Arena for your room"
      onClick={() => setPicker("open")}
      autoFocus={picker === "closed"}
    />
  );

  return (
    <div className="screen">
      <div className="panel panel-online">
        <div className="map-head">
          <button className="icon-btn" onClick={leaveOnline} aria-label="Back to menu" data-pad-back>
            <BackIcon />
          </button>
          <h2 className="subtitle">Play online</h2>
        </div>

        <label className="field">
          <span className="field-label">Your name</span>
          <input
            className="input"
            maxLength={16}
            value={online.name}
            placeholder="Player"
            onChange={(e) => setPlayerName(e.target.value)}
            disabled={busy}
          />
        </label>

        {online.status === "waiting" || online.status === "creating" ? (
          <div className="room">
            <span className="field-label">Room code — send it to your friend</span>
            <div className="room-code" aria-live="polite">{online.code || "······"}</div>
            <p className="matchover-sub">
              {online.note ||
                (online.status === "creating"
                  ? "Opening the room…"
                  : "Waiting for them to join…")}
            </p>
            {arenaButton}
            <button className="btn btn-ghost" onClick={leaveOnline}>Cancel</button>
          </div>
        ) : (
          <>
            {!busy && arenaButton}
            <button className="btn btn-primary" onClick={hostRoom} disabled={busy}>
              Create a room
            </button>
            <div className="divider">or join one</div>
            <form
              className="join"
              onSubmit={(e) => {
                e.preventDefault();
                joinRoom(code);
              }}
            >
              <input
                className="input input-code"
                maxLength={6}
                value={code}
                placeholder="ROOM CODE"
                autoCapitalize="characters"
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                disabled={busy}
              />
              <button className="btn btn-mode" type="submit" disabled={busy || code.length < 4}>
                {online.status === "joining" ? "Connecting…" : "Join"}
              </button>
            </form>
          </>
        )}

        {online.status === "joining" && online.note && (
          <p className="matchover-sub">{online.note}</p>
        )}
        {online.status === "error" && (
          <>
            <p className="error">{online.error}</p>
            <button className="btn btn-mode" onClick={retryOnline}>
              Try again
            </button>
          </>
        )}
        <RelaySettings />
        <p className="howto howto-quiet">
          Peer-to-peer over WebRTC · first to 7 · the host picks the arena and serves first
          <br />
          <span className="build">
            build {typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : "dev"}
          </span>
        </p>
      </div>
    </div>
  );
}

function PauseScreen() {
  const { togglePause, toMenu } = useStore((state) => state.api);
  const missing = usePhones((state) => state.seats.indexOf("off"));
  return (
    <div className="screen screen-dim">
      <div className="panel">
        <h2 className="subtitle">Paused</h2>
        {missing >= 0 && (
          <p className="matchover-sub" role="status">
            Phone {missing + 1} stopped answering. Wake it to carry on.
          </p>
        )}
        <button className="btn btn-primary" onClick={togglePause} data-pad-back>
          Resume
        </button>
        <PhoneButton />
        <button className="btn btn-ghost" onClick={toMenu}>
          Quit to menu
        </button>
      </div>
    </div>
  );
}

function KeepUpGameOver() {
  const score = useStore((state) => state.score);
  const best = useStore((state) => state.best);
  const newBest = useStore((state) => state.newBest);
  const maxCombo = useStore((state) => state.maxCombo);
  const totalHits = useStore((state) => state.totalHits);
  const level = useStore((state) => state.level);
  const { startKeepUp, toMenu } = useStore((state) => state.api);
  return (
    <div className="screen screen-dim">
      <div className="panel">
        <h2 className="subtitle">Game over</h2>
        {newBest && <div className="new-best">New best</div>}
        <div className="final-score">{score}</div>
        <dl className="stats">
          <div><dt>Best</dt><dd>{best}</dd></div>
          <div><dt>Level</dt><dd>{level + 1} · {LEVELS[level].name}</dd></div>
          <div><dt>Max combo</dt><dd>×{maxCombo}</dd></div>
          <div><dt>Hits</dt><dd>{totalHits}</dd></div>
        </dl>
        <button className="btn btn-primary" onClick={startKeepUp}>
          Play again
        </button>
        <button className="btn btn-ghost" onClick={toMenu} data-pad-back>
          Menu
        </button>
      </div>
    </div>
  );
}

function OnlineOverScreen() {
  const online = useStore((state) => state.online);
  const match = useStore((state) => state.match);
  const winner = useStore((state) => state.matchWinner);
  const bestRally = useStore((state) => state.bestRally);
  const { onlineRematch, leaveOnline } = useStore((state) => state.api);
  const [picker, setPicker] = useState("unopened"); // then "open" or "closed"
  const next = arenaById(online.nextArena);
  const me = online.role === "guest" ? 2 : 1;
  const mine = me === 1 ? match.p1 : match.p2;
  const theirs = me === 1 ? match.p2 : match.p1;
  const lost = online.status === "lost";
  const won = winner === me;
  const them = online.peerName || "Your friend";
  if (picker === "open" && !lost) {
    return (
      <div className="screen screen-dim">
        <ArenaPicker onClose={() => setPicker("closed")} />
      </div>
    );
  }
  return (
    <div className="screen screen-dim">
      <div className="panel">
        <h2 className="subtitle">{lost ? "Connection lost" : won ? "Victory" : "Defeat"}</h2>
        <p className="matchover-sub">
          {lost ? `${them} disconnected.` : won ? `${them} is beaten.` : `${them} takes it.`}
        </p>
        <div className="final-score">
          {mine}
          <span className="final-sep">:</span>
          {theirs}
        </div>
        {bestRally >= 6 && <p className="matchover-sub">Longest rally: {bestRally} shots</p>}
        {!lost && (
          <button
            className={online.rematch.me ? "btn btn-mode" : "btn btn-primary"}
            onClick={onlineRematch}
            disabled={online.rematch.me}
          >
            {online.rematch.me
              ? "Waiting for " + them + "…"
              : online.rematch.them
                ? `${them} wants a rematch — go`
                : "Rematch"}
          </button>
        )}
        {!lost && me === 1 && (
          <ArenaButton
            label="Arena for the rematch"
            onClick={() => setPicker("open")}
            autoFocus={picker === "closed"}
          />
        )}
        {!lost && me === 2 && next.id !== online.arena && (
          <p className="matchover-sub" role="status">
            {them} moved the rematch to {arenaLabel(next)}.
          </p>
        )}
        <button className="btn btn-ghost" onClick={leaveOnline} data-pad-back>
          Leave
        </button>
      </div>
    </div>
  );
}

function MatchOverScreen() {
  const mode = useStore((state) => state.mode);
  if (mode === "online") return <OnlineOverScreen />;
  return <LocalOverScreen />;
}

function LocalOverScreen() {
  const mode = useStore((state) => state.mode);
  const stageIndex = useStore((state) => state.stage);
  const match = useStore((state) => state.match);
  const winner = useStore((state) => state.matchWinner);
  const matchStars = useStore((state) => state.matchStars);
  const bestRally = useStore((state) => state.bestRally);
  const { retryMatch, nextStage, toMap, toMenu } = useStore(
    (state) => state.api
  );
  const won = winner === 1;
  const stage = mode === "adventure" ? STAGES[stageIndex] : null;
  const lastStage = stage && stageIndex === STAGES.length - 1;

  return (
    <div className="screen screen-dim">
      <div className="panel">
        <h2 className="subtitle">
          {mode === "versus"
            ? `Player ${winner} wins`
            : won
              ? lastStage
                ? "Champion"
                : "Victory"
              : "Defeat"}
        </h2>
        {stage && (
          <p className="matchover-sub">
            {won
              ? lastStage
                ? "You beat the Machine. The table is yours."
                : `${stage.opponent} is beaten.`
              : `${stage.opponent} takes it.`}
          </p>
        )}
        <div className="final-score">
          {match.p1}
          <span className="final-sep">:</span>
          {match.p2}
        </div>
        {stage && won && <Stars count={matchStars} size="stars-lg" />}
        {stage && won && matchStars < 3 && (
          <p className="matchover-hint">
            {matchStars === 1
              ? `Hold ${stage.opponent} under ${Math.ceil(stage.winScore / 2)} for two stars`
              : "A shutout earns three stars"}
          </p>
        )}
        {bestRally >= 6 && (
          <p className="matchover-sub">Longest rally: {bestRally} shots</p>
        )}
        {mode === "adventure" && won && !lastStage && (
          <button className="btn btn-primary" onClick={nextStage}>
            Next stage
          </button>
        )}
        {mode === "adventure" && !won && (
          <button className="btn btn-primary" onClick={retryMatch}>
            Rematch
          </button>
        )}
        {mode === "adventure" && won && matchStars < 3 && (
          <button className="btn btn-ghost" onClick={retryMatch}>
            Replay for stars
          </button>
        )}
        {mode === "versus" && (
          <button className="btn btn-primary" onClick={retryMatch}>
            Rematch
          </button>
        )}
        {mode === "adventure" ? (
          <button className="btn btn-ghost" onClick={toMap} data-pad-back>
            Stage map
          </button>
        ) : (
          <button className="btn btn-ghost" onClick={toMenu} data-pad-back>
            Menu
          </button>
        )}
      </div>
    </div>
  );
}

export default function Screens() {
  const phase = useStore((state) => state.phase);
  const pairing = usePhones((state) => state.pairing);
  if (pairing && (phase === "menu" || phase === "paused")) {
    return (
      <Suspense fallback={null}>
        <PhoneScreen />
      </Suspense>
    );
  }
  if (phase === "menu") return <MenuScreen />;
  if (phase === "map") return <MapScreen />;
  if (phase === "online") return <OnlineScreen />;
  if (phase === "paused") return <PauseScreen />;
  if (phase === "gameover") return <KeepUpGameOver />;
  if (phase === "matchover") return <MatchOverScreen />;
  return null;
}
