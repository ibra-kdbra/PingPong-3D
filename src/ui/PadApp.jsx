import { useEffect, useRef, useState } from "react";
import { createPeerGuest, UNORDERED } from "../net/transport.js";
import { keyFromHash, makeKey, roomFor } from "../phone/protocol.js";
import { TICK_MS, createRemote } from "../phone/remote.js";
import { MutedIcon, PauseIcon, SoundIcon, StepBackIcon, StepInIcon } from "./icons.jsx";

/**
 * How far the thumb slides, in CSS pixels, to carry the paddle from the
 * middle of its reach to the edge. CSS pixels are close to a physical size
 * on every phone, so this is about a centimetre and a half on all of them.
 * The paddle reaches half as far up as across (keep-up), so the same slide
 * covers twice the range: a diagonal swipe stays diagonal.
 */
const REACH_X = 160;
const REACH_Y = REACH_X / 2;

/**
 * This tab's identity, so a reload or a dropped connection gets the same
 * seat back. Kept for the tab only, and as unguessable as the code itself:
 * it is all it takes to be this player.
 */
const ID_KEY = "pingpong3d.phone";
function phoneId() {
  try {
    const kept = sessionStorage.getItem(ID_KEY);
    if (kept) return kept;
    const id = makeKey();
    sessionStorage.setItem(ID_KEY, id);
    return id;
  } catch {
    return makeKey();
  }
}

const buzz = (ms) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not on this phone */
  }
};

/** Why it's over, and whether trying again could help. */
const ENDINGS = {
  expired: ["That code has expired", "Scan the one on the computer again."],
  closed: ["The game isn't pairing", "On the computer choose “Use your phone as a controller”, then scan the code.", true],
  full: ["Both places are taken", "Disconnect a phone on the computer first.", true],
  removed: ["Disconnected", "The computer let this phone go. Scan the code to come back."],
  left: ["Disconnected", "Thanks for playing.", true],
  version: ["The game was updated", "Reload the page on the computer, then scan the code again."],
  gone: ["Lost the computer", "Check that the game is still open and both are online.", true],
};

/** Held for exactly as long as the finger is down, wherever it slides. */
function Key({ name, label, remote, className = "", children }) {
  const set = (e, on) => {
    e.currentTarget.toggleAttribute("data-held", on);
    remote.press(name, on);
    if (on) buzz(8);
  };
  const release = (e) => {
    if (e.currentTarget.hasAttribute("data-held")) set(e, false);
  };
  return (
    <button
      type="button"
      className={`key ${className}`}
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        set(e, true);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      {children}
    </button>
  );
}

/**
 * The paddle. It works like a laptop's touchpad: what counts is how far the
 * thumb slides, not where it lands, because the player is looking at the
 * other screen and can't see where it lands.
 */
function Surface({ remote, keepup }) {
  const thumb = useRef(null);
  const dot = useRef(null);
  const place = (e) => {
    if (!dot.current) return;
    const box = e.currentTarget.getBoundingClientRect();
    dot.current.style.transform = `translate(${e.clientX - box.left}px, ${e.clientY - box.top}px)`;
  };
  const lift = (e) => {
    if (thumb.current?.id !== e.pointerId) return;
    thumb.current = null;
    e.currentTarget.removeAttribute("data-held");
    remote.touch(false);
  };
  return (
    <div
      className="surface"
      onPointerDown={(e) => {
        if (thumb.current) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        thumb.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.currentTarget.setAttribute("data-held", "");
        place(e);
        remote.touch(true);
      }}
      onPointerMove={(e) => {
        const t = thumb.current;
        if (t?.id !== e.pointerId) return;
        remote.move((e.clientX - t.x) / REACH_X, (t.y - e.clientY) / REACH_Y);
        t.x = e.clientX;
        t.y = e.clientY;
        place(e);
      }}
      onPointerUp={lift}
      onPointerCancel={lift}
      onLostPointerCapture={lift}
    >
      <span className="surface-dot" ref={dot} aria-hidden="true" />
      <p className="surface-hint">
        {keepup ? "Drag to move the paddle" : "Drag to move · swipe fast to smash · slide up to lob"}
      </p>
    </div>
  );
}

