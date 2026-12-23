import { useEffect, useRef, type RefObject } from "react";
import { motionReduced } from "./live-motion";
import {
  INERTIA_MIN_V, REVEAL_MS, VelocityTracker, clamp, easeOutCubic, exceedsDragThreshold, fadeState, inertiaStep, maxScroll,
  revealTarget, smoothStep, wheelToPixels,
} from "./dock-scroll";

type Mode = "idle" | "wheel" | "inertia" | "reveal";

/**
 * Cuộn ngang cho dock: bánh xe chuột, kéo bằng chuột (có quán tính), vuốt cảm ứng/bút (cuộn gốc của trình duyệt, `touch-action: pan-x`),
 * mờ mép khi còn nội dung bị che, tự cuộn nút đang bật/đang focus vào vùng nhìn.
 *
 * Hiệu năng: mọi chuyển động chạy trong MỘT vòng requestAnimationFrame và chỉ ghi `scrollLeft` (không đọc layout trong vòng lặp:
 * kích thước đọc một lần khi đổi cỡ qua ResizeObserver); vòng dừng hẳn khi đứng yên. Sự kiện scroll là passive.
 * `activeKey` đổi (tab được bật) thì cuộn nút `.dock-btn.on` vào vùng nhìn.
 */
export function useDockScroll(scrollerRef: RefObject<HTMLElement | null>, activeKey: string): void {
  const api = useRef<{ reveal: (el: Element | null) => void } | null>(null);

  useEffect(() => {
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
    const tracker = new VelocityTracker();
    // Cùng thứ tự ưu tiên với phần còn lại của app (html[data-motion], .stage.rm, prefers-reduced-motion); đọc lúc cần nên đổi cài đặt có hiệu lực ngay.
    const rm = { get current() { return motionReduced({ os: !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, attr: document.documentElement.dataset.motion, stageReduced: !!document.querySelector(".stage.rm") }); } };

    const paintFade = () => {
      const f = fadeState(el.scrollLeft, cw, sw);
      const l = f.left ? "1" : "0", r = f.right ? "1" : "0";
      if (el.dataset.fadeL !== l) el.dataset.fadeL = l;
      if (el.dataset.fadeR !== r) el.dataset.fadeR = r;
    };
    const measure = () => { cw = el.clientWidth; sw = el.scrollWidth; if (mode === "idle") pos = el.scrollLeft; paintFade(); };
    const maxS = () => maxScroll(sw, cw);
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

    const reveal = (item: Element | null, jump = false) => {
      if (!item || !el.contains(item)) return;
      // Toạ độ so với mép trái vùng cuộn; chỉ đọc khi cần (đổi tab/focus), không đọc trong vòng rAF.
      const er = el.getBoundingClientRect(), ir = item.getBoundingClientRect();
      const left = ir.left - er.left + el.scrollLeft;
      const to = revealTarget(el.scrollLeft, cw, sw, left, ir.width);
      if (Math.abs(to - el.scrollLeft) < 0.5) return;
      if (jump || rm.current) { stop(); set(to); return; }
      stop();
      pos = el.scrollLeft; rv0 = pos; rv1 = to; rt0 = performance.now();
      run("reveal");
    };
    api.current = { reveal };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.defaultPrevented || maxS() <= 0) return;
      const px = wheelToPixels(e, cw);
      if (px === 0) return;
      e.preventDefault();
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
      if (!rm.current && Math.abs(vel) >= INERTIA_MIN_V && pos > 0 && pos < maxS()) run("inertia");
    };
    const onClick = (e: MouseEvent) => { if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; } };
    const onScroll = () => { if (mode === "idle") pos = el.scrollLeft; paintFade(); };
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
    el.addEventListener("focusin", onFocusIn);
    el.addEventListener("touchstart", onTouch, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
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
      el.removeEventListener("focusin", onFocusIn);
      el.removeEventListener("touchstart", onTouch);
    };
  }, [scrollerRef]);

  useEffect(() => { api.current?.reveal(scrollerRef.current?.querySelector(".dock-btn.on") ?? null); }, [activeKey, scrollerRef]);
}
