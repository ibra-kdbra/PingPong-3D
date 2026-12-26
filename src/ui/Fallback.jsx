import { Component } from "react";
import Logo from "./Logo.jsx";

/** Can this browser draw the game at all? Asked once, before trying. */
export function hasWebGL() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    // Give it straight back: browsers only keep a handful alive at once.
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

function Notice({ title, text, action }) {
  return (
    <div className="screen" role="alert">
      <div className="panel">
        <Logo size={44} />
        <h1 className="subtitle">{title}</h1>
        <p className="howto">{text}</p>
        {action}
      </div>
    </div>
  );
}

export function NoWebGL() {
  return (
    <Notice
      title="This browser can't draw the game"
      text="PingPong 3D needs WebGL 2. Turn on hardware acceleration in the browser's settings, or try a current version of Chrome, Edge, Firefox or Safari."
    />
  );
}

/**
 * Anything thrown while drawing — most often a model or texture that didn't
 * download — used to take the whole page down to a blank screen. Say so, and
 * offer the one thing that usually fixes it. Progress is already saved.
 */
export class CrashScreen extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Notice
        title="Something didn't load"
        text="Part of the game couldn't be downloaded or drawn. Check your connection and reload; your progress is safe."
        action={
          <button className="btn btn-primary" onClick={() => location.reload()}>
            Reload
          </button>
        }
      />
    );
  }
}
