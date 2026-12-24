import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { motionReduced } from "./live-motion";
import {
  INERTIA_MIN_V, INERTIA_TAU, REVEAL_MS, REVEAL_PAD, VelocityTracker, clamp, easeOutCubic, exceedsDragThreshold, fadeState, fitDock, inertiaStep, maxScroll,
  revealTarget, smoothStep, snapScroll, wheelSteps, wheelToPixels,
} from "./dock-scroll";

type Mode = "idle" | "wheel" | "inertia" | "reveal";

/** Mũi tên "còn tab nữa": `dir` = phía còn nút bị che (`null` = không tràn, không vẽ mũi tên). */
export interface DockMore { dir: "left" | "right" | null; page(): void }

/**
 * Cuộn ngang cho dock: bánh xe chuột, kéo bằng chuột (có quán tính), vuốt cảm ứng/bút (cuộn gốc của trình duyệt, `touch-action: pan-x`),
 * tự cuộn nút đang bật/đang focus vào vùng nhìn. Chỉ có nút TRỌN: dock thiếu chỗ thì thu nút (data-compact), vẫn thiếu thì
 * khung cuộn chỉ rộng đúng số nút trọn (--dock-snap), mọi vị trí dừng đều rơi đúng đầu nút và có mũi tên báo còn nữa (fitDock).
 *
 * Hiệu năng: mọi chuyển động chạy trong MỘT vòng requestAnimationFrame và chỉ ghi `scrollLeft` (không đọc layout trong vòng lặp:
 * kích thước đọc một lần khi đổi cỡ qua ResizeObserver); vòng dừng hẳn khi đứng yên. Sự kiện scroll là passive.
 * `activeKey` đổi (tab được bật) thì cuộn nút `.dock-btn.on` vào vùng nhìn.
 */
