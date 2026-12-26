import "./symbi/overlay.css";
import { createCues } from "../core/symbi/cues";
import type { SymbiEnergy, SymbiFrame, SymbiKind, SymbiSound } from "../core/symbi/types";
import { createPet, type Pet } from "./symbi/pets";
import { createPlayer, createSpeed } from "./symbi/player";
import { arrow, createDot } from "./symbi/pointer";

interface Look { kind: SymbiKind; energy: SymbiEnergy; tendrils: number; scale: number; sound: SymbiSound; say: string; hide: boolean }
const canvas = document.getElementById("symbi") as HTMLCanvasElement;
const g = canvas.getContext("2d")!;
const cues = createCues(), player = createPlayer(), speed = createSpeed();
// Lúc đang cử động, nhịp vẽ lấy theo màn hình; main ngừng gửi khung (ẩn, nghỉ) thì vòng này tự dừng.
let riding = false, looping = false, live = false, seen = 0;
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

// Trên menu Start, Tìm kiếm… không cửa sổ thường nào nằm trên được: thú cưng được vẽ vào ảnh gửi đi làm hình con trỏ, kèm dấu chỉ điểm trỏ.
// Windows chỉ nhận chắc tới 256 px: khung ôm sát từng con để ít phải thu nhỏ; mũi tên và chấm luôn đúng cỡ thật.
const RIDE = { cat: 150, dog: 150, venom: 208 } as const, MARGIN = 20, RIDE_MS = 30;
const slate = document.createElement("canvas"), sg = slate.getContext("2d", { willReadFrequently: true })!, dot = createDot();
let sending = false, sentAt = 0, /** Windows đã nhận hình: cửa sổ mới thôi vẽ, để không lúc nào mất hình */ taken = false;
const ride = (f: SymbiFrame, l: Look, p: Pet): void => {
  const t = performance.now();
  if (sending || t - sentAt < RIDE_MS) return;
  const d = window.devicePixelRatio || 1, box = RIDE[l.kind] * l.scale, n = Math.min(256, Math.round((box * d) / 8) * 8), z = n / box, keep = Math.max(MARGIN * l.scale, (20 * d) / z);
  // thân ở giữa ảnh, nhưng điểm trỏ luôn phải nằm trong ảnh
  const at = (v: number, c: number) => Math.min(c - keep, Math.max(c - box + keep, v - box / 2)), hx = Math.round((f.cx - at(f.x, f.cx)) * z), hy = Math.round((f.cy - at(f.y - 6 * l.scale, f.cy)) * z);
  if (slate.width !== n) slate.width = slate.height = n;
  sg.setTransform(1, 0, 0, 1, 0, 0); sg.clearRect(0, 0, n, n);
  sg.setTransform(z, 0, 0, z, hx - f.cx * z, hy - f.cy * z);
  p.draw(sg, { energy: l.energy, scale: l.scale, say: l.say });
  sg.setTransform(d, 0, 0, d, hx - f.cx * d, hy - f.cy * d);
  if (l.hide) dot(sg, f, l.scale, (t - sentAt) / 1000); else arrow(sg, f.cx, f.cy);
  const src = new Uint32Array(sg.getImageData(0, 0, n, n).data.buffer), out = new Uint32Array(n * n);
  // RGBA từ trên xuống → BGRA từ dưới lên
  for (let y = 0; y < n; y++) for (let x = 0, a = y * n, b = (n - 1 - y) * n; x < n; x++) { const v = src[a + x]!; out[b + x] = (v & 0xff00ff00) | ((v & 0xff) << 16) | ((v >>> 16) & 0xff); }
  sending = true; sentAt = t;
  void window.island.symbi.invoke("ride", n, hx, hy, new Uint8Array(out.buffer)).then(() => { if (!taken && riding) { taken = true; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); } }).catch(() => {}).finally(() => { sending = false; });
};

window.island.symbi.on("look", (l: Look) => {
  look = l;
  if (pet?.kind !== l.kind) pet = createPet(l.kind, l.tendrils); else pet.tendrils(l.tendrils);
  fit(l.scale); player.warm(l.kind, l.sound);
});
window.island.symbi.on("frame", (f: SymbiFrame & { wx: number; wy: number; live: boolean; ride: boolean }) => {
  if (!look || !pet) return;
  fit(look.scale);
  pet.step(f, look.scale);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.setTransform(dpr, 0, 0, dpr, -f.wx * dpr, -f.wy * dpr);
  riding = f.ride; if (!riding) taken = false;
  if (!taken) pet.draw(g, { energy: look.energy, scale: look.scale, say: look.say });
  if (riding) ride(f, look, pet);
  for (const v of cues(f, look.sound, performance.now())) player.play(look.kind, v, look.sound);
  player.glide(look.kind, speed(f.cx, f.cy, f.dt), look.sound);
  live = f.live; seen = performance.now();
  if (live && !looping) { looping = true; requestAnimationFrame(loop); }
});
