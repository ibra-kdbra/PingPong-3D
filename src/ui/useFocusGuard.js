import { useEffect } from "react";
import { useStore } from "../game/store.js";

/**
 * Switching tabs or apps mid-rally pauses instead of handing over the
 * point: a hidden tab draws no frames, so you would come back to a ball
 * already in flight. Online, the host's pause reaches the guest too; a
 * guest can't pause, as with the button.
 */
export function useFocusGuard() {
  useEffect(() => {
    const onHide = () => {
      const { phase, api } = useStore.getState();
      if (document.hidden && phase === "playing") api.togglePause();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);
}
