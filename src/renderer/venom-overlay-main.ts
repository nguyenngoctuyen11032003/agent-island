import "./design/tokens.css";
import "./venom/overlay.css";
import type { VenomPoint } from "../core/venom-geometry";
import { VENOM, type VenomScene } from "../core/venom-scene";
import { drawVenom } from "./venom/draw";
import { createVenomLoop } from "./venom/loop";

const canvas = document.getElementById("venom") as HTMLCanvasElement;
const g = canvas.getContext("2d")!;
const gloss = getComputedStyle(document.documentElement).getPropertyValue("--ai-wash").trim();

const fit = () => {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
};
window.addEventListener("resize", fit);
fit();

const loop = createVenomLoop({
  // hẹn giờ thay cho requestAnimationFrame: rAF tự nó đã tốn CPU khi không có GPU (NOTES/venom-measure.md)
  raf: (cb) => window.setTimeout(() => cb(performance.now()), VENOM.frameMs),
  cancel: (id) => window.clearTimeout(id),
  rand: Math.random,
  clear: (r) => g.clearRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4),
  paint: (sim, scene) => drawVenom(g, sim, scene.color, gloss),
  size: () => ({ x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }),
});

window.island.venom.on("scene", (s: VenomScene) => loop.scene(s));
window.island.venom.on("cursor", (p: VenomPoint | null) => loop.cursor(p));
