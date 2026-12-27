import { create } from "zustand";
import { LEVELS, MAX_LEVEL } from "./levels.js";
import { ARENAS, STAGES, arenaById, arenaLabel, starsFor } from "./stages.js";
import { audio } from "./audio.js";
import { net, resetNet, startHeartbeat } from "../net/current.js";
import {
  makeRoomCode,
  createPeerHost,
  createPeerGuest,
  loadTurn,
  saveTurn,
  turnFromUrl,
  loadEndpoint,
  saveEndpoint,
  endpointFromUrl,
  resolveIce,
  probeRelay,
} from "../net/transport.js";
import { createHost, createGuest } from "../net/session.js";
import { createMatch } from "./match.js";
import { getPads, padLabels, padName } from "./gamepad.js";
import { prefersTouch } from "./touchControls.js";

/** How to curve, said for whatever the player is holding. */
function curveHint() {
  const pads = getPads();
  if (pads.length > 0) return `hold ${padLabels(pads[0].id).curve} while you swing to curve`;
  if (prefersTouch()) return "hold Curve while you swipe to curve";
  return "hold click while swinging to curve";
}

const NAME_KEY = "pingpong3d.name";
const loadName = () => {
  try {
    return localStorage.getItem(NAME_KEY) || "";
  } catch {
    return "";
  }
};

const ARENA_KEY = "pingpong3d.arena";
const loadArena = () => {
  try {
    return arenaById(localStorage.getItem(ARENA_KEY)).id;
  } catch {
    return ARENAS[0].id;
  }
};

const BEST_KEY = "pingpong3d.best";
const PROGRESS_KEY = "pingpong3d.adventure";
const STARS_KEY = "pingpong3d.stars";
const MUTED_KEY = "pingpong3d.muted";

const loadStars = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STARS_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

const load = (key, fallback = 0) => {
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) ? v : fallback;
  } catch {
    return fallback;
  }
};

const save = (key, value) => {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* private mode etc. — progress just won't persist */
  }
};

/** Sound off stays off across visits, and the audio starts out agreeing. */
const loadMuted = () => {
  const muted = load(MUTED_KEY) === 1;
  audio.setMuted(muted);
  return muted;
};

/** Minimum impact velocity for a keep-up bounce to count as a hit. */
const MIN_SCORING_VELOCITY = 4;
/** Ignore ground contacts fired within this window of the previous one. */
const DROP_DEBOUNCE_MS = 600;

let bannerSeq = 0;
let lastDropAt = 0;

