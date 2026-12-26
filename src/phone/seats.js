/**
 * The game's side of phone controllers: who is paired, who is allowed in,
 * and who has gone quiet. It only sees transports (net/transport.js), so
 * it is tested in Node with a loopback pair.
 *
 * There are two seats. A phone that drops keeps its seat, so its player
 * comes back as the same player; only leaving, or being removed, frees it.
 */
import { VERSION, readFromPhone } from "./protocol.js";
import { createPhonePad } from "./phonePad.js";

export const SEATS = 2;
export const BEAT_MS = 1000;
/** A phone speaks four times a second even when nothing is touched. */
const SILENCE_MS = 2500;
/** How long a stranger may stay connected without saying who it is. */
const HELLO_MS = 5000;
/** Time for a refusal to arrive before the line is cut. */
const LAST_WORD_MS = 400;

export function createSeats({
  now = () => performance.now(),
  later = (fn, ms) => setTimeout(fn, ms),
  viewFor,
  onChange = () => {},
  onDrop = () => {},
}) {
  const seats = Array.from({ length: SEATS }, () => null);
  /** Connected, but yet to say hello: transport -> when it arrived. */
  const strangers = new Map();
  let admitting = false;
  let lastBeat = now();

  const send = (seat, message) => {
    if (seat.transport?.isOpen) seat.transport.send(message);
  };
  const sendView = (seat) =>
    send(seat, { k: "view", v: VERSION, n: seat.viewSeq++, ...viewFor(seat.pad) });

  function dismiss(transport, why) {
    strangers.delete(transport);
    if (transport.isOpen) transport.send({ k: "no", why });
    later(() => transport.close(), LAST_WORD_MS);
  }

  function goOffline(seat) {
    if (!seat.online) return;
    seat.online = false;
    seat.pad.rest();
    onChange();
    onDrop();
  }

  function sit(transport, { v, id }) {
    if (v !== VERSION) return dismiss(transport, "version");
    let i = seats.findIndex((s) => s?.id === id);
    const returning = i >= 0;
    if (!returning) {
      if (!admitting) return dismiss(transport, "closed");
      i = seats.indexOf(null);
      // Both taken, but one of them has gone: this may well be the same
      // person on a different phone.
      if (i < 0) i = seats.findIndex((s) => !s.online);
      if (i < 0) return dismiss(transport, "full");
    }
    strangers.delete(transport);
    const old = seats[i];
    const seat = {
      id,
      transport,
      online: true,
      heardAt: now(),
      seq: -1,
      viewSeq: 0,
      pad: returning ? old.pad : createPhonePad(i, {
        now,
        buzz: (ms) => send(seats[i] ?? {}, { k: "buzz", ms: Math.round(ms) }),
      }),
    };
    seat.pad.rest();
    seats[i] = seat;
    if (old && old.transport !== transport) old.transport.close();
    onChange();
    sendView(seat);
  }

  /** A connection from anywhere: not trusted with anything until it says hello. */
  function accept(transport) {
    strangers.set(transport, now());
    transport.onMessage((raw) => {
      const m = readFromPhone(raw);
      if (!m) return;
      if (m.k === "hello") {
        if (strangers.has(transport)) sit(transport, m);
        return;
      }
      const i = seats.findIndex((s) => s?.transport === transport);
      if (i < 0) return;
      const seat = seats[i];
      if (m.k === "bye") {
        seats[i] = null;
        transport.close();
        onChange();
        return;
      }
      // The channel is unordered, so that one lost packet doesn't hold up
      // the ones behind it. Anything overtaken is simply out of date.
      if (m.n <= seat.seq) return;
      seat.seq = m.n;
      seat.heardAt = now();
      if (m.k === "away") return goOffline(seat);
      if (!seat.online) {
        seat.online = true;
        onChange();
      }
      seat.pad.feed(m);
    });
    transport.onClose(() => {
      strangers.delete(transport);
      const seat = seats.find((s) => s?.transport === transport);
      if (seat) goOffline(seat);
    });
  }

  return {
    accept,
    /** New phones may join only while this is on; paired ones may always return. */
    admit(on) { admitting = on; },
    /** Tell every phone what to show. */
    refresh() { for (const s of seats) if (s) sendView(s); },
    /** Once a second: notice silence, and keep the phones sure we are here. */
    beat() {
      const t = now();
      // If this page froze, nobody could have been heard in the meantime.
      const awake = t - lastBeat < BEAT_MS * 2;
      lastBeat = t;
      for (const [transport, since] of strangers) if (t - since > HELLO_MS) transport.close();
      for (const seat of seats) {
        if (!seat) continue;
        if (awake && t - seat.heardAt > SILENCE_MS) goOffline(seat);
        sendView(seat);
      }
    },
    remove(i) {
      const seat = seats[i];
      if (!seat) return;
      seats[i] = null;
      dismiss(seat.transport, "removed");
      onChange();
    },
    pads: () => seats.filter(Boolean).map((s) => s.pad),
    status: () => seats.map((s) => (s ? (s.online ? "on" : "off") : "free")),
  };
}
