import "./symbi/overlay.css";
import { createCues, strikeLast } from "../core/symbi/cues";
import { slices } from "../core/symbi/flow";
import { createGovernor } from "../core/symbi/governor";
import { createPulse } from "../core/symbi/pulse";
import type { Voice } from "../core/symbi/voice";
import type { Rgb, SymbiEnergy, SymbiFrame, SymbiKind, SymbiSound } from "../core/symbi/types";
import { createPet, type Pet } from "./symbi/pets";
import { createPlayer, createSpeed } from "./symbi/player";

interface Look { kind: SymbiKind; energy: SymbiEnergy; tendrils: number; sound: SymbiSound; say: string; skin?: Rgb }
type Shot = SymbiFrame & { wx: number; wy: number; side: number; live: boolean; hz: number; scale: number };
const canvas = document.getElementById("symbi") as HTMLCanvasElement;
const g = canvas.getContext("2d")!;
const cues = createCues(), speed = createSpeed(), governor = createGovernor(), pulse = createPulse();
/** tiếng bắt đầu ngay trong lúc vẽ thì miệng nhận sau khi vẽ, để khung sau mới há; bắt đầu trễ (thiết bị vừa dậy, mẫu vừa tính xong) thì nhận luôn */
let painting = false; const started: [Voice, number, number][] = [];
const player = createPlayer((v, i, from) => { if (painting) started.push([v, i, from]); else pet?.hear(v, i, from); });
let look: Look | null = null, pet: Pet | null = null, side = 0, dpr = 0, was: SymbiFrame | null = null, painted = 0;

// Nhịp vẽ lấy theo màn hình: mỗi nhịp hỏi main một khung, câu trả lời tới là vẽ ngay để kịp lên hình ở nhịp kế tiếp. Main thôi trả khung (ẩn, nghỉ) thì vòng này tự dừng.
// Vẽ trước trong khoảng giữa hai nhịp chứ không vẽ trong nhịp: ở 144 Hz nét vẽ nặng làm khung lỡ hạn, lên hình trễ một nhịp so với cửa sổ, và thú rung.
let looping = false, live = false, asking = false, seen = 0, skip = 0, /** khung đã vẽ, đợi nhịp kế tiếp đưa lên hình */ ready: Shot | null = null, cost = 0, /** nhịp của khung trước; 0 = vừa nghỉ */ last = 0, px = NaN, py = NaN, ps = 0, /** nhịp màn hình liền trước, và từ đó tới giờ có vẽ không */ tick = 0, drew = false;
/** khung này lên hình ở nhịp này: báo main dời cửa sổ tới đúng chỗ của nó */
const place = (f: Shot | null): void => { if (f && (f.wx !== px || f.wy !== py || f.side !== ps)) { px = f.wx; py = f.wy; ps = f.side; void window.island.symbi.invoke("place", px, py).catch(() => {}); } };
const loop = (t: number): void => {
  const f = ready; ready = null;
  if (tick > 0) pulse.feed(t - tick, drew); tick = t; drew = false;
  if (f) { if (last > 0 && f.live && pulse.room === 1) governor.feed(t - last, cost); last = t; }
  if (!live || performance.now() - seen > 300) { looping = false; last = tick = 0; governor.rest(); pulse.rest(); place(f); return; }
  // đã hạ hết mức mà một khung vẫn ăn gần trọn quãng của nó: bỏ các nhịp ở giữa, chừa cho trang thở, không thì chỉ riêng việc được gọi mỗi nhịp cũng làm trang đứng
  if (f && cost > (600 / pulse.hz(f.hz)) * governor.q.every) { place(f); skip = governor.q.every; tick = 0; setTimeout(() => requestAnimationFrame(loop), Math.min(40, cost * 0.3)); return; }
  requestAnimationFrame(loop);
  // đếm nhịp cả khi còn đang đợi câu trả lời, không thì trả lời muộn chút là khung kế trễ hẳn một nhịp
  skip++; if (asking || skip < Math.max(governor.q.every, pulse.room)) { place(f); return; }
  skip = 0; asking = true; if (f) { px = f.wx; py = f.wy; ps = f.side; }
  // chỗ của khung vừa lên hình đi kèm luôn trong lời hỏi, khỏi tốn thêm một tin
  void window.island.symbi.invoke("beat", t, f?.wx, f?.wy).then((v) => { if (v) show(v as Shot); }).catch(() => {}).finally(() => { asking = false; });
};
const show = (f: Shot): void => { live = f.live; seen = performance.now(); cost = paint(f); drew = true; ready = f; };

