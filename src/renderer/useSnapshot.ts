import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Snapshot } from "../core/types";
import { shallowEqual, shareStructure } from "../core/share-structure";
import { setVisibleInterval } from "./visible-interval";
import { notePerms } from "./permq/arm";

/**
 * Kho bản chụp dùng chung (A8-09): MỘT đăng ký IPC cho mọi hook, bản mới được chia sẻ cấu trúc với bản cũ để nhánh không đổi giữ
 * nguyên tham chiếu; bản y hệt thì không thông báo, nên không render lại. Đăng ký khi có người nghe đầu tiên, hủy khi hết.
 */
let current: Snapshot | null = null;
let pushed = false;
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of Array.from(listeners)) l(); };
const set = (s: Snapshot) => {
  const next = shareStructure(current, s);
  if (next === current) return;
  notePerms(current?.permissions, next.permissions ?? []); // trước khi vẽ: thẻ vừa trượt vào chỗ con trỏ chưa nhận bấm
  current = next;
  emit();
};
function connect() {
  pushed = false;
  void window.island.invoke<Snapshot>("state:get").then((s) => { if (!pushed && s) set(s); });
  const off = window.island.onState((s) => { pushed = true; set(s); });
  stop = () => { off(); stop = null; };
}
function subscribe(l: () => void) {
  listeners.add(l);
  if (!stop) connect();
  return () => { listeners.delete(l); if (!listeners.size) stop?.(); };
}
const getSnap = () => current;

export function useSnapshot(): Snapshot | null {
  return useSyncExternalStore(subscribe, getSnap, getSnap);
}

/**
 * Chỉ render lại khi phần được chọn đổi (so `isEqual`, mặc định so nông). Selector phải thuần.
 * Ví dụ: `const mods = useSnapshotSelector((s) => s?.settings.modules)`.
 */
export function useSnapshotSelector<T>(select: (s: Snapshot | null) => T, isEqual: (a: T, b: T) => boolean = shallowEqual): T {
  const last = useRef<{ snap: Snapshot | null; val: T } | null>(null);
  const get = useCallback(() => {
    const s = getSnap();
    const l = last.current;
    if (l && l.snap === s) return l.val;
    const v = select(s);
    if (l && isEqual(l.val, v)) { last.current = { snap: s, val: l.val }; return l.val; }
    last.current = { snap: s, val: v };
    return v;
  }, [select, isEqual]);
  return useSyncExternalStore(subscribe, get, get);
}

/** Đồng hồ 1 giây, chỉ chạy khi `active` và trang đang hiện (rảnh/ẩn thì không đánh thức CPU). */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    return setVisibleInterval(() => setNow(Date.now()), 1000);
  }, [active]);
  return now;
}

/**
 * Đồng hồ dùng chung (một setVisibleInterval 1 giây cho mọi người nghe, tắt khi hết người nghe hoặc trang ẩn).
 * `stepMs` > 1000 thì hook chỉ báo đổi (và chỉ render lại) khi đã qua đủ bước: tab không hiển thị giây không phải thức mỗi giây.
 */
let clockNow = Date.now();
let clockStop: (() => void) | null = null;
const clockSubs = new Set<() => void>();
function subscribeClock(l: () => void) {
  clockSubs.add(l);
  if (!clockStop) {
    clockNow = Date.now();
    clockStop = setVisibleInterval(() => { clockNow = Date.now(); for (const f of Array.from(clockSubs)) f(); }, 1000);
  }
  return () => { clockSubs.delete(l); if (!clockSubs.size) { clockStop?.(); clockStop = null; } };
}
const noopSubscribe = () => () => undefined;
export function useClock(stepMs = 1000, active = true): number {
  const last = useRef<number>(0);
  if (last.current === 0) last.current = Date.now();
  const get = useCallback(() => {
    if (clockNow - last.current >= stepMs) last.current = clockNow;
    return last.current;
  }, [stepMs]);
  return useSyncExternalStore(active ? subscribeClock : noopSubscribe, get, get);
}
