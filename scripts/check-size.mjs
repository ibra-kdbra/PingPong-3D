/**
 * Fails when the game outgrows its download budget. Run after a build.
 *
 * "First load" is what the browser must fetch before the menu can appear:
 * the entry script and everything index.html preloads with it. The rest
 * (keep-up physics, online play) arrives when it is needed.
 */
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";

const BUDGET_KB = { "First load": 370, "All scripts": 580 };

const dist = new URL("../docs/", import.meta.url);
const kb = (path) => gzipSync(readFileSync(new URL(path, dist))).length / 1000;
const sum = (paths) => paths.reduce((total, path) => total + kb(path), 0);

const html = readFileSync(new URL("index.html", dist), "utf8");
const first = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
const all = readdirSync(new URL("assets/", dist))
  .filter((name) => name.endsWith(".js"))
  .map((name) => `assets/${name}`);
if (first.length === 0) throw new Error("No scripts found in docs/index.html. Run the build first.");

for (const [what, paths] of [["First load", first], ["All scripts", all]]) {
  const size = sum(paths);
  const over = size > BUDGET_KB[what];
  console.log(`${over ? "OVER" : "ok  "} ${what}: ${size.toFixed(0)} of ${BUDGET_KB[what]} kB gzipped`);
  if (over) process.exitCode = 1;
}
