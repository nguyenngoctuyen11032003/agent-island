import "./design/tokens.css";
import "./venom/overlay.css";
import type { VenomPoint } from "../core/venom-geometry";
import type { VenomScene } from "../core/venom-scene";
import { drawVenom } from "./venom/draw";
import { createVenomLoop } from "./venom/loop";

const canvas = document.getElementById("venom") as HTMLCanvasElement;
const g = canvas.getContext("2d")!;
const gloss = getComputedStyle(document.documentElement).getPropertyValue("--ai-wash").trim();

const room = { x: 0, y: 0, w: 0, h: 0 };
const fit = () => {
  room.w = window.innerWidth;
  room.h = window.innerHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
};
window.addEventListener("resize", fit);
fit();

const loop = createVenomLoop({
  // hẹn giờ thay cho requestAnimationFrame: rAF tự nó đã tốn CPU khi không có GPU (NOTES/venom-measure.md)
  raf: (cb, ms) => window.setTimeout(() => cb(performance.now()), ms),
  cancel: (id) => window.clearTimeout(id),
  now: () => performance.now(),
  rand: Math.random,
  clear: (r) => g.clearRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4),
  paint: (sim, scene) => drawVenom(g, sim, scene.color, gloss),
  size: () => room,
}, { lowEnd: navigator.hardwareConcurrency <= 4 });

window.island.venom.on("scene", (s: VenomScene) => loop.scene(s));
window.island.venom.on("cursor", (p: VenomPoint | null) => loop.cursor(p));