function PlayView({ remote, view }) {
  return (
    <main className={view.keepup ? "play play-solo" : "play"}>
      {!view.keepup && (
        <div className="keys">
          <Key name="up" label="Step in toward the net" remote={remote}><StepInIcon /></Key>
          <Key name="down" label="Step back from the table" remote={remote}><StepBackIcon /></Key>
          <Key name="curve" label="Curve: hold and swipe across" remote={remote} className="key-wide">Curve</Key>
          <Key name="loop" label="Loop: hold through the hit" remote={remote}>Loop</Key>
          <Key name="chop" label="Chop: hold through the hit" remote={remote}>Chop</Key>
        </div>
      )}
      <Surface remote={remote} keepup={view.keepup} />
    </main>
  );
}

function MenuView({ remote }) {
  return (
    <main className="menu">
      <p className="hint">Choose on the big screen</p>
      <div className="menu-keys">
        <Key name="up" label="Up" remote={remote}><StepInIcon /></Key>
        <Key name="down" label="Down" remote={remote}><StepBackIcon /></Key>
        <Key name="ok" label="OK" remote={remote} className="key-main">OK</Key>
        <Key name="back" label="Back" remote={remote}>Back</Key>
      </div>
    </main>
  );
}

function Message({ title, children }) {
  return (
    <main className="message">
      <h1>{title}</h1>
      {children}
    </main>
  );
}

/** Keep the screen on while playing: a thumb resting still doesn't count as use. */
function useWakeLock(on) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let lock = null;
    let done = false;
    const take = async () => {
      if (document.hidden) return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (done) lock.release();
      } catch {
        /* low battery, or not allowed: the phone may dim, nothing worse */
      }
    };
    take();
    // The browser drops the lock whenever the page is hidden.
    document.addEventListener("visibilitychange", take);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", take);
      lock?.release().catch(() => {});
    };
  }, [on]);
}

function Controller({ code }) {
  const [state, setState] = useState({ status: "connecting", why: "", view: null });
  const [remote] = useState(() =>
    createRemote({
      id: phoneId(),
      connect: () => createPeerGuest(roomFor(code), { channel: UNORDERED }),
      onChange: (next) => setState({ ...next }),
      onBuzz: buzz,
    })
  );
  const { status, why, view } = state;
  useWakeLock(status === "on");

  useEffect(() => {
    remote.start();
    const timer = setInterval(remote.tick, TICK_MS);
    const onVisibility = () => remote.hide(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      remote.leave();
    };
  }, [remote]);

  if (status === "ended") {
    // Anything not in the list is the connection's own explanation.
    const [title, text, again] = ENDINGS[why] || ["Couldn't connect", why, true];
    return (
      <Message title={title}>
        <p>{text}</p>
        {again && <button className="key key-main" onClick={() => remote.start()}>Connect again</button>}
      </Message>
    );
  }
  if (status !== "on" || !view) {
    return (
      <Message title={status === "lost" ? "Reconnecting…" : "Connecting…"}>
        <p>{status === "lost" ? "The game is paused until you're back." : "Finding the game on your computer."}</p>
      </Message>
    );
  }
  const playing = view.show === "play";
  return (
    <>
      <header>
        <span className="who">{view.who || "PingPong 3D"}</span>
        <Key name="mute" label={view.muted ? "Unmute the game" : "Mute the game"} remote={remote} className="key-small">
          {view.muted ? <MutedIcon /> : <SoundIcon />}
        </Key>
        {playing ? (
          <Key name="pause" label="Pause" remote={remote} className="key-small"><PauseIcon /></Key>
        ) : (
          <button className="key key-small key-text" onClick={() => remote.leave()}>Leave</button>
        )}
      </header>
      {playing ? <PlayView remote={remote} view={view} /> : <MenuView remote={remote} />}
    </>
  );
}

export default function PadApp() {
  const [code, setCode] = useState(() => keyFromHash(location.hash));
  // Scanning a new code into a page that is already open changes only the hash.
  useEffect(() => {
    const onHash = () => setCode(keyFromHash(location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  if (!code) {
    return (
      <Message title="Phone controller">
        <p>Open PingPong 3D on a computer, choose “Use your phone as a controller”, and scan the code it shows.</p>
        <a className="key key-main" href="./">Play on this device</a>
      </Message>
    );
  }
  return <Controller key={code} code={code} />;
}
