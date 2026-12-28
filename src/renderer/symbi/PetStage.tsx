import { useEffect, useRef, useState } from "react";
import { createSymbiBrain, type SymbiBrain } from "../../core/symbi/brain";
import { createCues } from "../../core/symbi/cues";
import { PET_SAYS, petAsCursor, petScale, SYMBI_DEMOS, type SymbiButton, type SymbiDemo, type SymbiSettings } from "../../core/symbi/types";
import { Segmented } from "../design";
import { useMotionPrefs } from "../design/motion";
import type { Lang } from "../i18n";
import dict from "./i18n";
import { createPet, type Pet } from "./pets";
import { createPlayer, createSpeed } from "./player";
import "./settings.css";

const BUTTONS: Record<number, SymbiButton> = { 0: "left", 1: "middle", 2: "right" };
/** nhân vật to nhất vẫn nằm gọn trong khung */
const MAX_SCALE = 1.3;

/** Khung thử: cùng não và cùng nét vẽ với thú cưng thật, chuột trong khung thay cho chuột của Windows. */
export function PetStage({ settings, lang }: { settings: SymbiSettings; lang: Lang }) {
  const k = dict[lang];
  const canvas = useRef<HTMLCanvasElement>(null);
  const [speed, setSpeed] = useState<"0.25" | "0.5" | "1">("1");
  const [bones, setBones] = useState(false);
  const calm = useMotionPrefs().reduced;
  const live = useRef({ settings, speed: 1, bones: false, calm, lang });
  live.current = { settings, speed: Number(speed), bones, calm, lang };
  const brain = useRef<SymbiBrain | null>(null);
  /** kêu tiếng vỗ ngay lúc bấm */
  const tap = useRef<() => void>(() => {});
  const scale = Math.min(MAX_SCALE, petScale(settings)), led = petAsCursor(settings);

  useEffect(() => { brain.current?.options({ scale, sleepSec: settings.sleepSec, mode: "follow", calm, kind: settings.kind, asCursor: led }); }, [scale, settings.sleepSec, calm, settings.kind, led]);
  useEffect(() => {
    const el = canvas.current, g = el?.getContext("2d");
    if (!el || !g) return;
    // miệng nhép theo đúng chỗ tiếng bắt đầu, như cửa sổ thật (symbi-overlay-main.ts)
    let painting = false; const started: Parameters<Pet["hear"]>[] = [];
    const player = createPlayer((v, i, from) => { if (painting) started.push([v, i, from]); else pet?.hear(v, i, from); }), speed = createSpeed(), cues = createCues(true);
    let slow = false, tuned = "", pet: Pet | null = null, raf = 0, last = 0, seen = true, w = 0, h = 0, dpr = 1;
    const b = createSymbiBrain({ scale, sleepSec: live.current.settings.sleepSec, mode: "follow", calm: live.current.calm, kind: live.current.settings.kind, asCursor: petAsCursor(live.current.settings) });
    brain.current = b;
    // xem chậm thì tắt tiếng: tiếng không chậm theo được nên sẽ lệch hình
    const level = () => (live.current.speed === 1 ? live.current.settings.sound : "off");
    tap.current = () => { const s = level(); for (const c of cues.press(s, performance.now())) player.play(live.current.settings.kind, c, s); };
    const fit = () => {
      const r = el.getBoundingClientRect(), first = w === 0;
      w = r.width; h = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
      b.room({ x: 0, y: 0, width: w, height: h });
      if (first) b.pointer(w / 2 + 34, h / 2 + 26, performance.now());
    };
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      const { settings: s, speed: v, bones: x } = live.current, sc = Math.min(MAX_SCALE, petScale(s));
      if (pet?.kind !== s.kind) pet = createPet(s.kind, s.tendrils); else pet.tendrils(s.tendrils);
      player.warm(s.kind, s.sound); if (tuned !== `${s.kind}:${s.sound}`) { tuned = `${s.kind}:${s.sound}`; cues.reset(); }
      const f = b.step(Math.max(0.001, dt * v));
      const heard = level(); if (slow !== (v !== 1)) { slow = v !== 1; if (slow) { player.hush(); cues.reset(); pet.hear("mute", -1); } }
      painting = true;
      const said = cues(f, heard, t);
      for (const c of said) player.play(s.kind, c, heard);
      painting = false;
      player.glide(s.kind, speed(f.cx, f.cy, f.dt), heard);
      pet.step(f, sc);
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      pet.draw(g, { energy: s.energy, scale: sc, dpr, bones: x, say: PET_SAYS[s.kind][live.current.lang] });
      for (const c of said) pet.hear(c, -1);
      for (const h of started.splice(0)) pet.hear(...h);
    };
    const run = () => { cancelAnimationFrame(raf); if (seen && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); } else { player.hush(); cues.reset(); } }; // khuất rồi thì im
    // lăn chuột chỉ bị giữ lại sau khi đã bấm vào khung; chưa bấm thì trang vẫn cuộn bình thường
    let engaged = false, held = false;
    const letGo = () => { if (held) { held = false; b.button("left", false); } };
    const at = (e: PointerEvent) => { if ((e.buttons & 1) === 0) letGo(); const r = el.getBoundingClientRect(); b.pointer(e.clientX - r.left, e.clientY - r.top, e.timeStamp); };
    const down = (e: PointerEvent) => { const q = BUTTONS[e.button]; if (!q) return; tap.current(); at(e); engaged = true; if (q === "left") held = true; el.setPointerCapture(e.pointerId); b.button(q, true); };
    const up = (e: PointerEvent) => { const q = BUTTONS[e.button]; if ((e.buttons & 1) === 0) letGo(); if (q && q !== "left") b.button(q, false); };
    const leave = () => { engaged = false; };
    // bấm giữa không bật chế độ tự cuộn của Chromium
    const press = (e: MouseEvent) => { if (e.button === 1) e.preventDefault(); };
    const wheel = (e: WheelEvent) => { if (!engaged || e.ctrlKey) return; e.preventDefault(); if (e.deltaY) b.wheel(-e.deltaY / 100); else b.wheel(e.deltaX / 100, true); };
    const stop = (e: Event) => e.preventDefault();
    const io = new IntersectionObserver((es) => { seen = es.some((x) => x.isIntersecting); run(); }), ro = new ResizeObserver(fit);
    fit(); io.observe(el); ro.observe(el);
    el.addEventListener("pointermove", at); el.addEventListener("pointerdown", down); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", letGo); el.addEventListener("pointerleave", leave); el.addEventListener("mousedown", press);
    el.addEventListener("wheel", wheel, { passive: false }); el.addEventListener("contextmenu", stop); document.addEventListener("visibilitychange", run);
    return () => {
      cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); player.dispose(); brain.current = null; tap.current = () => {};
      el.removeEventListener("pointermove", at); el.removeEventListener("pointerdown", down); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", letGo); el.removeEventListener("pointerleave", leave); el.removeEventListener("mousedown", press);
      el.removeEventListener("wheel", wheel); el.removeEventListener("contextmenu", stop); document.removeEventListener("visibilitychange", run);
    };
    // cỡ và thời gian ngủ đổi thì cập nhật ở effect trên, không dựng lại khung
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="pet-stage">
      <canvas ref={canvas} role="img" aria-label={k.stage} />
      <div className="pet-actions" role="group" aria-label={k.actions}>
        {SYMBI_DEMOS.map((d: SymbiDemo) => <button key={d} type="button" className="ghost" disabled={d === "play" && calm} onClick={() => { if (d === "left" || d === "right" || d === "middle") tap.current(); brain.current?.demo(d); }}>{k[d]}</button>)}
      </div>
      <div className="pet-tools">
        <Segmented label={k.speed} size="sm" value={speed} onChange={setSpeed} options={[{ value: "0.25", label: "0.25×" }, { value: "0.5", label: "0.5×" }, { value: "1", label: "1×" }]} />
        <button type="button" className="ghost" aria-pressed={bones} onClick={() => setBones(!bones)}>{k.bones}</button>
      </div>
    </div>
  );
}
