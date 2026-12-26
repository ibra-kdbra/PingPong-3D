import { useFrame } from "@react-three/fiber";
import { Sparkles, Stars } from "@react-three/drei";
import { Suspense, lazy, useEffect } from "react";
import { MathUtils } from "three";
import { STAGES, VERSUS_THEME } from "../game/stages.js";
import { useStore, useLevel } from "../game/store.js";
import { fx } from "../game/fx.js";
import { ease } from "../game/timing.js";
import { padPlayers } from "../game/gamepad.js";
import MatchScene from "./MatchScene.jsx";
import PadInput from "./PadInput.jsx";

/**
 * How much of the player's step the camera takes with it. Most of it, so
 * your paddle keeps its size and the table recedes — which is what stepping
 * back looks like — but not all, so the move still reads on screen.
 */
const DEPTH_FOLLOW = 0.85;

/** Subtle mouse parallax around a per-mode camera base, plus impact shake.
 *  `follow` makes it step in and back with the local player. The parallax
 *  follows the controller instead while it has the paddle. */
function CameraRig({ base, look, mirror = false, follow = false }) {
  useFrame((state, delta) => {
    const { camera } = state;
    const pointer = padPlayers[0].active ? padPlayers[0] : state.pointer;
    if (import.meta.env.DEV) window.__camera = camera;
    camera.position.x = MathUtils.lerp(
      camera.position.x,
      base[0] + pointer.x * (mirror ? -1.2 : 1.2),
      ease(0.04, delta)
    );
    camera.position.y = MathUtils.lerp(
      camera.position.y,
      base[1] + pointer.y * 0.7,
      ease(0.04, delta)
    );
    camera.position.z = MathUtils.lerp(
      camera.position.z,
      base[2] + (follow ? fx.depth * DEPTH_FOLLOW : 0),
      ease(0.08, delta)
    );
    camera.lookAt(look[0], look[1], look[2]);
    if (fx.shake > 0.001) {
      const s = fx.shake * 0.25;
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
      fx.shake *= Math.max(0, 1 - delta * 9);
    }
  });
  return null;
}

function Environment({ theme, accentLight }) {
  const high = useStore((state) => state.quality === "high");
  return (
    <>
      <color attach="background" args={[theme.bg]} />
      <fog attach="fog" args={[theme.bg, 25, 90]} />
      {/* three r155+ uses physical light units; decay 0 + ~pi-scaled
          intensities reproduce the pre-upgrade look. */}
      <ambientLight intensity={1.6} />
      <pointLight position={[-10, -10, -10]} intensity={1.6} decay={0} />
      <pointLight
        position={[0, 9, -4]}
        intensity={1.6}
        decay={0}
        color={accentLight}
      />
      <spotLight
        position={[10, 14, 10]}
        angle={0.35}
        penumbra={1}
        intensity={Math.PI}
        decay={0}
        castShadow={high}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0001}
      />
      <Stars
        radius={90}
        depth={40}
        count={high ? 1500 : 600}
        factor={4}
        fade
        speed={0.5}
      />
      {high && (
        <Sparkles
          count={40}
          scale={[26, 12, 14]}
          position={[0, 4, -4]}
          size={2}
          speed={0.3}
          color={accentLight}
        />
      )}
    </>
  );
}

/**
 * Loaded on its own, after the menu: it brings a whole rigid-body physics
 * library that matches don't use, and nobody should wait for that before
 * they can press Play. The menu draws over an empty arena for the moment it
 * takes, as it already did while the paddle model downloaded.
 */
const KeepUpWorld = lazy(() => import("./KeepUpWorld.jsx"));

export default function Scene() {
  const mode = useStore((state) => state.mode);
  const phase = useStore((state) => state.phase);
  const matchKey = useStore((state) => state.matchKey);
  const stageIndex = useStore((state) => state.stage);
  const level = useLevel();
  // Any match reset clears leftover shake.
  useEffect(() => {
    fx.shake = 0;
  }, [matchKey]);

  const inMatch =
    mode !== "keepup" &&
    (phase === "playing" || phase === "paused" || phase === "matchover");
  const guestView = mode === "online" && useStore.getState().online.role === "guest";
  const theme = inMatch
    ? mode === "adventure"
      ? STAGES[stageIndex].theme
      : VERSUS_THEME
    : level;

  return (
    <>
      <PadInput />
      <Environment theme={theme} accentLight={theme.accent} />
      {inMatch ? (
        <>
          <CameraRig base={[0, 7.5, 16.5]} look={[0, 0.5, -2]} mirror={guestView} follow />
          <group rotation={[0, guestView ? Math.PI : 0, 0]}>
            <MatchScene key={matchKey} />
          </group>
        </>
      ) : (
        <>
          <CameraRig base={[0, 5, 12]} look={[0, 2, 0]} />
          <Suspense fallback={null}>
            <KeepUpWorld />
          </Suspense>
        </>
      )}
    </>
  );
}
