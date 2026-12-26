import { useEffect, useState } from "react";
import { useStore } from "../game/store.js";
import { createPadPlayer } from "../game/gamepad.js";
import { atTable, colors, labels, phoneMenu, phoneView, readPhone } from "../game/phone.js";

const game = useStore.getState;

// A socket belongs to one seat for its entire life. Losing the phone
// reserves that seat. Closing the socket destroys its invitation as well.
function pair(seat, show) {
  const socket = new WebSocket(`ws://${location.host}/phones/${seat + 1}`);
  const send = (type, value) => {
    if (socket.readyState === 1) socket.send(JSON.stringify({ type, value }));
  };
  let revision = 0;
  let menu;
  let closed = false;
  let offered = true;
  const phone = {
    label: labels[seat], color: colors[seat], connected: false,
    rumble: (low, high, durationMs) => send("rumble", { low, high, durationMs }),
    close: () => close(false),
  };
  const neutral = () => { phone.pad = { ...createPadPlayer(), active: true }; };
  function setSeat(value) {
    const phones = [...game().phones];
    phones[seat] = value;
    useStore.setState({ phones, keyboardP1: phones[1] && !phones[0] ? game().keyboardP1 : null });
  }
  function pause() {
    if (game().phase === "playing" && atTable(game(), seat)) game().api.togglePause();
  }
  function close(failed) {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    unsubscribe();
    window.removeEventListener("pagehide", phone.close);
    socket.close();
    if (game().phones[seat] === phone) {
      neutral();
      pause();
      setSeat(null);
    }
    if (failed && offered) show({ error: true });
    else if (failed) useStore.setState({ phoneError: phone.label + " lost · pair again" });
  }
  function refresh() {
    neutral();
    if (!phone.connected) return;
    menu = phoneMenu(game(), seat, phone.close);
    if (menu) send("view", phoneView(game(), seat, menu, ++revision));
  }
  const timeout = setTimeout(() => close(true), 8000);
  const unsubscribe = useStore.subscribe((state, before) => {
    if (state.phase === "online" || (state.mode === "online" && state.phase !== "menu")) phone.close();
    else if (state.phase !== before.phase) {
      if (state.phoneSetup) useStore.setState({ phoneSetup: false });
      if (offered) phone.close();
      else refresh();
    }
  });
  window.addEventListener("pagehide", phone.close);
  socket.onclose = () => close(true);
  socket.onmessage = ({ data }) => {
    if (closed) return;
    const { type, value } = JSON.parse(data);
    if (type === "invite") {
      clearTimeout(timeout);
      show(value);
    } else if (type === "paired") {
      phone.connected = true;
      refresh();
      setSeat(phone);
      if (offered) show(null);
      offered = false;
    } else if (type === "reserved") {
      phone.connected = false;
      neutral();
      pause();
      setSeat(phone);
    } else if (type === "leave") {
      phone.close();
    } else if (phone.connected && type === "select" && value?.revision === revision &&
               Number.isInteger(value.index) && (game().phase !== "playing" || !atTable(game(), seat))) {
      menu.keys[value.index]?.run();
    } else if (phone.connected && type === "input" && game().phase === "playing" && atTable(game(), seat)) {
      const pad = readPhone(value, game().mode === "keepup");
      const prev = phone.pad;
      phone.pad = pad;
      if (pad.mute && !prev.mute) game().api.toggleMute();
      if (pad.pause && !prev.pause) pause();
    }
  };
  return phone;
}

export function PhoneButton() {
  const phones = useStore((state) => state.phones);
  const error = useStore((state) => state.phoneError);
  const names = phones.filter(Boolean).map((p) => p.label + (p.connected ? "" : " offline"));
  return (
    <button className="btn btn-mode phone-button" onClick={() => useStore.setState({ phoneSetup: true, phoneError: "" })}>
      <span className="mode-name">Phone controls</span>
      <span className="mode-desc">{error || names.join(" · ") || "Scan to play on Wi-Fi"}</span>
    </button>
  );
}

export function PhoneSetup() {
  const phones = useStore((state) => state.phones);
  const keyboard = useStore((state) => state.keyboardP1);
  const pausedSolo = game().phase === "paused" && game().mode !== "versus";
  const [pending, setPending] = useState(null);
  const [invite, setInvite] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (pending === null) return;
    const attempt = pair(pending, (data) => {
      if (!data) setPending(null);
      setInvite(data);
    });
    return () => { if (game().phones[pending] !== attempt) attempt.close(); };
  }, [pending, retry]);

  function cancel() {
    setPending(null);
    setInvite(null);
  }
  return (
    <div className="screen screen-dim">
      <div className="panel phone-panel">
        <h2 className="subtitle">Phone controls</h2>
        {pending === null ? (
          <>
            <p className="howto">
              Pair starts a Controller+ server on this computer. Use trusted Wi-Fi only.
              HTTP is unencrypted. No public relay or account.
            </p>
            {phones.map((p, i) => (!i || !pausedSolo || p) && (
              <button key={i} className="btn btn-mode" onClick={() => p ? p.close() : setPending(i)}>
                <span style={{ color: colors[i] }}>{labels[i]}</span>
                <strong>{p ? "Disconnect" : "Pair"}</strong>
                <span className="mode-desc" role="status">
                  {p ? p.connected ? "Paired" : "Offline · return to the same tab within 5 min"
                    : i ? "Far · replaces keyboard / pad 2"
                    : keyboard && !pausedSolo ? "Near · replaces P1 keyboard" : "Near · replaces mouse / pad 1"}
                </span>
              </button>
            ))}
            {phones[1] && !phones[0] && !pausedSolo && (
              <button className="btn btn-mode" aria-pressed={!!keyboard}
                onClick={() => useStore.setState({ keyboardP1: keyboard ? null : createPadPlayer() })}>
                P1 keyboard <strong>{keyboard ? "On" : "Off"}</strong>
                <span className="mode-desc">Use A/D and W/S instead of mouse / pad 1</span>
              </button>
            )}
            <button className="btn btn-primary" data-pad-back onClick={() => useStore.setState({ phoneSetup: false })}>
              Done
            </button>
          </>
        ) : (
          <>
            <strong style={{ color: colors[pending] }}>{labels[pending]}</strong>
            {invite?.svg ? (
              <>
                <span role="status">Waiting for scan</span>
                <img alt="Scan to play" width="240" height="240"
                  src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(invite.svg)} />
                <p className="howto">{invite.loopback ? "Loopback only · use a Wi-Fi address for real phones." :
                  "Scan with your phone camera on the same Wi-Fi. Open the link in your browser and tap Play or Skip."}</p>
              </>
            ) : invite?.error ? (
              <>
                <p role="alert">Could not pair. Check the address and port.</p>
                <button className="btn btn-primary" onClick={() => { setInvite(null); setRetry(retry + 1); }}>Retry</button>
              </>
            ) : <p role="status">Connecting to the local server…</p>}
            <button className="btn btn-ghost" onClick={cancel} data-pad-back>Cancel</button>
          </>
        )}
      </div>
    </div>
  );
}
