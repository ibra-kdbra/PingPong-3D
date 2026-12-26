import { Physics } from "@react-three/cannon";
import { Suspense } from "react";
import { useStore, useLevel } from "../game/store.js";
import Arena from "./Arena.jsx";
import Ball from "./Ball.jsx";
import Paddle from "./Paddle.jsx";

/** Keep-up, and the backdrop behind the menus: the only cannon physics. */
export default function KeepUpWorld() {
  const phase = useStore((state) => state.phase);
  const ballKey = useStore((state) => state.ballKey);
  const level = useLevel();
  const ballActive = phase === "playing" || phase === "paused";

  return (
    <Physics
      isPaused={phase === "paused"}
      iterations={20}
      tolerance={0.0001}
      defaultContactMaterial={{
        contactEquationRelaxation: 1,
        contactEquationStiffness: 1e7,
        friction: 0.9,
        frictionEquationRelaxation: 2,
        frictionEquationStiffness: 1e7,
        restitution: 0.75,
      }}
      gravity={[0, level.gravity, 0]}
      allowSleep={false}
    >
      <Arena />
      {ballActive && <Ball key={`${ballKey}`} />}
      <Suspense fallback={null}>
        <Paddle />
      </Suspense>
    </Physics>
  );
}