export function useDockScroll(scrollerRef: RefObject<HTMLElement | null>, activeKey: string, itemsKey = ""): DockMore {
  const api = useRef<{ reveal: (el: Element | null) => void; measure: () => void; page: () => void } | null>(null);
  const [dir, setDir] = useState<DockMore["dir"]>(null);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    let pos = el.scrollLeft;
    let target = pos;
    let mode: Mode = "idle";
    let raf = 0;
    let last = 0;
    let vel = 0;
    let rv0 = 0, rv1 = 0, rt0 = 0; // reveal: từ, tới, thời điểm bắt đầu
    let cw = el.clientWidth, sw = el.scrollWidth;
    let pitch = 0; // bước cuộn theo nút khi tràn; 0 = đủ chỗ
    let acc = 0; // bánh xe cộng dồn khi ép theo nút
    const dock = el.parentElement;
    const fixed = dock?.querySelector<HTMLElement>(":scope > .dock-fixed") ?? null;
    const tracker = new VelocityTracker();
    // Cùng thứ tự ưu tiên với phần còn lại của app (html[data-motion], .stage.rm, prefers-reduced-motion); đọc lúc cần nên đổi cài đặt có hiệu lực ngay.
    const rm = { get current() { return motionReduced({ os: !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, attr: document.documentElement.dataset.motion, stageReduced: !!document.querySelector(".stage.rm") }); } };

    const maxS = () => maxScroll(sw, cw);
    const paintMore = () => setDir(!pitch ? null : fadeState(el.scrollLeft, cw, sw).right ? "right" : "left");
    /** Chọn mật độ và số nút hiện theo bề rộng dock. Chỉ ghi khi đổi cỡ, không theo khung hình. */
    const fit = () => {
      if (!dock || !fixed) return;
      const cs = getComputedStyle(dock);
      const inner = dock.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      const kids = Array.from(fixed.children) as HTMLElement[];
      const others = kids.filter((k) => !k.classList.contains("dock-btn")).map((k) => k.offsetWidth);
      const f = fitDock(inner, el.firstElementChild?.children.length ?? 0, kids.length - others.length, others);
      dock.toggleAttribute("data-compact", f.compact);
      pitch = f.pitch;
      if (f.visible === null) el.style.removeProperty("--dock-snap"); else el.style.setProperty("--dock-snap", `${f.width}px`);
    };
    const measure = () => {
      fit();
      cw = el.clientWidth; sw = el.scrollWidth;
      if (mode === "idle") { if (pitch) el.scrollLeft = snapScroll(el.scrollLeft, pitch, maxS()); pos = el.scrollLeft; }
      paintMore();
    };
    const set = (x: number) => { pos = clamp(x, 0, maxS()); el.scrollLeft = pos; };
    const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; mode = "idle"; };
    const frame = (t: number) => {
      raf = 0;
      const dt = Math.min(64, Math.max(1, t - last));
      last = t;
      if (mode === "wheel") {
        set(smoothStep(pos, target, dt));
        if (pos === target) { mode = "idle"; return; }
      } else if (mode === "inertia") {
        const s = inertiaStep(pos, vel, dt);
        vel = s.v;
        set(s.pos);
        if (Math.abs(vel) < INERTIA_MIN_V || pos <= 0 || pos >= maxS()) { mode = "idle"; return; }
      } else if (mode === "reveal") {
        const k = easeOutCubic((t - rt0) / REVEAL_MS);
        set(rv0 + (rv1 - rv0) * k);
        if (k >= 1) { mode = "idle"; return; }
      } else return;
      raf = requestAnimationFrame(frame);
    };
    const run = (m: Mode) => { mode = m; last = performance.now(); if (!raf) raf = requestAnimationFrame(frame); };

    const glide = (to: number, jump: boolean) => {
      if (Math.abs(to - el.scrollLeft) < 0.5) return;
      stop();
      if (jump || rm.current) { set(to); return; }
      pos = el.scrollLeft; rv0 = pos; rv1 = to; rt0 = performance.now();
      run("reveal");
    };
    const reveal = (item: Element | null, jump = false) => {
      if (!item || !el.contains(item)) return;
      // Toạ độ so với mép trái vùng cuộn; chỉ đọc khi cần (đổi tab/focus), không đọc trong vòng rAF.
      const er = el.getBoundingClientRect(), ir = item.getBoundingClientRect();
      const left = ir.left - er.left + el.scrollLeft;
      const to = revealTarget(el.scrollLeft, cw, sw, left, ir.width, pitch ? 0 : REVEAL_PAD);
      glide(pitch ? snapScroll(to, pitch, maxS()) : to, jump);
    };
    /** Bấm mũi tên: sang nhóm nút kế; tới cuối thì quay về đầu. */
    const page = () => {
      if (!pitch) return;
      const step = Math.max(1, Math.floor(cw / pitch)) * pitch;
      glide(el.scrollLeft < maxS() - 1 ? snapScroll(el.scrollLeft + step, pitch, maxS()) : 0, false);
    };
    api.current = { reveal, measure, page };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.defaultPrevented || maxS() <= 0) return;
      const px = wheelToPixels(e, cw);
      if (px === 0) return;
      e.preventDefault();
      if (pitch) {
        const w = wheelSteps(acc, px, pitch);
        acc = w.acc;
        if (w.steps) glide(snapScroll((mode === "reveal" ? rv1 : el.scrollLeft) + w.steps * pitch, pitch, maxS()), false);
        return;
      }
      if (rm.current) { stop(); set(el.scrollLeft + px); return; }
      if (mode !== "wheel") { stop(); pos = el.scrollLeft; target = pos; }
      target = clamp(target + px, 0, maxS());
      run("wheel");
    };

    // Kéo bằng chuột (cảm ứng/bút dùng cuộn gốc nhờ touch-action: pan-x).
    let downId = -1, sx = 0, sy = 0, s0 = 0, dragging = false, swallow = false;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || maxS() <= 0) return;
      stop();
      downId = e.pointerId; sx = e.clientX; sy = e.clientY; s0 = el.scrollLeft; pos = s0; dragging = false;
      tracker.reset(); tracker.add(e.timeStamp, s0);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== downId) return;
      // Nhả chuột ngoài dock trước ngưỡng kéo thì pointerup không tới đây: không còn giữ nút trái là đã nhả.
      if (!(e.buttons & 1)) { onUp(e); return; }
      const dx = e.clientX - sx;
      if (!dragging) {
        if (!exceedsDragThreshold(dx, e.clientY - sy)) return;
        dragging = true;
        try { el.setPointerCapture(e.pointerId); } catch { /* con trỏ đã nhả */ }
        el.classList.add("dragging");
      }
      set(s0 - dx);
      tracker.add(e.timeStamp, pos);
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== downId) return;
      downId = -1;
      if (!dragging) return;
      dragging = false;
      el.classList.remove("dragging");
      try { el.releasePointerCapture(e.pointerId); } catch { /* đã nhả */ }
      swallow = true; // nuốt cú click sinh ra ngay sau khi thả để không kích hoạt nút dưới con trỏ
      setTimeout(() => { swallow = false; }, 0);
      vel = tracker.velocity(e.timeStamp);
      // Đang ép theo nút: thả tay thì trượt tới đầu nút gần điểm quán tính sẽ dừng.
      if (pitch) { glide(snapScroll(pos + (Math.abs(vel) >= INERTIA_MIN_V ? vel * INERTIA_TAU : 0), pitch, maxS()), false); return; }
      if (!rm.current && Math.abs(vel) >= INERTIA_MIN_V && pos > 0 && pos < maxS()) run("inertia");
    };
    const onClick = (e: MouseEvent) => { if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; } };
    const onScroll = () => { if (mode === "idle") pos = el.scrollLeft; paintMore(); };
    // Cuộn gốc (vuốt cảm ứng, focus() tự cuộn) dừng lưng chừng: kéo về đầu nút gần nhất.
    const onScrollEnd = () => { if (pitch && mode === "idle" && downId < 0) glide(snapScroll(el.scrollLeft, pitch, maxS()), false); };
    const onFocusIn = (e: FocusEvent) => { const b = (e.target as Element | null)?.closest?.(".dock-btn"); if (b) reveal(b); };
    // Vuốt cảm ứng bằng cuộn gốc: dừng mọi chuyển động tự chạy để không giành quyền.
    const onTouch = () => stop();

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("click", onClick, true);
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("scrollend", onScrollEnd, { passive: true });
    el.addEventListener("focusin", onFocusIn);
    el.addEventListener("touchstart", onTouch, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    // Theo cả khung dock và cụm cố định: khi khung cuộn đã bị giới hạn (--dock-snap), dock rộng ra không làm nó đổi cỡ.
    if (dock) ro.observe(dock);
    if (fixed) ro.observe(fixed);
    measure();
    reveal(el.querySelector(".dock-btn.on"), true); // vừa bung: đặt đúng chỗ ngay, không trượt chồng lên hoạt ảnh bung
    return () => {
      stop(); ro.disconnect(); api.current = null;
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("click", onClick, true);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("scrollend", onScrollEnd);
      el.removeEventListener("focusin", onFocusIn);
      el.removeEventListener("touchstart", onTouch);
    };
  }, [scrollerRef]);

  // Danh sách tab đổi: tính lại ngay trước khi vẽ, không để lộ một khung hình có nút bị cắt.
  useLayoutEffect(() => { api.current?.measure(); }, [itemsKey]);
  useEffect(() => { api.current?.reveal(scrollerRef.current?.querySelector(".dock-btn.on") ?? null); }, [activeKey, scrollerRef]);
  return { dir, page: () => api.current?.page() };
}
