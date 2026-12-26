import { create } from "zustand";

/**
 * What the screens show about phone controllers. On its own, so the menu
 * can say "1 phone connected" without loading any of what makes it so.
 */
export const usePhones = create(() => ({
  /** The pairing screen is open. */
  pairing: false,
  /** "idle" | "opening" | "ready" | "failed" */
  room: "idle",
  link: "",
  note: "",
  /** Per seat: "free" | "on" | "off" (paired, but not answering). */
  seats: ["free", "free"],
}));

export const showPairing = (pairing) => usePhones.setState({ pairing });