export const useStore = create((set, get) => {
  const showBanner = (title, sub = "", ms = 1900) => {
    const id = ++bannerSeq;
    set({ banner: { id, title, sub } });
    setTimeout(() => {
      if (get().banner?.id === id) set({ banner: null });
    }, ms);
  };

  const commitBest = () => {
    const state = get();
    if (state.mode !== "keepup") return;
    if (state.score > state.best) {
      save(BEST_KEY, state.score);
      set({ best: state.score });
    }
  };

  return {
    /** 'menu' | 'map' | 'online' | 'playing' | 'paused' | 'gameover' | 'matchover' */
    phase: "menu",
    /** 'keepup' | 'adventure' | 'versus' | 'online' */
    mode: "keepup",

    /** Online play status (the live connection lives in net/current.js). */
    online: {
      role: null,
      status: "idle", // idle | creating | waiting | joining | connected | error | lost
      code: "",
      error: "",
      note: "",
      peerName: "",
      latency: 0,
      rematch: { me: false, them: false },
      name: loadName(),
      /** Where this match is being played (an id from game/stages.js). */
      arena: ARENAS[0].id,
      /** Where the next one will be: the host's choice, on both screens. */
      nextArena: loadArena(),
      /** A TURN relay the player supplied, or null. */
      turn: loadTurn(),
      /** A URL that mints relay credentials on demand, or "". */
      endpoint: loadEndpoint(),
      /** Result of the last relay test: null | {ok, text} */
      relay: null,
      testing: false,
    },

    // --- keep-up mode ---
    score: 0,
    best: load(BEST_KEY),
    lives: 3,
    combo: 0,
    maxCombo: 0,
    totalHits: 0,
    level: 0,
    hitsInLevel: 0,
    ballKey: 0,
    newBest: false,

    // --- match modes (adventure / versus) ---
    stage: 0,
    /**
     * Adventure progress: stages [0, unlocked] are playable; stages below
     * `unlocked` are beaten. Reaches STAGES.length once the final stage
     * is beaten (everything conquered).
     */
    unlocked: Math.min(load(PROGRESS_KEY), STAGES.length),
    match: { p1: 0, p2: 0, server: 1 },
    /** Remounts the match scene (fresh engine) when incremented. */
    matchKey: 0,
    /** 0 = in play; 1/2 = winner once the match ends. */
    matchWinner: 0,
    /** Star ratings per beaten adventure stage index. */
    stars: loadStars(),
    /** Stars earned by the match that just ended. */
    matchStars: 0,
    /** Strikes in the current rally / longest rally this match. */
    rally: 0,
    bestRally: 0,
    /** Opponent's one-liner after a point ({ id, text }). */
    quote: null,

    banner: null,
    muted: loadMuted(),
    /**
     * 'high' | 'low' — degraded automatically by the performance monitor
     * when the frame rate can't keep up (weak GPUs, software rendering).
     */
    quality: "high",

    api: {
      degradeQuality() {
        if (get().quality !== "low") set({ quality: "low" });
      },

      // ---------- navigation ----------
      toMenu() {
        commitBest();
        if (get().mode === "online") resetNet();
        set({ phase: "menu", banner: null });
      },

      toMap() {
        set({ phase: "map", mode: "adventure", banner: null });
      },

      // ---------- keep-up ----------
      startKeepUp() {
        audio.start();
        set((state) => ({
          mode: "keepup",
          phase: "playing",
          score: 0,
          lives: 3,
          combo: 0,
          maxCombo: 0,
          totalHits: 0,
          level: 0,
          hitsInLevel: 0,
          newBest: false,
          banner: null,
          ballKey: state.ballKey + 1,
        }));
        showBanner("Level 1 — " + LEVELS[0].name, "Keep the ball up");
      },

      /** Keep-up paddle contact, called from physics. */
      pong(velocity) {
        const state = get();
        if (state.phase !== "playing" || state.mode !== "keepup") return;
        audio.ping(velocity);
        if (velocity <= MIN_SCORING_VELOCITY) return;

        const combo = state.combo + 1;
        const level = state.level;
        const points = 10 * (level + 1) + Math.min(combo, 20) * (level + 1);
        const hitsInLevel = state.hitsInLevel + 1;
        const leveledUp =
          level < MAX_LEVEL && hitsInLevel >= LEVELS[level].hits;

        set({
          score: state.score + points,
          combo,
          maxCombo: Math.max(state.maxCombo, combo),
          totalHits: state.totalHits + 1,
          level: leveledUp ? level + 1 : level,
          hitsInLevel: leveledUp ? 0 : hitsInLevel,
        });

        if (leveledUp) {
          audio.levelUp();
          const next = LEVELS[level + 1];
          showBanner(
            `Level ${level + 2} — ${next.name}`,
            next.wind > 0 ? "The wind is picking up" : "Faster now"
          );
        }
      },

      /** Keep-up ball lost. */
      drop() {
        const state = get();
        if (state.phase !== "playing" || state.mode !== "keepup") return;
        const now = performance.now();
        if (now - lastDropAt < DROP_DEBOUNCE_MS) return;
        lastDropAt = now;

        const lives = state.lives - 1;
        if (lives <= 0) {
          audio.gameOver();
          const newBest = state.score > 0 && state.score > state.best;
          const best = Math.max(state.best, state.score);
          if (newBest) save(BEST_KEY, best);
          set({ phase: "gameover", lives: 0, combo: 0, best, newBest });
        } else {
          audio.ballLost();
          set((s) => ({ lives, combo: 0, ballKey: s.ballKey + 1 }));
          showBanner(
            lives === 1 ? "Last ball" : "Ball lost",
            `${lives} ${lives === 1 ? "life" : "lives"} left`
          );
        }
      },

      // ---------- matches ----------
      startStage(index) {
        const state = get();
        if (index > state.unlocked) return;
        audio.start();
        set((s) => ({
          mode: "adventure",
          phase: "playing",
          stage: index,
          match: { p1: 0, p2: 0, server: 1 },
          matchWinner: 0,
          matchStars: 0,
          rally: 0,
          bestRally: 0,
          quote: null,
          matchKey: s.matchKey + 1,
          banner: null,
        }));
        const stage = STAGES[index];
        showBanner(
          `${stage.name} — vs ${stage.opponent}`,
          stage.modifier
            ? `${stage.modifier} · first to ${stage.winScore}`
            : index === 0
              ? `First to ${stage.winScore} · ${curveHint()}`
              : `First to ${stage.winScore}`
        );
      },

      startVersus() {
        audio.start();
        set((s) => ({
          mode: "versus",
          phase: "playing",
          match: { p1: 0, p2: 0, server: 1 },
          matchWinner: 0,
          matchStars: 0,
          rally: 0,
          bestRally: 0,
          quote: null,
          matchKey: s.matchKey + 1,
          banner: null,
        }));
        const [one, two] = getPads();
        showBanner(
          "Two players",
          `P1 ${one ? padName(one.id) : "mouse"} · P2 ${two ? padName(two.id) : "keyboard"} — first to 7`
        );
      },

      /** Live rally length, for the HUD counter. */
      rallyTick(hits) {
        set({ rally: hits });
      },

      /** Short in-play callout (net cord, smash…). */
      flash(title, sub = "") {
        showBanner(title, sub, 900);
      },

      /** Mirror a point from the engine into UI state. */
      matchPoint(winner, reason, scores, server) {
        const state = get();
        if (state.phase !== "playing") return;
        const p1Win = winner === 1;
        const meForAudio = state.mode === "online" && state.online.role === "guest" ? 2 : 1;
        audio.point(winner === meForAudio);
        const labels = {
          net: "Into the net",
          out: "Out",
          missed: "Clean winner",
          "double-bounce": "Double bounce",
        };
        const stage = state.mode === "adventure" ? STAGES[state.stage] : null;
        const winScore = stage ? stage.winScore : 7;
        const me = state.mode === "online" && state.online.role === "guest" ? 2 : 1;
        const mine = winner === me;
        const who =
          state.mode === "versus"
            ? p1Win
              ? "Point — Player 1"
              : "Point — Player 2"
            : state.mode === "online"
              ? mine
                ? "Point — You"
                : `Point — ${state.online.peerName || "Them"}`
              : p1Win
                ? "Point — You"
                : `Point — ${stage.opponent}`;
        const [p1, p2] = scores;
        const leaderAtMatchPoint =
          (p1 === winScore - 1 && p2 < winScore - 1) ||
          (p2 === winScore - 1 && p1 < winScore - 1);
        const deuceLike = p1 === winScore - 1 && p2 === winScore - 1;
        let sub = labels[reason] ?? "";
        if (deuceLike) sub = `${sub} · Next point wins`;
        else if (leaderAtMatchPoint) sub = `${sub} · Match point`;
        showBanner(who, sub, 1400);

        // Opponent personality: a one-liner after each point.
        let quote = null;
        if (stage?.lines) {
          const pool = p1Win ? stage.lines.lose : stage.lines.win;
          const text = pool[Math.floor(Math.random() * pool.length)];
          quote = { id: ++bannerSeq, text };
          const id = quote.id;
          setTimeout(() => {
            if (get().quote?.id === id) set({ quote: null });
          }, 2200);
        }
        set({ match: { p1, p2, server }, rally: 0, quote });
      },

      matchOver(winner, bestRally = 0) {
        const state = get();
        if (state.phase !== "playing") return;
        const me = state.mode === "online" && state.online.role === "guest" ? 2 : 1;
        const p1Win = winner === me;
        if (state.mode === "adventure" && p1Win) {
          audio.matchWin();
          const stage = STAGES[state.stage];
          const unlocked = Math.max(state.unlocked, state.stage + 1);
          save(PROGRESS_KEY, unlocked);
          const earned = starsFor(stage, state.match.p1, state.match.p2);
          const stars = { ...state.stars };
          if (earned > (stars[state.stage] || 0)) {
            stars[state.stage] = earned;
            save(STARS_KEY, JSON.stringify(stars));
          }
          set({
            phase: "matchover",
            matchWinner: winner,
            unlocked,
            stars,
            matchStars: earned,
            bestRally,
            quote: null,
          });
        } else {
          if (p1Win) audio.matchWin();
          else audio.gameOver();
          set({ phase: "matchover", matchWinner: winner, bestRally, quote: null });
        }
      },

      retryMatch() {
        const state = get();
        if (state.mode === "adventure") get().api.startStage(state.stage);
        else get().api.startVersus();
      },

      nextStage() {
        const state = get();
        if (state.stage + 1 < STAGES.length)
          get().api.startStage(state.stage + 1);
        else get().api.toMap();
      },

      // ---------- online ----------
      setOnline(patch) {
        set((s) => ({ online: { ...s.online, ...patch } }));
      },

      setPlayerName(name) {
        const clean = String(name).replace(/[^\w .-]/g, "").slice(0, 16);
        try {
          localStorage.setItem(NAME_KEY, clean);
        } catch {
          /* ignore */
        }
        get().api.setOnline({ name: clean });
      },

      openOnline() {
        resetNet();
        // A relay can arrive in the shared link, so both players get it
        // from one URL rather than typing it twice.
        const search = typeof location !== "undefined" ? location.search : "";
        const fromUrl = turnFromUrl(search);
        if (fromUrl) saveTurn(fromUrl);
        const endpointFromLink = endpointFromUrl(search);
        if (endpointFromLink) saveEndpoint(endpointFromLink);
        set((s) => ({
          phase: "online",
          mode: "online",
          online: {
            ...s.online,
            role: null,
            status: "idle",
            code: "",
            error: "",
            note: "",
            turn: loadTurn(),
            endpoint: loadEndpoint(),
            relay: null,
            rematch: { me: false, them: false },
            // As a guest it was showing the host's choice; back to our own.
            nextArena: loadArena(),
          },
        }));
      },

      /** The host picks where to play: before a match, or before a rematch. */
      chooseArena(id) {
        const arena = arenaById(id).id;
        save(ARENA_KEY, arena);
        get().api.setOnline({ nextArena: arena });
        if (net.role === "host") net.session?.announceArena(arena);
      },

      /** Store (or clear) the player's own TURN relay. */
      setTurn(turn) {
        const clean =
          turn && turn.urls
            ? {
                urls: String(turn.urls).trim(),
                username: String(turn.username || "").trim(),
                credential: String(turn.credential || "").trim(),
              }
            : null;
        saveTurn(clean);
        get().api.setOnline({ turn: clean, relay: null });
      },

      /** Store (or clear) a URL that mints relay credentials on demand. */
      setIceEndpoint(url) {
        const clean = String(url || "").trim();
        saveEndpoint(clean);
        get().api.setOnline({ endpoint: clean, relay: null });
      },

      /**
       * Actually ask the browser for a relayed address. This is the only
       * honest check: it runs on the player's own network, through their
       * own firewall, with whatever credentials they have configured — so
       * they learn whether online play will work *before* spending a
       * minute failing to connect to a friend.
       */
      async testRelay() {
        const { api } = get();
        api.setOnline({ testing: true, relay: null });
        try {
          const servers = await resolveIce();
          const result = await probeRelay(servers);
          api.setOnline({
            testing: false,
            relay: result.ok
              ? { ok: true, text: `Relay works — reachable in ${result.ms} ms.` }
              : { ok: false, text: result.reason },
          });
        } catch (e) {
          api.setOnline({ testing: false, relay: { ok: false, text: e?.message || "Test failed." } });
        }
      },

      /** Wire a connected transport into a session and start the match. */
      _beginOnline(role, transport) {
        const { api, online } = get();
        net.role = role;
        net.transport = transport;
        api.setOnline({ role });
        const name = online.name || (role === "host" ? "Host" : "Guest");
        const arena = arenaById(online.nextArena);
        if (role === "host") net.match = createMatch({ winScore: 7, ...arena.physics });
        const session =
          role === "host"
            ? createHost({ transport, match: net.match, arena: arena.id, name })
            : createGuest({ transport, name });
        net.session = session;
        startHeartbeat(session);
        session.on((type, data) => {
          const st = get();
          if (st.mode !== "online") return;
          if (type === "joined") {
            audio.start();
            const here = arenaById(session.state.arena);
            api.setOnline({
              status: "connected",
              peerName: data,
              rematch: { me: false, them: false },
              arena: here.id,
              ...(role === "guest" && { nextArena: here.id }),
            });
            set((s) => ({
              phase: "playing",
              match: { p1: 0, p2: 0, server: 1 },
              matchWinner: 0,
              rally: 0,
              bestRally: 0,
              quote: null,
              banner: null,
              matchKey: s.matchKey + 1,
            }));
            showBanner(`vs ${data}`, `${arenaLabel(here)} · ${role === "host" ? "you serve" : "they serve"} first`, 2600);
            // Changed while they were connecting: it's for the rematch, then.
            const { nextArena } = get().online;
            if (role === "host" && nextArena !== here.id) session.announceArena(nextArena);
          } else if (type === "rematch") {
            api.setOnline({ rematch: { ...data } });
            if (role === "host" && data.me && data.them) api._onlineRestart();
          } else if (type === "arena") {
            api.setOnline({ nextArena: data });
          } else if (type === "restart") {
            api._enterArena(session.state.arena);
            set((s) => ({
              phase: "playing",
              match: { p1: 0, p2: 0, server: 1 },
              matchWinner: 0,
              rally: 0,
              bestRally: 0,
              matchKey: s.matchKey + 1,
            }));
          } else if (type === "pause") {
            set({ phase: data ? "paused" : "playing" });
          } else if (type === "error") {
            api.setOnline({ status: "error", error: data });
            set({ phase: "online" });
          } else if (type === "closed") {
            if (get().phase === "online") return;
            api.setOnline({ status: "lost" });
            set({ phase: "matchover", banner: null });
          }
        });
        if (role === "host") api.setOnline({ status: "waiting" });
      },

      /** A rematch is starting here. Say where, if it isn't where we just were. */
      _enterArena(id) {
        const { api, online } = get();
        if (id !== online.arena) showBanner(arenaById(id).name, arenaById(id).feel, 2600);
        else set({ banner: null });
        api.setOnline({ arena: id, nextArena: id, rematch: { me: false, them: false } });
      },

      _onlineRestart() {
        const { api, online } = get();
        const arena = arenaById(online.nextArena);
        const fresh = createMatch({ winScore: 7, ...arena.physics });
        net.session.restart(fresh, arena.id);
        net.match = fresh;
        api._enterArena(arena.id);
        set((s) => ({
          phase: "playing",
          match: { p1: 0, p2: 0, server: 1 },
          matchWinner: 0,
          rally: 0,
          bestRally: 0,
          matchKey: s.matchKey + 1,
        }));
      },

      async hostRoom() {
        const { api } = get();
        const code = makeRoomCode();
        api.setOnline({ status: "creating", code, error: "", note: "", role: "host" });
        try {
          let live = code;
          const transport = await createPeerHost(code, {
            onWaiting: () => api.setOnline({ status: "waiting", note: "" }),
            onStatus: (note) => api.setOnline({ note }),
            // The broker can refuse a code (a crashed tab leaves an id
            // alive for a while); show the one people can actually join.
            onCode: (next) => {
              live = next;
              api.setOnline({ code: next });
            },
          });
          if (get().phase !== "online" || get().online.code !== live) {
            transport.close("cancelled");
            return;
          }
          api._beginOnline("host", transport);
        } catch (e) {
          api.setOnline({ status: "error", error: e.message || String(e), note: "", role: null });
        }
      },

      async joinRoom(code) {
        const { api } = get();
        const clean = String(code).trim().toUpperCase();
        if (clean.length < 4) {
          api.setOnline({ status: "error", error: "Enter the 6-letter room code." });
          return;
        }
        api.setOnline({ status: "joining", code: clean, error: "", note: "", role: "guest" });
        try {
          const transport = await createPeerGuest(clean, {
            onStatus: (note) => api.setOnline({ note }),
          });
          if (get().phase !== "online") {
            transport.close("cancelled");
            return;
          }
          api._beginOnline("guest", transport);
        } catch (e) {
          api.setOnline({ status: "error", error: e.message || String(e), note: "", role: null });
        }
      },

      /** Re-run whichever attempt just failed. */
      retryOnline() {
        const { online, api } = get();
        if (online.role === "guest" || (!online.role && online.code)) api.joinRoom(online.code);
        else api.hostRoom();
      },

      onlineRematch() {
        net.session?.requestRematch();
      },

      leaveOnline() {
        resetNet();
        set((s) => ({
          phase: "menu",
          online: { ...s.online, role: null, status: "idle", code: "", error: "", rematch: { me: false, them: false } },
          banner: null,
        }));
      },

      // ---------- shared ----------
      togglePause() {
        const { phase, mode, online } = get();
        if (mode === "online" && online.role === "guest") return;
        if (phase === "playing") set({ phase: "paused" });
        else if (phase === "paused") set({ phase: "playing" });
        else return;
        if (mode === "online") net.session?.setPaused(get().phase === "paused");
      },

      toggleMute() {
        const muted = !get().muted;
        audio.setMuted(muted);
        save(MUTED_KEY, muted ? 1 : 0);
        set({ muted });
      },
    },
  };
});

/** Current keep-up level definition. */
export const useLevel = () => useStore((state) => LEVELS[state.level]);
