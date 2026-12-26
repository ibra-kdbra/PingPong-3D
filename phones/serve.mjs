// Standalone only. Vite and the game end of each socket stay on loopback.
// Each offered paddle has its own one-player host and invitation. A second
// scan can't claim the other paddle or see the first phone's roster.
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { isIPv4 } from "node:net";
import { build, preview } from "vite";

const address = process.argv[2] || "127.0.0.1";
if (!isIPv4(address) || !/^(127\.0\.0\.1$|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)) {
  throw new Error("Use the computer's private Wi-Fi IPv4 address or 127.0.0.1.");
}

const sdk = new URL("../../sdk/", import.meta.url);
const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: sdk, encoding: "utf8" });
if (revision.trim() !== "35e3a4132e9a8eced61333e1b179463ba9e55c09") {
  throw new Error("Use Controller+ SDK v0.40.5 (see README).");
}
const license = await readFile(new URL("LICENSE.md", sdk));
const { ControllerHost, serveControllerAssets } = await import(new URL("adapters/node-host.mjs", sdk));
const { WebSocketServer } = createRequire(new URL("package.json", sdk))("ws");

const options = { mode: "phones", build: { outDir: "../phones/dist" } };
await build(options);
const game = await preview({
  ...options,
  preview: {
    host: "127.0.0.1", port: 4173, strictPort: true, cors: false,
    headers: { "X-Frame-Options": "DENY" },
  },
});
const origin = "http://127.0.0.1:4173";
const bridge = new WebSocketServer({
  server: game.httpServer, maxPayload: 16384,
  verifyClient: ({ req }) => req.headers.host === "127.0.0.1:4173" &&
    req.headers.origin === origin && /^\/phones\/[12]$/.test(req.url),
});

async function phonePage(req, res) {
  // The stock controller imports optional usage counts. Don't even create
  // an install ID, and restrict network requests to the local host.
  res.setHeader("Content-Security-Policy", `connect-src 'self' ws://${address}:${req.socket.localPort}`);
  res.setHeader("X-Frame-Options", "DENY");
  const path = req.url.split("?")[0];
  if (path === "/sdk/LICENSE.md") {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end(license);
  }
  if (path === "/sdk/web/telemetry.mjs") {
    res.writeHead(200, { "Content-Type": "text/javascript" });
    return res.end("export function track() {}");
  }
  if (path === "/join" || /^\/sdk\/(web|src|assets|vendor)\//.test(path)) {
    if (await serveControllerAssets(req, res)) return;
  }
  res.writeHead(404).end();
}

bridge.on("connection", (socket, req) => {
  const number = Number(req.url.at(-1));
  const port = 4173 + number;
  const server = createServer(phonePage);
  const host = new ControllerHost({
    server, origin: `http://${address}:${port}`, maxPlayers: 1,
    game: { id: "pingpong-3d", name: "PingPong 3D", controls: {} },
  });
  let player;
  const send = (type, value) => {
    if (socket.bufferedAmount > 65536) socket.terminate();
    else if (socket.readyState === 1) socket.send(JSON.stringify({ type, value }));
  };
  const stop = () => socket.close(1011);
  server.on("error", stop);
  socket.on("error", () => socket.terminate());
  const expiry = setTimeout(stop, host.expires - Date.now());
  socket.on("close", () => {
    clearTimeout(expiry);
    server.close();
    server.closeAllConnections();
    // Finish the SDK's deliberate-leave handshake before terminating
    // residual sockets, so phones don't keep retrying a closed port.
    if (player) host.remove(player);
    setTimeout(() => host.close(), 250);
  });

  host.on("error", stop);
  host.on("join", ({ playerId }) => {
    player = playerId;
    send("paired");
  });
  host.on("input", ({ playerId, input }) => {
    if (playerId === player) send("input", { axes: input.axes, buttons: input.buttons });
  });
  host.on("event", ({ playerId, event, payload }) => {
    if (playerId !== player) return;
    if (event === "controller-leave") send("leave");
    if (event === "select") send("select", payload);
  });
  host.on("leave", () => send("reserved"));
  host.on("removed", stop);
  socket.on("message", (bytes) => {
    try {
      const { type, value } = JSON.parse(bytes);
      if (type === "view") host.setView(player, value);
      if (type === "rumble") host.rumble(player, value);
    } catch {
      stop();
    }
  });
  server.listen(port, address, async () => {
    try {
      send("invite", { svg: await host.qrSVG(), loopback: address === "127.0.0.1" });
    } catch {
      stop();
    }
  });
});
game.printUrls();
