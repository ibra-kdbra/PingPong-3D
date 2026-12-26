import { useEffect, useMemo, useRef, useState } from "react";
import { encode } from "uqr";
import { startPairing, stopPairing, unpair } from "../phone/host.js";
import { showPairing, usePhones } from "../phone/status.js";
import { BackIcon } from "./icons.jsx";

/** Dark on white whatever the theme: many cameras can't read the reverse. */
function QRCode({ text }) {
  const { size, path } = useMemo(() => {
    const { size, data } = encode(text, { ecc: "M", border: 2 });
    let path = "";
    data.forEach((row, y) => row.forEach((dark, x) => { if (dark) path += `M${x} ${y}h1v1h-1z`; }));
    return { size, path };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code to open on your phone" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#0d1020" />
    </svg>
  );
}

function CopyLink({ link }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      window.prompt("Open this link on your phone:", link);
    }
  };
  return (
    <button className="btn btn-ghost" onClick={copy}>
      {copied ? "Link copied" : "Copy the link instead"}
    </button>
  );
}

const STATUS = { on: "Connected", off: "Not answering — wake it or scan again" };

export default function PhoneScreen() {
  const { room, link, note, seats } = usePhones();
  const paired = seats.filter((s) => s !== "free").length;
  const done = useRef(null);

  useEffect(() => {
    startPairing();
    return stopPairing;
  }, []);

  // A phone just joined: put the selection on Done, so its OK button works
  // straight away without reaching for the mouse.
  useEffect(() => {
    if (paired === 0) return;
    document.body.classList.add("pad-nav");
    done.current?.focus();
  }, [paired]);

  const close = () => showPairing(false);
  const local = /^https?:\/\/(localhost|127\.|\[::1\])/.test(link);

  return (
    <div className="screen screen-dim">
      <div className="panel panel-phone">
        <div className="map-head">
          <button className="icon-btn" onClick={close} aria-label="Back" data-pad-back>
            <BackIcon />
          </button>
          <h2 className="subtitle">Phone controller</h2>
        </div>

        {room === "failed" ? (
          <>
            <p className="error">{note}</p>
            <button className="btn btn-primary" onClick={startPairing}>Try again</button>
          </>
        ) : (
          <>
            {paired < seats.length && (
              <>
                <div className={room === "ready" ? "qr-frame" : "qr-frame qr-wait"}>
                  {room === "ready" ? <QRCode text={link} /> : <span>Opening…</span>}
                </div>
                <p className="howto">
                  {paired === 0
                    ? "Scan with your phone's camera. Nothing to install. A second phone makes it two players."
                    : "Scan with another phone for two players, or carry on with this one."}
                </p>
                {local && (
                  <p className="field-note">
                    This page is open on localhost, which a phone can&apos;t reach. Open it by this
                    computer&apos;s network address instead (<code>npx vite --host</code>).
                  </p>
                )}
              </>
            )}
            {note && <p className="matchover-sub" role="status">{note}</p>}
          </>
        )}

        {paired > 0 && (
          <ul className="phone-list">
            {seats.map((status, i) => status !== "free" && (
              <li key={i}>
                <span className={`phone-dot phone-${status}`} aria-hidden="true" />
                <span className="phone-who">
                  Phone {i + 1}
                  <span className="mode-desc" role="status">{STATUS[status]}</span>
                </span>
                <button className="btn btn-ghost" onClick={() => unpair(i)} aria-label={`Disconnect phone ${i + 1}`}>
                  Disconnect
                </button>
              </li>
            ))}
          </ul>
        )}

        {paired > 0 ? (
          <button className="btn btn-primary" onClick={close} ref={done}>Done</button>
        ) : (
          room === "ready" && <CopyLink link={link} />
        )}
        <p className="howto">
          The code is new each time and only lets phones in while this screen is open.
        </p>
      </div>
    </div>
  );
}
