import { HEARTBEAT_MS } from "./session.js";

/**
 * The live online connection, kept outside React/zustand state (it holds
 * sockets and closures). The store mirrors only serialisable status.
 */
export const net = {
  role: null, // 'host' | 'guest' | null
  transport: null,
  session: null,
  /** The host's authoritative engine (replaced on rematch). */
  match: null,
  code: "",
  /** Timer that keeps the session's heartbeat going between rallies. */
  heartbeat: 0,
};

/**
 * Beat for as long as this session is the live one. A plain timer, not the
 * render loop: it has to keep going while the game is paused, on the result
 * screen, and in a hidden tab, where no frames are drawn at all.
 */
export function startHeartbeat(session) {
  clearInterval(net.heartbeat);
  net.heartbeat = setInterval(() => session.heartbeat(), HEARTBEAT_MS);
}

export function resetNet() {
  clearInterval(net.heartbeat);
  net.heartbeat = 0;
  try { net.session?.leave?.(); } catch { /* ignore */ }
  try { net.transport?.close?.(); } catch { /* ignore */ }
  net.role = null;
  net.transport = null;
  net.session = null;
  net.match = null;
  net.code = "";
}