// Canvas theo cạnh cửa sổ main báo kèm khung, không theo sự kiện resize: đổi cỡ canvas theo cửa sổ là nháy.
const fit = (edge: number): void => {
  const d = window.devicePixelRatio || 1, want = Math.ceil(edge * d - 1e-6);
  if (!(want > 0) || want === side && d === dpr) return;
  side = want; dpr = d;
  canvas.width = canvas.height = side;
  canvas.style.width = canvas.style.height = `${side / d}px`;
};

window.island.symbi.on("look", (l: Look) => {
  if (look?.kind !== l.kind || look.sound !== l.sound) cues.reset();
  look = l;
  if (pet?.kind !== l.kind) { pet = createPet(l.kind, l.tendrils); was = null; } else pet.tendrils(l.tendrils);
  player.warm(l.kind, l.sound);
});
// Cú bấm đi đường riêng: mèo, chó đánh thức loa ngay khi tin tới (tiếng vỗ đợi khung bàn chân vỗ); Umbra kêu luôn, không đợi khung kế tiếp
window.island.symbi.on("press", () => { if (look) for (const v of cues.press(look.sound, performance.now())) player.play(look.kind, v, look.sound); });
/** vẽ một khung, trả về số ms đã dùng */
function paint(f: Shot): number {
  if (!look || !pet) return 0;
  const { kind, sound } = look, now = performance.now();
  // đổi việc, sắp tự làm gì đó, vừa hiện lại hay vừa nghỉ xong: đánh thức loa trước khi tới tiếng. Khung đã tan (khóa máy, toàn màn hình) thì không
  if (sound !== "off" && f.life > 0 && (!was || was.life <= 0 || f.act !== was.act || f.whim !== was.whim || now - painted > 1000)) player.wake();
  painted = now;
  // vừa vắng mặt rồi hiện lại ở chỗ khác: thân mới, không kéo lê tay chân từ chỗ cũ
  if (was && was.life <= 0 && f.life > 0) { pet = createPet(kind, look.tendrils); was = null; }
  // tiếng trước, hình sau: vẽ nặng tới đâu cũng không làm trễ tiếng
  painting = true;
  const said = cues(f, sound, now);
  for (const v of said) player.play(kind, v, sound);
  painting = false;
  const moved = speed(f.cx, f.cy, f.dt);
  if (f.life > 0) player.glide(kind, moved, sound); else player.release();
  const from = performance.now();
  fit(f.side); governor.screen(pulse.hz(f.hz));
  for (const s of strikeLast(slices(was, f))) pet.step(s, f.scale);
  was = f;
  // gốc tọa độ màn hình trong canvas: số nguyên điểm ảnh thật, để hình dựng sẵn không bị nhòe
  const tx = -Math.round(f.wx * dpr), ty = -Math.round(f.wy * dpr);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, side, side);
  g.setTransform(dpr, 0, 0, dpr, tx, ty);
  pet.draw(g, { energy: look.energy, scale: f.scale, say: look.say, skin: look.skin, dpr, detail: governor.q.detail, res: governor.q.res });
  const cost = performance.now() - from;
  // lời nhắn tắt trước, tiếng mới sau
  for (const v of said) pet.hear(v, -1);
  for (const [v, i, from] of started.splice(0)) pet.hear(v, i, from);
  // cho công cụ đo và kịch bản e2e: khung nào vừa vẽ, gốc tọa độ ở đâu, mức chất lượng nào
  window.dispatchEvent(new CustomEvent("symbi:drawn", { detail: { f, k: dpr, tx, ty, cost, q: governor.q, level: governor.level } }));
  return cost;
}
// khung do hẹn giờ của main gửi: đang nghỉ, mới bật, hoặc màn hình tạm ngừng báo nhịp
window.island.symbi.on("frame", (f: Shot) => { show(f); if (!looping) { looping = true; skip = governor.q.every; requestAnimationFrame(loop); } });
