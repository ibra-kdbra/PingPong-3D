/**
 * Phone controllers, wired into the running game: opens the room phones
 * connect to, puts paired phones in the controller list, and tells them
 * what the game is showing. Loaded with the pairing screen, so nobody who
 * plays without a phone downloads it.
 */
import { getPads, phonePads } from "../game/gamepad.js";
import { useStore } from "../game/store.js";
import { createPeerHub } from "../net/transport.js";
import { linkFor, makeKey, roomFor } from "./protocol.js";
import { BEAT_MS, createSeats } from "./seats.js";
import { usePhones } from "./status.js";

/** The one-file build has no second page to send a phone to, so it borrows the site's. */
const padPage = () =>
  typeof __PAD_PAGE__ === "string"
    ? __PAD_PAGE__
    : new URL("pad.html", location.href.split("#")[0]).href.split("?")[0];

/** The open room: { hub, timer, unsubscribe }, or null. */
let room = null;

const seats = createSeats({
  viewFor(pad) {
    const { phase, mode, muted } = useStore.getState();
    // Player numbers only mean something with two players at one screen.
    const player = mode === "versus" ? getPads().indexOf(pad) : -1;
    return {
      show: phase === "playing" ? "play" : "menu",
      keepup: mode === "keepup",
      who: ["P1", "P2"][player] ?? "",
      muted,
    };
  },
  onChange() {
    phonePads.splice(0, phonePads.length, ...seats.pads());
    usePhones.setState({ seats: seats.status() });
    seats.refresh();
    closeIfUnused();
  },
  // Its battery died, or it was put down: don't lose the point over it.
  onDrop() {
    const { phase, api } = useStore.getState();
    if (phase === "playing") api.togglePause();
  },
});

function closeRoom() {
  if (!room) return;
  const { hub, timer, unsubscribe } = room;
  room = null;
  clearInterval(timer);
  unsubscribe();
  hub?.close();
  usePhones.setState({ room: "idle", link: "", note: "" });
}

/** Nobody paired and nobody pairing: stop listening. The next QR code is a new one. */
function closeIfUnused() {
  if (!usePhones.getState().pairing && seats.pads().length === 0) closeRoom();
}

async function openRoom() {
  const mine = {
    hub: null,
    timer: setInterval(() => seats.beat(), BEAT_MS),
    unsubscribe: useStore.subscribe((state, before) => {
      if (state.phase !== before.phase || state.mode !== before.mode || state.muted !== before.muted) {
        seats.refresh();
      }
    }),
  };
  room = mine;
  const key = makeKey();
  usePhones.setState({ room: "opening", link: linkFor(padPage(), key), note: "" });
  const fail = (note) => {
    if (room !== mine) return;
    closeRoom();
    usePhones.setState({ room: "failed", note });
  };
  try {
    const hub = await createPeerHub(roomFor(key), {
      onOpen: () => room === mine && usePhones.setState({ room: "ready", note: "" }),
      onStatus: (note) => room === mine && usePhones.setState({ note }),
      onGuest: (transport) => seats.accept(transport),
      onFail: fail,
    });
    if (room === mine) mine.hub = hub;
    else hub.close();
  } catch (error) {
    fail(error?.message || "Couldn't open a connection for phones.");
  }
}

/** The pairing screen opened: let new phones in. */
export function startPairing() {
  seats.admit(true);
  if (!room) openRoom();
}

/** It closed. Paired phones stay, and may drop and return; new ones may not join. */
export function stopPairing() {
  seats.admit(false);
  usePhones.setState({ pairing: false });
  closeIfUnused();
}

export const unpair = (seat) => seats.remove(seat);
