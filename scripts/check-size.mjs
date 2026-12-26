/**
 * Fails when the game outgrows its download budget. Run after a build.
 *
 * "First load" is what the browser must fetch before the menu can appear:
 * the entry script and everything index.html preloads with it. The rest
 * (keep-up physics, online play) arrives when it is needed.
 *
 * The phone controller is a page of its own, opened by someone who is
 * waiting to play, so it has a budget too: it must never pull in the game.
 */
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";

const BUDGET_KB = { "First load": 370, "Phone page": 120, "All scripts": 580 };

const dist = new URL("../docs/", import.meta.url);
const kb = (path) => gzipSync(readFileSync(new URL(path, dist))).length / 1000;
const sum = (paths) => paths.reduce((total, path) => total + kb(path), 0);

/** The scripts a page asks for before it can show anything. */
const scriptsOf = (page) => {
  const html = readFileSync(new URL(page, dist), "utf8");
  const found = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
  if (found.length === 0) throw new Error(`No scripts found in docs/${page}. Run the build first.`);
  return found;
};
// PeerJS loads on its own when the phone connects; the phone always needs it.
const peer = readdirSync(new URL("assets/", dist)).filter((name) => /^bundler-.*\.js$/.test(name));
const all = readdirSync(new URL("assets/", dist))
  .filter((name) => name.endsWith(".js"))
  .map((name) => `assets/${name}`);

const checks = [
  ["First load", scriptsOf("index.html")],
  ["Phone page", [...scriptsOf("pad.html"), ...peer.map((name) => `assets/${name}`)]],
  ["All scripts", all],
];
for (const [what, paths] of checks) {
  const size = sum(paths);
  const over = size > BUDGET_KB[what];
  console.log(`${over ? "OVER" : "ok  "} ${what}: ${size.toFixed(0)} of ${BUDGET_KB[what]} kB gzipped`);
  if (over) process.exitCode = 1;
}
