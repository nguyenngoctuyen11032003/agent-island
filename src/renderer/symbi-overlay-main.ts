import "./symbi/overlay.css";
import { createCues } from "../core/symbi/cues";
import type { SymbiEnergy, SymbiFrame, SymbiKind, SymbiSound } from "../core/symbi/types";
import { createPet, type Pet } from "./symbi/pets";
import { createPlayer, createSpeed } from "./symbi/player";

interface Look { kind: SymbiKind; energy: SymbiEnergy; tendrils: number; scale: number; sound: SymbiSound; say: string }
const canvas = document.getElementById("symbi") as HTMLCanvasElement;
const g = canvas.getContext("2d")!;
const cues = createCues(), player = createPlayer(), speed = createSpeed();
// Lúc đang cử động, nhịp vẽ lấy theo màn hình; main ngừng gửi khung (ẩn, nghỉ) thì vòng này tự dừng.
let looping = false, live = false, seen = 0;
const loop = (): void => {
  if (!live || performance.now() - seen > 300) { looping = false; return; }
  requestAnimationFrame(loop);
  void window.island.symbi.invoke("beat").catch(() => {});
};
let look: Look | null = null, pet: Pet | null = null, side = 0, dpr = 0;

// Cỡ canvas theo cài đặt, không theo sự kiện resize: ở màn hình 125% cửa sổ dao động ±1px mỗi lần dời, đổi cỡ canvas theo là nháy.
const fit = (scale: number): void => {
  const want = Math.round(300 * scale) + 2, d = Math.min(2, window.devicePixelRatio || 1);
  if (want === side && d === dpr) return;
  side = want; dpr = d;
  canvas.width = canvas.height = Math.round(side * d);
  canvas.style.width = canvas.style.height = `${side}px`;
};

window.island.symbi.on("look", (l: Look) => {
  look = l;
  if (pet?.kind !== l.kind) pet = createPet(l.kind, l.tendrils); else pet.tendrils(l.tendrils);
  fit(l.scale); player.warm(l.kind, l.sound);
});
window.island.symbi.on("frame", (f: SymbiFrame & { wx: number; wy: number; live: boolean }) => {
  if (!look || !pet) return;
  fit(look.scale);
  pet.step(f, look.scale);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.setTransform(dpr, 0, 0, dpr, -f.wx * dpr, -f.wy * dpr);
  pet.draw(g, { energy: look.energy, scale: look.scale, say: look.say });
  for (const v of cues(f, look.sound, performance.now(), pet.steps())) player.play(look.kind, v, look.sound);
  player.glide(look.kind, speed(f.cx, f.cy, f.dt), look.sound);
  live = f.live; seen = performance.now();
  if (live && !looping) { looping = true; requestAnimationFrame(loop); }
});
